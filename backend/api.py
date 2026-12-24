from __future__ import annotations

import hashlib
import json
import logging
import mimetypes
import os
import re
import threading
import time
from decimal import Decimal, ROUND_HALF_UP
from functools import lru_cache
from io import BytesIO
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

import pyodbc
from dotenv import load_dotenv
from PIL import Image, ImageOps

if __package__:
    from .photo_prices import get_photo_price_status, schedule_photo_prices
else:
    from photo_prices import get_photo_price_status, schedule_photo_prices

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env", override=False)

IMAGE_ROOT = Path(os.environ.get("IMAGE_ROOT", r"\\filedisk\egs\ACTUALP"))
CUTNO_SOURCE_IMAGE_ROOT = Path(os.environ.get("CUTNO_SOURCE_IMAGE_ROOT", r"C:\Img"))
MAX_PRODUCT_IMAGE_BYTES = 50_000
HOST = os.environ.get("API_HOST", "127.0.0.1")
PORT = int(os.environ.get("API_PORT", "8000"))
PRODUCT_QUERY = r"""
SELECT
    cutno,
    style,
    color,
    COALESCE(
        NULLIF(
            CASE
                WHEN LEN(RTRIM(dbo.f_fabricprint(style))) = 4
                THEN RTRIM(dbo.f_fabricprint(style))
            END,
            ''
        ),
        'Solid'
    ) AS printno,
    SUM(total_balance) AS total_balance,
    SUM(total_balance_amt) AS total_balance_amt,
    '\\filedisk\egs\ACTUALP\' + RTRIM(style) + '_' + RTRIM(color) + '.jpg' AS img
FROM v_actual_garment WITH (NOLOCK)
GROUP BY
    cutno,
    customer,
    buyer,
    contractor,
    style,
    color
"""
PRODUCT_CACHE_TTL_SECONDS = 30

_products_cache_condition = threading.Condition()
_products_cache: list[dict[str, object]] | None = None
_products_cache_updated_at = 0.0
_products_retry_at = 0.0
_products_refreshing = False
_product_image_sources: dict[str, tuple[Path, ...]] = {}
_product_image_sources_lock = threading.Lock()


def _odbc_value(value: str) -> str:
    return "{" + value.replace("}", "}}") + "}"


def connection_string() -> str:
    server = os.environ.get("DB_SERVER")
    database = os.environ.get("DB_DATABASE")
    user = os.environ.get("DB_USERNAME") or os.environ.get("DB_USER")
    password = os.environ.get("DB_PASSWORD")
    port = os.environ.get("DB_PORT")
    driver = os.environ.get(
        "DB_DRIVER",
        os.environ.get("DB_ODBC_DRIVER", "SQL Server Native Client 10.0"),
    )
    trusted = os.environ.get("DB_TRUSTED_CONNECTION", "no").lower() in {"yes", "true", "1"}

    missing = [
        name
        for name, value in (("DB_SERVER", server), ("DB_DATABASE", database))
        if not value
    ]
    if not trusted:
        missing.extend(
            name
            for name, value in (("DB_USERNAME/DB_USER", user), ("DB_PASSWORD", password))
            if not value
        )
    if missing:
        raise RuntimeError(f"Backend database configuration is missing: {', '.join(missing)}.")

    server_name = f"{server},{port}" if port else server
    parts = [
        f"DRIVER={_odbc_value(driver)}",
        f"SERVER={_odbc_value(server_name)}",
        f"DATABASE={_odbc_value(database)}",
        "Encrypt=no",
        "TrustServerCertificate=yes",
    ]
    if trusted:
        parts.append("Trusted_Connection=yes")
    else:
        parts.extend((f"UID={_odbc_value(user or '')}", f"PWD={_odbc_value(password or '')}"))
    return ";".join(parts) + ";"


