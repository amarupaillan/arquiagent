"""The photos, checked before any image library opens them (AC-E7).

The size comes from the header, read here byte by byte: a file that lies about being an image, or
an image that would fill the memory, never reaches COLMAP."""

from __future__ import annotations

import re
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from model_worker.errors import ScanError

MIB = 1024 * 1024
MIN_PHOTOS = 5
MAX_PHOTOS = 400
"""The most that `levanta.scan` and the shared format accept."""
MAX_FILE_BYTES = 25 * MIB
MAX_TOTAL_BYTES = 2048 * MIB
MIN_SIDE_PX = 320
MAX_SIDE_PX = 12_000
MAX_PIXELS = 50_000_000
"""A 48 Mpx photo of a phone fits."""

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,94}\.(?:jpe?g|png)", re.IGNORECASE)
_PNG = b"\x89PNG\r\n\x1a\n"
# Start of frame, in all its kinds. C4, C8 and CC share the range and are something else.
_JPEG_FRAMES = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
_HEADER_BYTES = 4 * MIB
"""EXIF, its thumbnail and the colour profile go before the size."""


@dataclass(frozen=True)
class PhotoFile:
    name: str
    path: Path
    width_px: int
    height_px: int
    orientation: int | None = None
    """How the pixels have to be turned to stand up, as EXIF says it: 1, 3, 6 or 8."""


def _heic(name: str) -> ScanError:
    return ScanError(
        "HEIC_PHOTO",
        f"{name[:80]} es una foto HEIC, el formato del iPhone. Hay que pasarla a JPEG: "
        "sips -s format jpeg *.HEIC --out <carpeta nueva>",
    )


def check_name(name: str) -> None:
    if name.lower().endswith((".heic", ".heif")):
        raise _heic(name)
    if not NAME.fullmatch(name):
        raise ScanError("BAD_PHOTO_NAME", f"El nombre {name[:80]!r} no es el de una foto.")


def check_count(count: int) -> None:
    if count < MIN_PHOTOS:
        raise ScanError("FEW_PHOTOS", f"Hacen falta al menos {MIN_PHOTOS} fotos, y hay {count}.")
    if count > MAX_PHOTOS:
        raise ScanError("TOO_MANY_PHOTOS", f"Son más de {MAX_PHOTOS} fotos.")


def _jpeg_size(data: bytes) -> tuple[int, int] | None:
    at = 2
    while at + 9 <= len(data):
        if data[at] != 0xFF:
            return None
        marker = data[at + 1]
        if marker == 0xFF:  # filler
            at += 1
            continue
        if marker in _JPEG_FRAMES:
            height = int.from_bytes(data[at + 5 : at + 7], "big")
            return int.from_bytes(data[at + 7 : at + 9], "big"), height
        length = int.from_bytes(data[at + 2 : at + 4], "big")
        if marker in (0xD9, 0xDA) or 0xD0 <= marker <= 0xD8 or length < 2:
            return None  # the image starts, or ends, without having said its size
        at += 2 + length
    return None


def exif_orientation(data: bytes) -> int | None:
    """The EXIF orientation of a JPEG, 1 to 8. None when it does not say."""
    if not data.startswith(b"\xff\xd8\xff"):
        return None
    at = 2
    while at + 4 <= len(data) and data[at] == 0xFF:
        marker, length = data[at + 1], int.from_bytes(data[at + 2 : at + 4], "big")
        if marker == 0xE1 and data[at + 4 : at + 10] == b"Exif\0\0":
            return _orientation(data[at + 10 : at + 2 + length])
        if not 0xE0 <= marker <= 0xEF or length < 2:
            return None  # the notes of the camera go first
        at += 2 + length
    return None


def _orientation(tiff: bytes) -> int | None:
    order: Literal["little", "big"] = "little" if tiff[:2] == b"II" else "big"

    def number(at: int, size: int) -> int:
        return int.from_bytes(tiff[at : at + size], order)

    first = number(4, 4)
    for entry in range(min(number(first, 2), 200)):
        at = first + 2 + 12 * entry
        if number(at, 2) == 0x0112:
            value = number(at + 8, 2)
            return value if 1 <= value <= 8 else None
    return None


def image_size(data: bytes) -> tuple[int, int] | None:
    """Width and height from the first bytes of a JPEG or a PNG. None if it is neither."""
    if data.startswith(b"\xff\xd8\xff"):
        return _jpeg_size(data)
    if data.startswith(_PNG) and data[12:16] == b"IHDR" and len(data) >= 24:
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    return None


def check_photo(path: Path) -> PhotoFile:
    check_name(path.name)
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode):
        raise ScanError("NOT_AN_IMAGE", f"{path.name} no es un archivo.")
    if info.st_size > MAX_FILE_BYTES:
        raise ScanError("PHOTO_TOO_BIG", f"{path.name} pesa más de {MAX_FILE_BYTES // MIB} MB.")
    with path.open("rb") as file:
        data = file.read(_HEADER_BYTES)
    size, orientation = image_size(data), exif_orientation(data)
    if data[4:12] in (b"ftypheic", b"ftypheix", b"ftypmif1"):
        raise _heic(path.name)
    if size is None:
        raise ScanError("NOT_AN_IMAGE", f"{path.name} no es una foto JPEG o PNG.")
    if min(size) < MIN_SIDE_PX:
        raise ScanError("PHOTO_TOO_SMALL", f"{path.name} mide menos de {MIN_SIDE_PX} píxeles.")
    if max(size) > MAX_SIDE_PX or size[0] * size[1] > MAX_PIXELS:
        raise ScanError("PHOTO_TOO_BIG", f"{path.name} tiene demasiados píxeles.")
    if orientation in (2, 4, 5, 7):
        raise ScanError(
            "MIRRORED_PHOTO",
            f"{path.name} está guardada como en un espejo. La pieza saldría al revés.",
        )
    return PhotoFile(path.name, path, *size, orientation)


def check_photos(folder: Path) -> list[PhotoFile]:
    """All the photos of the folder, in order. One bad file rejects the whole scan. Hidden files
    and `poses.json` are not photos."""
    paths = sorted(p for p in folder.iterdir() if p.name[0] != "." and p.name != "poses.json")
    check_count(len(paths))
    photos = [check_photo(p) for p in paths]
    if sum(p.path.stat().st_size for p in photos) > MAX_TOTAL_BYTES:
        raise ScanError("PHOTOS_TOO_BIG", "Las fotos juntas pesan demasiado.")
    return photos
