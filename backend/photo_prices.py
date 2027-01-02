from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
from collections import deque
from pathlib import Path
from typing import Any

try:
    from winrt.windows.graphics.imaging import BitmapDecoder
    from winrt.windows.media.ocr import OcrEngine
    from winrt.windows.storage import FileAccessMode, StorageFile
    _WINRT_OCR_AVAILABLE = True
except ImportError:
    BitmapDecoder = None  # type: ignore[assignment]
    OcrEngine = None  # type: ignore[assignment]
    FileAccessMode = None  # type: ignore[assignment]
    StorageFile = None  # type: ignore[assignment]
    _WINRT_OCR_AVAILABLE = False

CACHE_FILE = Path(__file__).resolve().parent / ".photo-price-cache.json"
PRICE_PATTERN = re.compile(r"\$\s*(\d{1,4}(?:,\d{3})*(?:\.\d{2})?)")
DECIMAL_PATTERN = re.compile(r"\b(\d{1,4}\.\d{2})\b")

_lock = threading.Lock()
_cache: dict[str, dict[str, Any]] = {}
_cache_loaded = False
_queue: deque[tuple[str, Path, int, int]] = deque()
_queued: set[str] = set()
_statuses: dict[str, str] = {}
_running = False
_completed = 0
_total = 0


def _image_key(filename: str) -> str:
    return filename.casefold()


def _load_cache() -> None:
    global _cache_loaded, _cache
    if _cache_loaded:
        return
    _cache_loaded = True
    try:
        _cache = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        _cache = {}
    except (OSError, json.JSONDecodeError):
        logging.exception("Could not read the cached photo prices.")
        _cache = {}


def _save_cache() -> None:
    temporary = CACHE_FILE.with_suffix(".tmp")
    try:
        temporary.write_text(json.dumps(_cache, separators=(",", ":")), encoding="utf-8")
        temporary.replace(CACHE_FILE)
    except OSError:
        logging.exception("Could not save the photo-price cache.")
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            logging.exception("Could not remove the temporary photo-price cache.")


def _parse_price(text: str) -> float | None:
    matches = PRICE_PATTERN.findall(text)
    if not matches:
        matches = DECIMAL_PATTERN.findall(text)
    if not matches:
        return None
    price = float(matches[-1].replace(",", ""))
    return price if price > 0 else None


async def _read_photo_price(engine: OcrEngine, path: Path) -> float | None:
    file = await StorageFile.get_file_from_path_async(str(path))
    stream = await file.open_async(FileAccessMode.READ)
    decoder = await BitmapDecoder.create_async(stream)
    bitmap = await decoder.get_software_bitmap_async()
    result = await engine.recognize_async(bitmap)
    return _parse_price(result.text)


async def _process_queue() -> None:
    global _running, _completed
    try:
        engine = OcrEngine.try_create_from_user_profile_languages()
        if engine is None:
            raise RuntimeError("Windows OCR has no supported language installed.")

        while True:
            with _lock:
                if not _queue:
                    _running = False
                    _save_cache()
                    return
                key, path, modified, size = _queue.popleft()

            try:
                price = await _read_photo_price(engine, path)
                if price is None:
                    logging.warning("No printed price was recognized in %s.", path.name)
            except Exception:
                logging.exception("Could not read the printed price from %s.", path.name)
                price = None

            with _lock:
                _queued.discard(key)
                if price is not None:
                    _cache[key] = {"modified": modified, "size": size, "price": price}
                    _statuses[key] = "ready"
                else:
                    _statuses[key] = "unavailable"
                _completed += 1
                if _completed % 20 == 0 or not _queue:
                    _save_cache()
    except Exception:
        logging.exception("The Windows photo-price OCR worker stopped unexpectedly.")
        with _lock:
            while _queue:
                key, _, _, _ = _queue.popleft()
                _queued.discard(key)
                _statuses[key] = "unavailable"
                _completed += 1
            _running = False


def schedule_photo_prices(images: list[tuple[str, Path]]) -> dict[str, dict[str, object]]:
    global _running, _total
    scheduled: list[tuple[str, Path, int, int]] = []
    current: dict[str, dict[str, object]] = {}

    with _lock:
        _load_cache()
        for filename, path in images:
            key = _image_key(filename)
            if key in current:
                continue
            try:
                stat = path.stat()
            except OSError:
                logging.warning("Product image is unavailable for price reading: %s.", path)
                _statuses[key] = "unavailable"
                current[key] = {"price": None, "status": "unavailable"}
                continue

            cached = _cache.get(key)
            if (
                cached
                and cached.get("modified") == stat.st_mtime_ns
                and cached.get("size") == stat.st_size
            ):
                price = cached.get("price")
                _statuses[key] = "ready"
                current[key] = {"price": price, "status": "ready"}
                continue

            if not _WINRT_OCR_AVAILABLE:
                _statuses[key] = "unavailable"
                current[key] = {"price": None, "status": "unavailable"}
                continue

            if key not in _queued:
                scheduled.append((key, path, stat.st_mtime_ns, stat.st_size))
                _queued.add(key)
                _statuses[key] = "pending"
            current[key] = {"price": None, "status": "pending"}

        if scheduled:
            _queue.extend(scheduled)
            _total += len(scheduled)
        if _queue and not _running:
            _running = True
            threading.Thread(
                target=lambda: asyncio.run(_process_queue()),
                name="photo-price-ocr",
                daemon=True,
            ).start()

    return current


def get_photo_price_status() -> dict[str, object]:
    with _lock:
        _load_cache()
        prices = {
            key: value["price"]
            for key, value in _cache.items()
            if _statuses.get(key) == "ready" and "price" in value
        }
        return {
            "prices": prices,
            "statuses": dict(_statuses),
            "completed": _completed,
            "total": _total,
            "running": _running,
        }