def _resolve_product_images(cutno: object, image: object) -> list[tuple[str, Path]]:
    raw_image = str(image or "").replace("\\", "/").strip()
    fallback_filename = PurePosixPath(raw_image).name

    cutno_value = str(cutno or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]+", cutno_value):
        pattern = re.compile(rf"{re.escape(cutno_value)}-(\d+)\.webp", re.IGNORECASE)
        cutno_images: list[tuple[int, Path]] = []
        try:
            for path in CUTNO_SOURCE_IMAGE_ROOT.glob(f"{cutno_value}-*.webp"):
                match = pattern.fullmatch(path.name)
                if match and path.is_file():
                    cutno_images.append((int(match.group(1)), path))
        except OSError:
            logging.exception("Could not search for product photos for cutno %s.", cutno_value)

        if cutno_images:
            cutno_images.sort(key=lambda item: item[0])
            registered_images = [
                (token, path)
                for _, path in cutno_images
                if (token := _register_product_image(path)) is not None
            ]
            if registered_images:
                return registered_images

    if fallback_filename:
        sql_image = IMAGE_ROOT / fallback_filename
        token = _register_product_image(sql_image)
        if token:
            return [(token, sql_image)]

    return []


def _register_product_image(
    source_path: Path,
    fallback_paths: list[Path] | None = None,
) -> str:
    sources = (source_path, *(fallback_paths or []))
    path_key = "\0".join(
        os.path.normcase(str(path.absolute()))
        for path in sources
    ).encode("utf-8")
    path_hash = hashlib.sha256(path_key).hexdigest()[:12]
    token = f"{source_path.stem}-{path_hash}.webp"
    with _product_image_sources_lock:
        _product_image_sources[token] = sources
    return token


@lru_cache(maxsize=256)
def _compress_product_image(
    source_name: str,
    modified_ns: int,
    source_size: int,
) -> bytes | None:
    source_path = Path(source_name)
    try:
        source_stat = source_path.stat()
        if (
            source_stat.st_mtime_ns != modified_ns
            or source_stat.st_size != source_size
        ):
            logging.warning("Product image changed while being requested: %s", source_path)
            return None

        if source_path.suffix.casefold() == ".webp" and source_size < MAX_PRODUCT_IMAGE_BYTES:
            output = source_path.read_bytes()
        else:
            with Image.open(source_path) as source:
                original = ImageOps.exif_transpose(source).convert("RGB")
                output = None
                for width in (640, 576, 512, 448, 384, 320, 256, 192, 128, 96, 64, 32):
                    resized = original.copy()
                    resized.thumbnail(
                        (width, round(width * 4 / 3)),
                        Image.Resampling.LANCZOS,
                    )
                    for quality in (65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5):
                        buffer = BytesIO()
                        resized.save(buffer, format="WEBP", quality=quality, method=6)
                        if buffer.tell() < MAX_PRODUCT_IMAGE_BYTES:
                            output = buffer.getvalue()
                            break
                    if output is not None:
                        break

        if output is None or len(output) >= MAX_PRODUCT_IMAGE_BYTES:
            logging.error(
                "Could not provide product image below %s bytes: %s",
                MAX_PRODUCT_IMAGE_BYTES,
                source_path,
            )
            return None
        return output
    except (OSError, Image.DecompressionBombError) as error:
        logging.error(
            "Could not convert product image %s (%s): %s",
            source_path,
            type(error).__name__,
            error,
        )
        return None


def _get_product_image_bytes(token: str) -> bytes | None:
    with _product_image_sources_lock:
        image_sources = _product_image_sources.get(token, ())
    for source_path in image_sources:
        try:
            source_stat = source_path.stat()
        except OSError:
            continue
        image_bytes = _compress_product_image(
            str(source_path),
            source_stat.st_mtime_ns,
            source_stat.st_size,
        )
        if image_bytes is not None:
            return image_bytes
    logging.warning("No accessible source image for product image token %s.", token)
    return None


