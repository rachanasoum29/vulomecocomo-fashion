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
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
import pyodbc

load_dotenv(Path(__file__).with_name(".env"), override=False)

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": "*"}})

PRICE_RANGES = {
    "under-50": (0, 50),
    "50-100": (50, 100),
    "100-200": (100, 200),
    "200-plus": (200, None),
}


def _env(*names: str, default: str = "") -> str:
    for name in names:
        value = os.getenv(name)
        if value is not None and value.strip() != "":
            return value.strip()
    return default


def get_connection():
    driver = _env("DB_DRIVER", "DB_ODBC_DRIVER", "SQL_DRIVER", default="ODBC Driver 17 for SQL Server")
    server = _env("DB_SERVER", "SQL_SERVER", default="localhost")
    port = _env("DB_PORT", "SQL_PORT", default="")
    database = _env("DB_DATABASE", "SQL_DATABASE", default="wf10")
    user = _env("DB_USERNAME", "DB_USER", "SQL_USER", default="")
    password = _env("DB_PASSWORD", "SQL_PASSWORD", default="")
    trusted = _env("DB_TRUSTED_CONNECTION", "SQL_TRUSTED_CONNECTION", default="no").lower() in {"yes", "true", "1"}
    trust_cert = _env("DB_TRUST_CERT", "SQL_TRUST_CERT", default="yes").lower() in {"yes", "true", "1"}

    server_name = f"{server},{port}" if port and "," not in server else server
    parts = [
        f"DRIVER={{{driver}}}",
        f"SERVER={server_name}",
        f"DATABASE={database}",
        "Encrypt=no",
        f"TrustServerCertificate={'yes' if trust_cert else 'no'}",
    ]
    if trusted:
        parts.append("Trusted_Connection=yes")
    else:
        parts.append(f"UID={user}")
        parts.append(f"PWD={password}")

    return pyodbc.connect(";".join(parts) + ";", timeout=5)


def _serialize_row(columns: list[str], row) -> dict:
    item = {}
    for col, val in zip(columns, row):
        if isinstance(val, Decimal):
            item[col] = float(val)
        elif isinstance(val, str):
            item[col] = val.strip()
        else:
            item[col] = val
    return item


def _get_table_columns(cursor, table_name: str) -> list[str]:
    clean_name = table_name.replace("[", "").replace("]", "")
    if "." in clean_name:
        schema_name, object_name = clean_name.split(".", 1)
    else:
        schema_name, object_name = "dbo", clean_name

    cursor.execute(
        """
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
        ORDER BY ORDINAL_POSITION
        """,
        [schema_name, object_name],
    )
    return [row[0] for row in cursor.fetchall()]


def _quote_ident(name: str) -> str:
    return "[" + name.replace("]", "]]") + "]"


def _resolve_target_table() -> str:
    raw = _env("DB_TABLE", "SQL_TABLE", default="dbo.v_actual_garment")
    parts = [p.strip() for p in raw.split(".") if p.strip()]
    return ".".join(_quote_ident(p.replace("[", "").replace("]", "")) for p in parts)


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
            products = [_serialize_row(columns, row) for row in cursor.fetchall()]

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


@app.get("/api/products/<cutno>")
@app.get("/api/garments/<cutno>")
def get_products_by_cutno(cutno: str):
    return _query_cutno_and_print(cutno=cutno, id_print=None)


@app.get("/api/products/<cutno>/<id_print>")
@app.get("/api/garments/<cutno>/<id_print>")
@app.get("/<cutno>/<id_print>")
def get_product_by_cutno_and_print(cutno: str, id_print: str):
    return _query_cutno_and_print(cutno=cutno, id_print=id_print)


