# from __future__ import annotations

# import json
# import logging
# import mimetypes
# import os
# from decimal import Decimal
# from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
# from pathlib import Path, PurePosixPath
# from urllib.parse import quote, unquote, urlsplit

# import pyodbc
# from dotenv import load_dotenv

# if __package__:
#     from .photo_prices import get_photo_price_status, schedule_photo_prices
# else:
#     from photo_prices import get_photo_price_status, schedule_photo_prices

# BACKEND_DIR = Path(__file__).resolve().parent
# ROOT_DIR = BACKEND_DIR.parent
# for env_file in (BACKEND_DIR / ".env", ROOT_DIR / ".env.local", ROOT_DIR / ".env"):
#     load_dotenv(env_file, override=False)

# IMAGE_ROOT = Path(os.environ.get("IMAGE_ROOT", r"\\filedisk\egs\ACTUALP"))
# HOST = os.environ.get("API_HOST", "127.0.0.1")
# PORT = int(os.environ.get("API_PORT", "8000"))
# PUBLIC_API_URL = os.environ.get("API_PUBLIC_URL", f"http://127.0.0.1:{PORT}")
# PRODUCT_QUERY = r"""
# SELECT
#     cutno,
#     style,
#     color,
#     SUM(total_balance) AS total_balance,
#     SUM(total_balance_amt) AS total_balance_amt,
#     '\\filedisk\egs\ACTUALP\' + RTRIM(style) + '_' + RTRIM(color) + '.jpg' AS img
# FROM v_actual_garment
# GROUP BY cutno, style, color
# """


# def _odbc_value(value: str) -> str:
#     return "{" + value.replace("}", "}}") + "}"


# def connection_string() -> str:
#     server = os.environ.get("DB_SERVER")
#     database = os.environ.get("DB_DATABASE")
#     user = os.environ.get("DB_USERNAME") or os.environ.get("DB_USER")
#     password = os.environ.get("DB_PASSWORD")
#     port = os.environ.get("DB_PORT")
#     driver = os.environ.get(
#         "DB_DRIVER",
#         os.environ.get("DB_ODBC_DRIVER", "SQL Server Native Client 10.0"),
#     )
#     trusted = os.environ.get("DB_TRUSTED_CONNECTION", "no").lower() in {"yes", "true", "1"}

#     missing = [
#         name
#         for name, value in (("DB_SERVER", server), ("DB_DATABASE", database))
#         if not value
#     ]
#     if not trusted:
#         missing.extend(
#             name
#             for name, value in (("DB_USERNAME/DB_USER", user), ("DB_PASSWORD", password))
#             if not value
#         )
#     if missing:
#         raise RuntimeError(f"Backend database configuration is missing: {', '.join(missing)}.")

#     server_name = f"{server},{port}" if port else server
#     parts = [
#         f"DRIVER={_odbc_value(driver)}",
#         f"SERVER={_odbc_value(server_name)}",
#         f"DATABASE={_odbc_value(database)}",
#         "Encrypt=no",
#         "TrustServerCertificate=yes",
#     ]
#     if trusted:
#         parts.append("Trusted_Connection=yes")
#     else:
#         parts.extend((f"UID={_odbc_value(user or '')}", f"PWD={_odbc_value(password or '')}"))
#     return ";".join(parts) + ";"


# def fetch_products() -> list[dict[str, object]]:
#     with pyodbc.connect(connection_string(), timeout=15) as connection:
#         connection.timeout = 60
#         cursor = connection.cursor()
#         rows = cursor.execute(PRODUCT_QUERY).fetchall()
#         names = [column[0] for column in cursor.description]

#         image_paths: list[tuple[str, Path]] = []
#         for row in rows:
#             values = dict(zip(names, row))
#             raw_image = str(values.get("img") or "").replace("\\", "/").strip()
#             filename = PurePosixPath(raw_image).name
#             if filename:
#                 image_paths.append((filename, IMAGE_ROOT / filename))
#         photo_prices = schedule_photo_prices(image_paths)

#         products: list[dict[str, object]] = []
#         for row in rows:
#             product = dict(zip(names, row))
#             raw_image = str(product.get("img") or "").replace("\\", "/").strip()
#             filename = PurePosixPath(raw_image).name
#             photo_key = filename.casefold()
#             photo_price = photo_prices.get(photo_key, {"price": None, "status": "unavailable"})
#             product["img"] = (
#                 f"{PUBLIC_API_URL}/images/{quote(filename)}" if filename else ""
#             )
#             product["photo_price_key"] = photo_key
#             product["photo_price"] = photo_price["price"]
#             product["photo_price_status"] = photo_price["status"]
#             for key, value in tuple(product.items()):
#                 if isinstance(value, Decimal):
#                     product[key] = float(value)
#             products.append(product)
#         return products


# class ApiHandler(BaseHTTPRequestHandler):
#     server_version = "Wf10ReadOnlyApi/1.0"

#     def do_GET(self) -> None:
#         path = urlsplit(self.path).path
#         if path == "/api/wf10":
#             try:
#                 self.send_json(200, {"data": fetch_products()})
#             except Exception as error:
#                 logging.error("Product query failed (%s): %s", type(error).__name__, error)
#                 self.send_json(500, {"error": "Unable to fetch product data from SQL Server."})
#             return

#         if path == "/api/photo-prices":
#             self.send_json(200, get_photo_price_status())
#             return

#         if path.startswith("/images/"):
#             self.send_product_image(path.removeprefix("/images/"))
#             return

