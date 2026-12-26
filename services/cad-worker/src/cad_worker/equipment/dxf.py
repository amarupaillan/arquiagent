"""Lee el 3D de un DXF: reúne lo mismo que `scene.py` saca de un DWG, y sigue el mismo camino."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

from cad_worker.equipment.place import Place
from cad_worker.equipment.sab import Record, Vec, read_sab
from cad_worker.equipment.sat import read_sat
from cad_worker.equipment.scene import BY_LAYER, SOLIDS, Entity, Insert, Reader, TooMuch
from cad_worker.ezdxf_api import ezdxf

MAX_FILE_BYTES = 150 * 1024 * 1024
MAX_GRID = 1000
BINARY = b"AutoCAD Binary DXF"


class DxfReader(Reader):
    def load(self) -> tuple[int, str]:
        self.found: dict[int, Any] = {}
        doc = open_dxf(self.path)
        if not _is_whole(self.path):
            self.scene.lost += 1
        self.layers = {}
        self.off = set()
        by_name: dict[str, int] = {}
        for layer in doc.layers:
            handle = _handle(layer)
            by_name[layer.dxf.name.lower()] = handle
            true = layer.dxf.get("true_color")
            self.layers[handle] = (layer.dxf.name, abs(layer.dxf.get("color", 7)), true)
            if layer.is_off() or layer.is_frozen():
                self.off.add(handle)
        model = str(doc.modelspace().block_record_name)
        for block in doc.blocks:
            # La hoja de impresión no se junta con el modelo.
            if block.is_any_paperspace:
                continue
            name = model if block.is_modelspace else block.name.lower()
            self.blocks[name] = [
                Entity(
                    _handle(one),
                    _kind(one),
                    by_name.get(str(one.dxf.get("layer", "0")).lower()),
                    one.dxf.get("color", BY_LAYER),
                    one.dxf.get("true_color"),
                )
                for one in block
                if self.keep(one)
            ]
        return int(doc.header.get("$INSUNITS", 0) or 0), model

    def keep(self, one: Any) -> bool:
        kind = _kind(one)
        handle = _handle(one)
        if one.dxf.get("invisible"):
            return False
        if kind == "INSERT":
            self.inserts[handle] = [
                Insert(each.dxf.name.lower(), _place(each)) for each in _each(one)
            ]
        self.found[handle] = one
        return True

    def solid_records(self, handle: int) -> list[Record] | None:
        one = self.found[handle]
        if one.has_binary_data:
            data = bytes(one.sab)
            return read_sab(data) if data else None
        return read_sat(one.sat) if one.sat else None

    def signature(self, handle: int) -> bytes | None:
        one = self.found[handle]
        if one.has_binary_data:
            return bytes(one.sab)
        return " ".join(one.sat[:3]).encode("utf-8", "replace")

    def polygons(self, one: Entity) -> Iterator[list[Vec]]:
        shape = self.found[one.handle]
        kind = shape.dxftype()
        if kind == "3DFACE":
            yield [_vec(point) for point in shape.wcs_vertices()]
        elif kind == "MESH":
            corners = [_vec(point) for point in shape.vertices]
            for face in shape.faces:
                if all(0 <= i < len(corners) for i in face):
                    yield [corners[i] for i in face]
        elif one.kind == "POLYLINE_PFACE":
            vertices, faces = shape.indexed_faces()
            corners = [_vec(vertex.dxf.location) for vertex in vertices]
            for face in faces:
                if all(0 <= i < len(corners) for i in face.indices):
                    yield [corners[i] for i in face.indices]
        else:
            m, n = shape.dxf.m_count, shape.dxf.n_count
            points = [_vec(vertex.dxf.location) for vertex in shape.vertices]
            yield from self.net(shape.dxf.flags, m, n, points)


def open_dxf(path: Path) -> Any:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise TooMuch
    from ezdxf import recover

    try:
        with path.open("rb") as file:
            is_binary = file.read(len(BINARY)) == BINARY
        # `recover` perdona los errores de otros programas, pero no lee el binario.
        doc = ezdxf.readfile(path) if is_binary else recover.readfile(path)[0]
    except (ezdxf.DXFError, AttributeError, TypeError) as exc:
        raise ValueError("no se pudo abrir el DXF") from exc
    return doc


def _is_whole(path: Path) -> bool:
    """Todo DXF termina en "EOF". A uno cortado le faltan partes, aunque se alcance a leer."""
    with path.open("rb") as file:
        file.seek(max(0, path.stat().st_size - 64))
        return b"EOF" in file.read()


def _kind(one: Any) -> str:
    """El nombre que le da `scene.py`."""
    kind = str(one.dxftype())
    if kind == "POLYLINE":
        if one.is_poly_face_mesh:
            return "POLYLINE_PFACE"
        return "POLYLINE_MESH" if one.is_polygon_mesh else kind
    if kind == "MESH":
        return "POLYLINE_MESH"
    return kind if kind in SOLIDS or kind in ("3DFACE", "INSERT") else "OTHER"


def _handle(one: Any) -> int:
    return int(one.dxf.handle, 16)


def _vec(point: Any) -> Vec:
    x, y, z = point
    return float(x), float(y), float(z)


def _each(insert: Any) -> list[Any]:
    if insert.mcount <= 1:
        return [insert]
    return list(insert.multi_insert()) if insert.mcount <= MAX_GRID else []


def _place(insert: Any) -> Place:
    x, y, z, at = (_vec(row[:3]) for row in insert.matrix44().rows())
    return Place(x, y, z, at)
