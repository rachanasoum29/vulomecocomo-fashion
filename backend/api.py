from __future__ import annotations

import json
import logging
import mimetypes
import os
import re
import tempfile
from decimal import Decimal, ROUND_HALF_UP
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
CUTNO_IMAGE_ROOT = Path(os.environ.get("CUTNO_IMAGE_ROOT", r"C:\Img"))
MAX_PRODUCT_IMAGE_BYTES = 50_000
HOST = os.environ.get("API_HOST", "127.0.0.1")
PORT = int(os.environ.get("API_PORT", "8000"))
PUBLIC_API_URL = os.environ.get("API_PUBLIC_URL", f"http://127.0.0.1:{PORT}")
PRODUCT_QUERY = r"""
SELECT
    cutno,
    customer,
    buyer,
    contractor,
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
    compressed_sql_image = (
        _compress_sql_image(IMAGE_ROOT / fallback_filename)
        if fallback_filename
        else None
    )

    cutno_value = str(cutno or "").strip()
    if re.fullmatch(r"[A-Za-z0-9_-]+", cutno_value):
        pattern = re.compile(rf"{re.escape(cutno_value)}-(\d+)\.webp", re.IGNORECASE)
        cutno_images: list[tuple[int, Path]] = []
        try:
            for path in CUTNO_IMAGE_ROOT.glob(f"{cutno_value}-*.webp"):
                match = pattern.fullmatch(path.name)
                if match and path.is_file():
                    cutno_images.append((int(match.group(1)), path))
        except OSError:
            logging.exception("Could not search for product photos for cutno %s.", cutno_value)

        if cutno_images:
            cutno_images.sort(key=lambda item: item[0])
            return [(path.name, path) for _, path in cutno_images]

    if compressed_sql_image:
        return [(compressed_sql_image.name, compressed_sql_image)]
    return []


def _compress_sql_image(source_path: Path) -> Path | None:
    try:
        source_stat = source_path.stat()
    except OSError:
        logging.exception("SQL product image is not accessible: %s", source_path)
        return None

    cache_name = f"{source_path.stem}-{source_stat.st_mtime_ns}-{source_stat.st_size}.webp"
    cache_path = CUTNO_IMAGE_ROOT / cache_name
    try:
        if cache_path.is_file() and cache_path.stat().st_size < MAX_PRODUCT_IMAGE_BYTES:
            return cache_path
    except OSError:
        logging.exception("Could not check the cached product image: %s", cache_path)

    temporary_path: Path | None = None
    try:
        CUTNO_IMAGE_ROOT.mkdir(parents=True, exist_ok=True)
        with Image.open(source_path) as source:
            original = ImageOps.exif_transpose(source).convert("RGB")
            output: bytes | None = None
            for width in (640, 576, 512, 448, 384, 320):
                resized = original.copy()
                resized.thumbnail(
                    (width, round(width * 4 / 3)),
                    Image.Resampling.LANCZOS,
                )
                for quality in (65, 60, 55, 50, 45, 40, 35, 30):
                    buffer = BytesIO()
                    resized.save(buffer, format="WEBP", quality=quality, method=6)
                    if buffer.tell() < MAX_PRODUCT_IMAGE_BYTES:
                        output = buffer.getvalue()
                        break
                if output is not None:
                    break

        if output is None:
            logging.error(
                "Could not compress SQL product image below %s bytes: %s",
                MAX_PRODUCT_IMAGE_BYTES,
                source_path,
            )
            return None

        with tempfile.NamedTemporaryFile(
            dir=CUTNO_IMAGE_ROOT,
            prefix=".sql-image-",
            suffix=".tmp",
            delete=False,
        ) as temporary:
            temporary_path = Path(temporary.name)
            temporary.write(output)
        os.replace(temporary_path, cache_path)
        temporary_path = None
        return cache_path
    except (OSError, Image.DecompressionBombError) as error:
        logging.error(
            "Could not convert SQL product image %s (%s): %s",
            source_path,
            type(error).__name__,
            error,
        )
        return None
    finally:
        if temporary_path is not None:
            try:
                temporary_path.unlink(missing_ok=True)
            except OSError:
                logging.exception("Could not remove temporary product image %s.", temporary_path)


def _derive_unit_price(total_amount: object, total_balance: object) -> Decimal | None:
    if total_amount is None or total_balance is None:
        return None

    amount = Decimal(str(total_amount))
    balance = Decimal(str(total_balance))
    if balance == 0:
        return None
    return (amount / balance).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def fetch_products() -> list[dict[str, object]]:
    with pyodbc.connect(connection_string(), timeout=15) as connection:
        connection.timeout = 60
        cursor = connection.cursor()
        rows = cursor.execute(PRODUCT_QUERY).fetchall()
        names = [column[0] for column in cursor.description]

        selected_images: list[tuple[dict[str, object], list[tuple[str, Path]]]] = []
        image_paths: list[tuple[str, Path]] = []
        for row in rows:
            product = dict(zip(names, row))
            product_images = _resolve_product_images(
                product.get("cutno"),
                product.get("img"),
            )
            selected_images.append((product, product_images))
            if product_images:
                filename, image_path = product_images[0]
                image_paths.append((filename, image_path))
        photo_prices = schedule_photo_prices(image_paths)

        products: list[dict[str, object]] = []
        for product, product_images in selected_images:
            photo_key = product_images[0][0].casefold() if product_images else ""
            photo_price = photo_prices.get(photo_key, {"price": None, "status": "unavailable"})
            image_urls = [
                f"{PUBLIC_API_URL}/images/local/{quote(filename)}"
                for filename, _ in product_images
            ]
            product["img"] = image_urls[0] if image_urls else ""
            product["images"] = image_urls
            product["unit_price"] = _derive_unit_price(
                product.get("total_balance_amt"),
                product.get("total_balance"),
            )
            product["photo_price_key"] = photo_key
            product["photo_price"] = photo_price["price"]
            product["photo_price_status"] = photo_price["status"]
            for key in tuple(product):
                if key.casefold() in {"customer", "buyer", "contractor"}:
                    del product[key]
            for key, value in tuple(product.items()):
                if isinstance(value, Decimal):
                    product[key] = float(value)
            products.append(product)
        return products


class ApiHandler(BaseHTTPRequestHandler):
    server_version = "Wf10ReadOnlyApi/1.0"

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/wf10":
            try:
                self.send_json(200, {"data": fetch_products()})
            except Exception as error:
                logging.error("Product query failed (%s): %s", type(error).__name__, error)
                self.send_json(500, {"error": "Unable to fetch product data from SQL Server."})
            return

        if path == "/api/photo-prices":
            self.send_json(200, get_photo_price_status())
            return

        if path.startswith("/images/local/"):
            self.send_product_image(
                path.removeprefix("/images/local/"),
                CUTNO_IMAGE_ROOT,
            )
            return

        if path.startswith("/images/cutno/"):
            self.send_product_image(path.removeprefix("/images/cutno/"), CUTNO_IMAGE_ROOT)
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

    def log_message(self, message: str, *args: object) -> None:
        logging.info("%s - %s", self.address_string(), message % args)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    server = ThreadingHTTPServer((HOST, PORT), ApiHandler)
    print(f"Python SQL API listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopping Python SQL API.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