def _query_cutno_and_print(cutno: str, id_print: str | None):
    clean_cutno = cutno.strip()
    clean_id_print = id_print.strip() if id_print else None
    table_sql = _resolve_target_table()
    raw_table = _env("DB_TABLE", "SQL_TABLE", default="dbo.v_actual_garment")

    try:
        with get_connection() as conn:
            cursor = conn.cursor()
            columns_in_table = _get_table_columns(cursor, raw_table)
            lower_map = {col.lower(): col for col in columns_in_table}

            configured_cutno = _env("DB_CUTNO_COL", "SQL_CUTNO_COL", default="")
            cutno_col = lower_map.get(configured_cutno.lower()) if configured_cutno else None
            if not cutno_col:
                for candidate in ("cutno", "cut_no", "cut"):
                    if candidate in lower_map:
                        cutno_col = lower_map[candidate]
                        break

            if not cutno_col:
                return jsonify({
                    "ok": False,
                    "connected": True,
                    "status": "schema_mismatch",
                    "cutno": clean_cutno,
                    "id_print": clean_id_print,
                    "data": None,
                    "items": [],
                    "error": f"No cutno column found in {raw_table}.",
                }), 500

            where_clauses = [f"LTRIM(RTRIM(CAST({_quote_ident(cutno_col)} AS NVARCHAR(100)))) = ?"]
            params: list[str] = [clean_cutno]

            if clean_id_print is not None:
                configured_print = _env("DB_ID_PRINT_COL", "SQL_ID_PRINT_COL", default="")
                print_cols: list[str] = []
                if configured_print and configured_print.lower() in lower_map:
                    print_cols.append(lower_map[configured_print.lower()])
                else:
                    for candidate in ("id_print", "print_id", "style", "style_code", "print_type", "color"):
                        if candidate in lower_map:
                            print_cols.append(lower_map[candidate])

                if not print_cols:
                    return jsonify({
                        "ok": False,
                        "connected": True,
                        "status": "schema_mismatch",
                        "cutno": clean_cutno,
                        "id_print": clean_id_print,
                        "data": None,
                        "items": [],
                        "error": f"No id_print/style column found in {raw_table}.",
                    }), 500

                or_parts = [
                    f"LOWER(LTRIM(RTRIM(CAST({_quote_ident(col)} AS NVARCHAR(100))))) = LOWER(?)"
                    for col in print_cols
                ]
                where_clauses.append("(" + " OR ".join(or_parts) + ")")
                params.extend([clean_id_print] * len(print_cols))

            sql = f"SELECT TOP 100 * FROM {table_sql} WHERE {' AND '.join(where_clauses)}"
            cursor.execute(sql, params)
            columns = [col[0] for col in cursor.description]
            items = [_serialize_row(columns, row) for row in cursor.fetchall()]

        if not items:
            return jsonify({
                "ok": True,
                "connected": True,
                "status": "not_found",
                "cutno": clean_cutno,
                "id_print": clean_id_print,
                "count": 0,
                "data": None,
                "items": [],
                "message": "No matching records found in SQL Server.",
            }), 404

        return jsonify({
            "ok": True,
            "connected": True,
            "status": "ok",
            "cutno": clean_cutno,
            "id_print": clean_id_print,
            "count": len(items),
            "data": items[0],
            "items": items,
        })
    except pyodbc.Error as exc:
        code = exc.args[0] if exc.args else "ODBC_ERROR"
        return jsonify({
            "ok": True,
            "connected": False,
            "status": "local_network_unavailable",
            "cutno": clean_cutno,
            "id_print": clean_id_print,
            "count": 0,
            "data": None,
            "items": [],
            "code": str(code),
            "detail": str(exc),
            "message": "Local network SQL Server is not reachable yet.",
        }), 503
    except Exception as exc:
        return jsonify({
            "ok": False,
            "connected": False,
            "status": "error",
            "cutno": clean_cutno,
            "id_print": clean_id_print,
            "count": 0,
            "data": None,
            "items": [],
            "detail": str(exc),
            "message": "Unable to fetch product data from SQL Server.",
        }), 500


if __name__ == "__main__":
    app.run(host=_env("API_HOST", default="127.0.0.1"), port=int(_env("API_PORT", "PORT", default="5000")), debug=True)