def _derive_unit_price(total_amount: object, total_balance: object) -> Decimal | None:
    if total_amount is None or total_balance is None:
        return None

    amount = Decimal(str(total_amount))
    balance = Decimal(str(total_balance))
    if balance == 0:
        return None
    return (amount / balance).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def fetch_products() -> tuple[list[dict[str, object]], list[tuple[object, object]]]:
    connection_started = time.perf_counter()
    with pyodbc.connect(connection_string(), timeout=15) as connection:
        connection_finished = time.perf_counter()
        connection.timeout = 60
        cursor = connection.cursor()
        query_started = time.perf_counter()
        cursor.execute(PRODUCT_QUERY)
        query_finished = time.perf_counter()
        rows = cursor.fetchall()
        fetch_finished = time.perf_counter()
        names = [column[0] for column in cursor.description]

        products: list[dict[str, object]] = []
        image_sources: list[tuple[object, object]] = []
        for row in rows:
            product = dict(zip(names, row))
            cutno = product.get("cutno")
            source_image = product.get("img")
            image_sources.append((cutno, source_image))
            product_images = _resolve_product_images(cutno, source_image)
            image_urls = [
                f"/api/product-image?token={quote(filename, safe='')}"
                for filename, _ in product_images
            ]
            photo_key = product_images[0][0].casefold() if product_images else ""
            product["img"] = image_urls[0] if image_urls else ""
            product["images"] = image_urls
            product["unit_price"] = _derive_unit_price(
                product.get("total_balance_amt"),
                product.get("total_balance"),
            )
            product["photo_price_key"] = photo_key
            product["photo_price"] = None
            product["photo_price_status"] = "pending" if product_images else "unavailable"
            for key in tuple(product):
                if key.casefold() in {"customer", "buyer", "contractor"}:
                    del product[key]
            for key, value in tuple(product.items()):
                if isinstance(value, Decimal):
                    product[key] = float(value)
            products.append(product)
    logging.info(
        "SQL inventory query: %d rows; connect %.2fs, execute %.2fs, fetch %.2fs, total %.2fs.",
        len(products),
        connection_finished - connection_started,
        query_finished - query_started,
        fetch_finished - query_finished,
        fetch_finished - connection_started,
    )
    return products, image_sources


def _enrich_product_images(
    products: list[dict[str, object]],
    image_sources: list[tuple[object, object]],
) -> list[dict[str, object]]:
    started = time.perf_counter()
    enriched: list[dict[str, object]] = []
    image_paths: list[tuple[str, Path]] = []
    selected_images: list[list[tuple[str, Path]]] = []

    for cutno, image in image_sources:
        product_images = _resolve_product_images(cutno, image)
        selected_images.append(product_images)
        if product_images:
            image_paths.append(product_images[0])

    photo_prices = schedule_photo_prices(image_paths)
    for product, product_images in zip(products, selected_images):
        updated = product.copy()
        photo_key = product_images[0][0].casefold() if product_images else ""
        photo_price = photo_prices.get(photo_key, {"price": None, "status": "unavailable"})
        image_urls = [
            f"/api/product-image?token={quote(filename, safe='')}"
            for filename, _ in product_images
        ]
        updated["img"] = image_urls[0] if image_urls else ""
        updated["images"] = image_urls
        updated["photo_price_key"] = photo_key
        updated["photo_price"] = photo_price["price"]
        updated["photo_price_status"] = photo_price["status"]
        enriched.append(updated)

    logging.info(
        "Inventory image enrichment completed for %d products in %.2fs.",
        len(products),
        time.perf_counter() - started,
    )
    return enriched


def _refresh_products() -> None:
    global _products_cache, _products_cache_updated_at, _products_retry_at, _products_refreshing
    try:
        products, image_sources = fetch_products()
    except Exception:
        logging.exception("Product data refresh failed.")
        with _products_cache_condition:
            _products_refreshing = False
            _products_retry_at = time.monotonic() + PRODUCT_CACHE_TTL_SECONDS
            _products_cache_condition.notify_all()
        return

    with _products_cache_condition:
        _products_cache = products
        _products_cache_updated_at = time.monotonic()
        _products_retry_at = 0.0
        _products_refreshing = False
        _products_cache_condition.notify_all()

    try:
        enriched = _enrich_product_images(products, image_sources)
    except Exception:
        logging.exception("Inventory image enrichment failed.")
        with _products_cache_condition:
            if _products_cache is products:
                _products_cache = [
                    {**product, "photo_price_status": "unavailable"}
                    for product in products
                ]
        return
    with _products_cache_condition:
        if _products_cache is products:
            _products_cache = enriched


