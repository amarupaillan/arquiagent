"""Invented files: images that are only a header, and programs that misbehave."""

from __future__ import annotations

import struct
from pathlib import Path


def jpeg(width: int = 1600, height: int = 1200, before: bytes = b"") -> bytes:
    """Enough of a JPEG to say its size. There is no picture inside."""
    frame = b"\xff\xc0" + struct.pack(">HBHHB", 17, 8, height, width, 3) + bytes(9)
    return b"\xff\xd8" + before + frame + b"\xff\xd9"


def exif(orientation: int, order: str = ">") -> bytes:
    """The piece of a JPEG where a phone says how the photo was held."""
    mark = b"MM\0*" if order == ">" else b"II*\0"
    other = struct.pack(order + "HHII", 0x010F, 2, 4, 0)
    turn = struct.pack(order + "HHIHH", 0x0112, 3, 1, orientation, 0)
    tiff = mark + struct.pack(order + "IH", 8, 2) + other + turn + bytes(4)
    return b"\xff\xe1" + struct.pack(">H", len(tiff) + 8) + b"Exif\0\0" + tiff


def png(width: int, height: int) -> bytes:
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I4sII", 13, b"IHDR", width, height) + bytes(9)


def fill(folder: Path, names: list[str], data: bytes | None = None) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    for name in names:
        (folder / name).write_bytes(data or jpeg())
    return folder


def program(path: Path, body: str) -> Path:
    """An executable written in Python."""
    import sys

    path.write_text(f"#!{sys.executable} -I\n{body}", encoding="utf-8")
    path.chmod(0o755)
    return path
