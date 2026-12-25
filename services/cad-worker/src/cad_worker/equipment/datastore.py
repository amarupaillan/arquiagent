"""Lee los sólidos que un DWG guarda en su almacén. Desde 2013 van en una sección aparte, en varios
tramos, y los de más de 256 KB van en páginas. `ezdwg` solo entrega los del primer tramo.

Escrito con la descripción pública del formato (Open Design Specification, sección 24)."""

from __future__ import annotations

import struct
from collections.abc import Iterator

from ezdwg import raw

SECTION = "AcDb:AcDsPrototype_1b"
_FILE = b"jard"
_SEGMENT = 48  # lo que mide el encabezado de un tramo
_PAGED = 0xBB106BB1
_DATA, _PAGE = b"_data_", b"blob01"


def stored_solids(file: str) -> dict[int, bytes]:
    """Los sólidos, por el número de su entidad. Uno que no calza se omite."""
    names = [one[0] for one in raw.list_section_locators(file)]
    if SECTION not in names:
        return {}
    data = bytes(raw.read_section_bytes(file, names.index(SECTION)))
    try:
        segments = _segments(data)
    except struct.error:
        return {}
    found: dict[int, bytes] = {}
    for kind, start, size in segments:
        if kind != _DATA:
            continue
        for handle, at in _records(data, start, size):
            try:
                solid = _solid(data, segments, at)
            except (struct.error, IndexError):
                continue
            if solid is not None:
                found[handle] = solid
    return found


def _segments(data: bytes) -> list[tuple[bytes, int, int]]:
    """(clase, dónde parte, cuánto mide)."""
    if data[:4] != _FILE:
        return []
    index, _, count = struct.unpack_from("<3i", data, 24)
    if index < 0 or not 0 <= count <= len(data) // 12:
        return []
    found: list[tuple[bytes, int, int]] = []
    for i in range(count):
        start, size = struct.unpack_from("<QI", data, index + _SEGMENT + 12 * i)
        found.append((data[start + 2 : start + 8] if size else b"", start, size))
    return found


def _records(data: bytes, start: int, size: int) -> Iterator[tuple[int, int]]:
    """El número de cada entidad y dónde están sus datos."""
    at = start + _SEGMENT
    try:
        base = start + 16 * struct.unpack_from("<i", data, start + 36)[0]
        end = min(base, start + size)
        while at < end:
            length, _, handle, offset = struct.unpack_from("<IIQI", data, at)
            if length < 20:
                return
            yield handle, base + offset
            at += length
    except struct.error:
        return


def _solid(data: bytes, segments: list[tuple[bytes, int, int]], at: int) -> bytes | None:
    length = struct.unpack_from("<I", data, at)[0]
    if length != _PAGED:
        solid = data[at + 4 : at + 4 + length]
        return solid if len(solid) == length and b" BinaryFil" in solid[:16] else None
    total, count = struct.unpack_from("<QI", data, at + 4)
    if total > len(data) or count > len(segments):
        return None
    parts: list[bytes] = []
    for i in range(count):
        kind, start, _ = segments[struct.unpack_from("<I", data, at + 36 + 8 * i)[0]]
        if kind != _PAGE:
            return None
        size = struct.unpack_from("<Q", data, start + _SEGMENT + 24)[0]
        first = start + _SEGMENT + 32
        parts.append(data[first : first + size])
    solid = b"".join(parts)
    return solid if len(solid) == total else None
