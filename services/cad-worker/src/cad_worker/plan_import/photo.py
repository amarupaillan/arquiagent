"""Una foto que el navegador no sabe abrir (HEIC de iPhone, TIFF de un escáner) pasa a JPEG.

`pi-heif` y no `pillow-heif`: las ruedas de esta última traen x265, que es GPL."""

from __future__ import annotations

import base64
import io
from pathlib import Path
from typing import Any, cast

from PIL import Image, ImageOps, UnidentifiedImageError

from cad_worker.plan_import.model import Refused

MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_PIXELS = 120_000_000
MAX_SIDE = 3000
FORMATS = ("HEIF", "TIFF")


def to_jpeg(path: Path) -> dict[str, Any]:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Esa foto pesa más de 50 MB.")
    import pi_heif

    pi_heif.register_heif_opener()
    Image.MAX_IMAGE_PIXELS = None  # el tope se revisa abajo, con un motivo en español
    try:
        with Image.open(path, formats=FORMATS) as image:
            if image.width * image.height > MAX_PIXELS:
                raise Refused("Esa foto es demasiado grande. Achíquela y vuelva a subirla.")
            image.load()
            upright = ImageOps.exif_transpose(image)
            clear = _eight_bits(upright).convert("RGBA")
    except (UnidentifiedImageError, OSError, SyntaxError, RuntimeError) as exc:
        raise Refused("No pude abrir esa foto. Guárdela como JPG y vuelva a subirla.") from exc
    clear.thumbnail((MAX_SIDE, MAX_SIDE))
    sheet = Image.new("RGB", clear.size, "white")
    sheet.paste(clear, mask=clear.getchannel("A"))
    out = io.BytesIO()
    sheet.save(out, "JPEG", quality=88)
    return {"version": 1, "kind": "photo", "jpeg": base64.b64encode(out.getvalue()).decode()}


def _eight_bits(image: Image.Image) -> Image.Image:
    """Un escáner puede guardar más de 8 bits por punto: al convertirlo sin escalar queda blanco."""
    if not image.mode.startswith(("I", "F")):
        return image
    wide = image.convert("F")
    low, high = cast(tuple[float, float], wide.getextrema())
    if image.mode.startswith("I;16"):
        low, high = 0.0, 65535.0
    if not high > low:
        low, high = 0.0, max(high, 1.0)
    factor = 255.0 / (high - low)
    return wide.point(lambda v: v * factor - low * factor).convert("L")
