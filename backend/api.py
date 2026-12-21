from __future__ import annotations

import json
import logging
import mimetypes
import os
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

import pyodbc

BACKEND_DIR = Path(__file__).resolve().parent
IMAGE_ROOT = Path(r"\\filedisk\egs\ACTUALP")
HOST = os.environ.get("API_HOST", "127.0.0.1")
PORT = int(os.environ.get("API_PORT", "8000"))


def load_env_file() -> None:
    env_path = BACKEND_DIR / ".env"
    for line in env_path.read_text(encoding="utf-8-sig").splitlines():
        entry = line.strip()
        if not entry or entry.startswith("#") or "=" not in entry:
            continue
        key, value = entry.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())


load_env_file()

SQL = r"""
SELECT
    cutno,
    style,
    color,
    SUM(total_balance) AS total_balance,
    SUM(total_balance_amt) AS total_balance_amt,
    '\\filedisk\egs\ACTUALP\' + RTRIM(style) + '_' + RTRIM(color) + '.jpg' AS img
FROM v_actual_garment
GROUP BY cutno, style, color
"""


def connection_string() -> str:
    required = ("DB_SERVER", "DB_PORT", "DB_DATABASE", "DB_USER", "DB_PASSWORD")
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        raise RuntimeError("Backend database configuration is incomplete.")

    driver = os.environ.get("DB_ODBC_DRIVER", "SQL Server Native Client 10.0")
    return (
        f"DRIVER={{{driver}}};"
        f"SERVER={os.environ['DB_SERVER']},{os.environ['DB_PORT']};"
        f"DATABASE={os.environ['DB_DATABASE']};"
        f"UID={os.environ['DB_USER']};PWD={os.environ['DB_PASSWORD']};"
        "Encrypt=no;TrustServerCertificate=yes;"
    )


def fetch_products() -> list[dict[str, object]]:
    with pyodbc.connect(connection_string(), timeout=15) as connection:
        connection.timeout = 60
        cursor = connection.cursor()
        rows = cursor.execute(SQL).fetchall()
        names = [column[0] for column in cursor.description]
        products: list[dict[str, object]] = []
        for row in rows:
            product = dict(zip(names, row))
            raw_image = str(product.get("img") or "").replace("\\", "/")
            filename = Path(raw_image).name
            product["img"] = f"http://127.0.0.1:{PORT}/images/{quote(filename)}" if filename else ""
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
                logging.error("Product query failed (%s).", type(error).__name__)
                self.send_json(500, {"error": "Unable to fetch product data from SQL Server."})
            return

        if path.startswith("/images/"):
            self.send_product_image(path.removeprefix("/images/"))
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

    def send_product_image(self, encoded_name: str) -> None:
        filename = Path(unquote(encoded_name)).name
        if not filename or filename in {".", ".."}:
            self.send_json(404, {"error": "Image not found."})
            return
        image_path = IMAGE_ROOT / filename
        try:
            image_bytes = image_path.read_bytes()
        except OSError:
            self.send_json(404, {"error": "Image not found."})
            return

        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(filename)[0] or "application/octet-stream")
        self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Content-Length", str(len(image_bytes)))
        self.end_headers()
        self.wfile.write(image_bytes)

    def log_message(self, format: str, *args: object) -> None:
        logging.info("%s - %s", self.address_string(), format % args)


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