def _start_products_refresh_locked() -> None:
    global _products_refreshing
    if _products_refreshing:
        return
    _products_refreshing = True
    threading.Thread(
        target=_refresh_products,
        name="product-data-refresh",
        daemon=True,
    ).start()


def _start_products_refresh() -> None:
    with _products_cache_condition:
        _start_products_refresh_locked()


def get_cached_products() -> list[dict[str, object]]:
    global _products_cache, _products_retry_at
    with _products_cache_condition:
        if _products_cache is not None:
            if (
                time.monotonic() - _products_cache_updated_at >= PRODUCT_CACHE_TTL_SECONDS
                and time.monotonic() >= _products_retry_at
            ):
                _start_products_refresh_locked()
            return _products_cache

        if not _products_refreshing:
            _start_products_refresh_locked()
        _products_cache_condition.wait_for(
            lambda: _products_cache is not None or not _products_refreshing
        )
        if _products_cache is not None:
            return _products_cache
        _products_retry_at = time.monotonic() + PRODUCT_CACHE_TTL_SECONDS
        raise RuntimeError("Product data could not be loaded from SQL Server.")


class ApiHandler(BaseHTTPRequestHandler):
    server_version = "Wf10ReadOnlyApi/1.0"

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/wf10":
            try:
                self.send_json(200, {"data": get_cached_products()})
            except Exception as error:
                logging.error("Product query failed (%s): %s", type(error).__name__, error)
                self.send_json(500, {"error": "Unable to fetch product data from SQL Server."})
            return

        if path == "/api/photo-prices":
            self.send_json(200, get_photo_price_status())
            return

        if path.startswith("/images/local/"):
            self.send_optimized_product_image(path.removeprefix("/images/local/"))
            return

        if path.startswith("/images/cutno/"):
            filename = PurePosixPath(
                unquote(path.removeprefix("/images/cutno/")).replace("\\", "/")
            ).name
            token = _register_product_image(CUTNO_SOURCE_IMAGE_ROOT / filename)
            if token is None:
                self.send_json(404, {"error": "Image not found."})
            else:
                self.send_optimized_product_image(token)
            return

        if path.startswith("/images/"):
            self.send_product_image(path.removeprefix("/images/"), IMAGE_ROOT)
            return

        self.send_json(404, {"error": "Not found."})

    def send_json(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, default=str, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_product_image(self, encoded_name: str, image_root: Path) -> None:
        filename = PurePosixPath(unquote(encoded_name).replace("\\", "/")).name
        if not filename or filename in {".", ".."}:
            self.send_json(404, {"error": "Image not found."})
            return
        try:
            image_bytes = (image_root / filename).read_bytes()
        except OSError:
            self.send_json(404, {"error": "Image not found."})
            return

        self.send_response(200)
        content_type = (
            "image/webp"
            if filename.casefold().endswith(".webp")
            else mimetypes.guess_type(filename)[0] or "application/octet-stream"
        )
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Content-Length", str(len(image_bytes)))
        self.end_headers()
        self.wfile.write(image_bytes)

    def send_optimized_product_image(self, encoded_name: str) -> None:
        token = PurePosixPath(unquote(encoded_name).replace("\\", "/")).name
        image_bytes = _get_product_image_bytes(token)
        if image_bytes is None:
            self.send_json(404, {"error": "Image not found or could not be optimized."})
            return

        self.send_response(200)
        self.send_header("Content-Type", "image/webp")
        self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Content-Length", str(len(image_bytes)))
        self.end_headers()
        self.wfile.write(image_bytes)

    def log_message(self, message: str, *args: object) -> None:
        logging.info("%s - %s", self.address_string(), message % args)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    server = ThreadingHTTPServer((HOST, PORT), ApiHandler)
    print(f"Python SQL API listening on http://{HOST}:{PORT}")
    _start_products_refresh()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping Python SQL API.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