#         self.send_json(404, {"error": "Not found."})

#     def send_json(self, status: int, payload: dict[str, object]) -> None:
#         body = json.dumps(payload, default=str, ensure_ascii=False).encode("utf-8")
#         self.send_response(status)
#         self.send_header("Content-Type", "application/json; charset=utf-8")
#         self.send_header("Cache-Control", "no-store")
#         self.send_header("Content-Length", str(len(body)))
#         self.end_headers()
#         self.wfile.write(body)

#     def send_product_image(self, encoded_name: str) -> None:
#         filename = PurePosixPath(unquote(encoded_name).replace("\\", "/")).name
#         if not filename or filename in {".", ".."}:
#             self.send_json(404, {"error": "Image not found."})
#             return
#         try:
#             image_bytes = (IMAGE_ROOT / filename).read_bytes()
#         except OSError:
#             self.send_json(404, {"error": "Image not found."})
#             return

#         self.send_response(200)
#         self.send_header("Content-Type", mimetypes.guess_type(filename)[0] or "application/octet-stream")
#         self.send_header("Cache-Control", "public, max-age=300")
#         self.send_header("Content-Length", str(len(image_bytes)))
#         self.end_headers()
#         self.wfile.write(image_bytes)

#     def log_message(self, message: str, *args: object) -> None:
#         logging.info("%s - %s", self.address_string(), message % args)


# def main() -> None:
#     logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
#     server = ThreadingHTTPServer((HOST, PORT), ApiHandler)
#     print(f"Python SQL API listening on http://{HOST}:{PORT}")
#     try:
#         server.serve_forever()
#     except KeyboardInterrupt:
#         print("Stopping Python SQL API.")
#     finally:
#         server.server_close()


# if __name__ == "__main__":
#     main()




import os
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
import pyodbc

load_dotenv(Path(__file__).with_name(".env"), override=False)

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": ["http://localhost:3000", "http://127.0.0.1:3000"]}})

PRICE_RANGES = {
    "under-50": (0, 50),
    "50-100": (50, 100),
    "100-200": (100, 200),
    "200-plus": (200, None),
}

def get_connection():
    driver = os.getenv("SQL_DRIVER", "ODBC Driver 17 for SQL Server")
    server = os.getenv("SQL_SERVER", "localhost")
    port = os.getenv("SQL_PORT", "1433")
    database = os.getenv("SQL_DATABASE", "wf10")
    user = os.getenv("SQL_USER", "")
    password = os.getenv("SQL_PASSWORD", "")
    trusted = os.getenv("SQL_TRUSTED_CONNECTION", "no").lower() == "yes"
    trust_cert = os.getenv("SQL_TRUST_CERT", "yes").lower() == "yes"

    parts = [
        f"DRIVER={{{driver}}}",
        f"SERVER={server},{port}",
        f"DATABASE={database}",
        f"TrustServerCertificate={'yes' if trust_cert else 'no'}",
    ]
    if trusted:
        parts.append("Trusted_Connection=yes")
    else:
        parts.append(f"UID={user}")
        parts.append(f"PWD={password}")

    return pyodbc.connect(";".join(parts) + ";", timeout=5)

@app.get("/health")
def health():
    return jsonify({"ok": True})

@app.get("/api/products")
def get_products():
    division = request.args.get("division", "").strip()
    category = request.args.get("category", "").strip()
    fabric = request.args.get("fabric", "").strip()
    print_style = request.args.get("print", "").strip()
    stock = request.args.get("stock", "").strip().lower()
    price_key = request.args.get("price", "").strip().lower()
    search = request.args.get("q", "").strip()

    # Adjust column names here if your v_actual_garment view uses different aliases.
    sql = """
        SELECT TOP 200
            style_code,
            name,
            division,
            category,
            price,
            fabric,
            print_type,
            stock_qty,
            image_url
        FROM dbo.v_actual_garment
        WHERE 1 = 1
    """
    params = []

    if division:
        sql += " AND LOWER(division) = LOWER(?)"
        params.append(division)
    if category:
        sql += " AND LOWER(category) = LOWER(?)"
        params.append(category)
    if fabric:
        sql += " AND LOWER(fabric) = LOWER(?)"
        params.append(fabric)
    if print_style:
        sql += " AND LOWER(print_type) = LOWER(?)"
        params.append(print_style)
    if stock == "in":
        sql += " AND COALESCE(stock_qty, 0) > 0"
    elif stock == "out":
        sql += " AND COALESCE(stock_qty, 0) <= 0"
    if price_key in PRICE_RANGES:
        low, high = PRICE_RANGES[price_key]
        sql += " AND price >= ?"
        params.append(low)
        if high is not None:
            sql += " AND price < ?"
            params.append(high)
    if search:
        sql += " AND (name LIKE ? OR style_code LIKE ?)"
        like = f"%{search}%"
        params.extend([like, like])

    try:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(sql, params)
            columns = [col[0] for col in cursor.description]
            products = [dict(zip(columns, row)) for row in cursor.fetchall()]

        return jsonify({"products": products, "count": len(products)})
    except pyodbc.Error as exc:
        code = exc.args[0] if exc.args else "ODBC_ERROR"
        return jsonify({
            "error": "Unable to fetch product data from SQL Server.",
            "code": str(code),
            "detail": str(exc),
        }), 500
    except Exception as exc:
        return jsonify({
            "error": "Unable to fetch product data from SQL Server.",
            "detail": str(exc),
        }), 500

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=int(os.getenv("PORT", "5000")), debug=True)
