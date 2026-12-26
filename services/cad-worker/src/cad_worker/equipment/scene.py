"""Lee un DWG o un DXF y junta lo que tiene volumen: caras sueltas y sólidos ACIS, cada uno en su
lugar.

El original no se toca. Las líneas, los textos y los símbolos no se ven en 3D y no se llevan."""

from __future__ import annotations

import base64
import struct
from abc import ABC, abstractmethod
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import ezdwg
from ezdwg import raw
from ezdxf.colors import aci2rgb

from cad_worker.equipment.datastore import stored_solids
from cad_worker.equipment.place import Place, insertion
from cad_worker.equipment.sab import BadSolid, Record, Vec, read_sab
from cad_worker.equipment.step import Color, StepFile, add_solid

SOLIDS = frozenset({"3DSOLID", "BODY", "SURFACE", "EXTRUDEDSURFACE", "REVOLVEDSURFACE"})
MESHES = frozenset({"POLYLINE_PFACE", "POLYLINE_MESH", "3DFACE"})
# Milímetros por unidad, según lo que declara el plano ($INSUNITS). 0: no lo dice; van milímetros.
MILLIMETRES = {0: 1.0, 1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0, 14: 100.0}
# Ningún equipo mide más de esto. Si se pasa con la unidad declarada y no en milímetros, el archivo
# venía en milímetros.
BIGGEST_MM = 8000.0
SMALLEST_MM = 50.0
# Quien exporta desde un programa de piezas deja esta firma, y el equipo parado sobre el eje Y.
EXPORTER = b"Open Design Alliance ACIS Builder"
# Otro programa de piezas, el de Coreco, se reconoce por el nombre del bloque que lo junta todo.
EXPORTER_BLOCK = "SGBREPBLOCK__"
GREY: Color = (0.72, 0.73, 0.75)
MAX_DEPTH = 24
MAX_TRIANGLES = 400_000
MAX_SOLID_FACES = 120_000
BY_BLOCK, BY_LAYER = 0, 256
STEEL: Color = (0.78, 0.79, 0.81)
# El color de una capa es el de la pluma con que se imprime: un horno en la capa roja no es rojo.
# Los fabricantes escriben el material en el nombre: "PQ_GLASS_3D", "IQ_200_3D" (acero).
MATERIALS: tuple[tuple[str, Color], ...] = (
    ("GLASS", (0.62, 0.74, 0.78)),
    ("BLACK", (0.12, 0.12, 0.13)),
    ("DARKGR", (0.32, 0.33, 0.35)),
    ("GRAY", (0.55, 0.56, 0.58)),
    ("GREY", (0.55, 0.56, 0.58)),
    ("WHITE", (0.93, 0.93, 0.93)),
    ("CHROM", (0.84, 0.85, 0.87)),
    ("BRONZE", (0.62, 0.46, 0.27)),
    ("BLUE", (0.13, 0.24, 0.48)),
    ("RED", (0.72, 0.12, 0.12)),
    ("GREEN", (0.15, 0.5, 0.27)),
    ("YELLOW", (0.9, 0.76, 0.2)),
)
# Los índices 1 a 7 de AutoCAD son plumas; del 8 en adelante alguien eligió ese color.
PENS = 7


class NoVolume(ValueError):
    """Se leyó bien, pero es un dibujo plano."""


class TooMuch(ValueError):
    """Tiene más detalle del que se puede mostrar."""


@dataclass
class Scene:
    step: StepFile = field(default_factory=StepFile)
    triangles: dict[Color, list[Vec]] = field(default_factory=dict)
    # Sólidos que no se pudieron leer, y uno más si el archivo está cortado.
    lost: int = 0
    solids: int = 0
    meshes: int = 0
    # No dice en qué unidad está, o la que dice no puede ser: se leyó en milímetros.
    unitless: bool = False

    def add(self, corners: Iterable[Vec], color: Color) -> None:
        self.triangles.setdefault(color, []).extend(corners)

    def size(self) -> float:
        """El lado más largo, según los puntos de las caras."""
        points = [point for corners in self.triangles.values() for point in corners]
        points += self.step.corners
        if not points:
            return 0.0
        return max(max(p[k] for p in points) - min(p[k] for p in points) for k in range(3))

    def answer(self) -> dict[str, Any]:
        return {
            "meshes": [
                {
                    "color": color,
                    "position": base64.b64encode(
                        struct.pack(f"<{len(points) * 3}f", *(n for point in points for n in point))
                    ).decode("ascii"),
                }
                for color, points in self.triangles.items()
                if points
            ],
            "step": self.step.text() if self.step.shells else None,
            "read": {
                "meshes": self.meshes,
                "solids": self.solids,
                "lostSolids": self.lost,
                "lostFaces": self.step.skipped,
                "unitless": self.unitless,
            },
        }


def read_scene(path: Path) -> Scene:
    if path.suffix.lower() == ".dxf":
        from cad_worker.equipment.dxf import DxfReader

        scene = DxfReader(path).read()
    else:
        scene = DwgReader(path).read()
    if not scene.step.shells and not scene.triangles:
        if scene.lost or scene.step.skipped:
            raise BadSolid("no se pudo leer ningún sólido")
        raise NoVolume
    return scene


@dataclass(frozen=True)
class Entity:
    handle: int
    kind: str
    layer: int | None
    color: int
    true_color: int | None


@dataclass(frozen=True)
class Insert:
    name: str
    place: Place


class Reader(ABC):
    """Lo que se hace igual con un DWG y con un DXF: ordenar los bloques, pintar y juntar."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.scene = Scene()
        self.records: dict[int, list[Record] | None] = {}
        self.blocks: dict[str, list[Entity]] = {}
        self.inserts: dict[int, list[Insert]] = {}
        self.layers: dict[int, tuple[str, int | None, int | None]] = {}
        self.off: set[int] = set()
        self.invisible: set[int] = set()

    @abstractmethod
    def load(self) -> tuple[int, str]:
        """Llena lo de arriba. Devuelve la unidad que declara y el bloque del modelo."""

    @abstractmethod
    def solid_records(self, handle: int) -> list[Record] | None: ...

    @abstractmethod
    def signature(self, handle: int) -> bytes | None:
        """El comienzo de un sólido, donde firma el programa que lo escribió."""

    @abstractmethod
    def polygons(self, one: Entity) -> Iterator[list[Vec]]: ...

    def read(self) -> Scene:
        declared, model = self.load()
        missing = self.scene.lost
        unit = MILLIMETRES.get(declared, 1.0)
        place = self.standing(model)
        self.walk(model, _grown(unit).after(place), GREY, None, (model,))
        if unit != 1.0 and _is_oversized(self.scene.size(), unit):
            self.scene = Scene(lost=missing)
            self.walk(model, place, GREY, None, (model,))
            declared = 0
        self.scene.unitless = declared == 0 or declared not in MILLIMETRES
        return self.scene

    def standing(self, model: str) -> Place:
        """Lo que hay que girar para que quede parado. Un programa de piezas exporta un solo
        bloque con el equipo sobre el eje Y; cómo quedó puesto en el plano no dice nada de él."""
        kinds = SOLIDS | MESHES | {"INSERT", "MINSERT"}
        inside = [one for one in self.blocks.get(model, []) if one.kind in kinds]
        if len(inside) != 1 or inside[0].kind != "INSERT":
            return Place()
        inserts = self.inserts.get(inside[0].handle, [])
        if not inserts:
            return Place()
        solids = [one for one in self.blocks.get(inserts[0].name, []) if one.kind in SOLIDS]
        data = self.signature(solids[0].handle) if solids else None
        scale = inserts[0].place.scale
        signed = data is not None and EXPORTER in data[:200]
        signed = signed or inserts[0].name.upper().startswith(EXPORTER_BLOCK)
        if scale is None or not signed:
            return Place()
        self.inserts[inside[0].handle] = [Insert(inserts[0].name, _grown(scale))]
        return Place((1, 0, 0), (0, 0, 1), (0, -1, 0))

    def walk(
        self, name: str, place: Place, color: Color, layer: int | None, inside: tuple[str, ...]
    ) -> None:
        for one in self.blocks.get(name, []):
            if one.kind not in SOLIDS | MESHES | {"INSERT", "MINSERT"}:
                continue
            # La capa "0" dentro de un bloque es la capa de quien lo puso.
            on = one.layer
            if on in self.off or one.handle in self.invisible:
                continue
            paint = self.paint(one, color)
            if one.kind in ("INSERT", "MINSERT"):
                for insert in self.inserts.get(one.handle, []):
                    if insert.name in inside or len(inside) > MAX_DEPTH:
                        continue
                    there = place.after(insert.place)
                    self.walk(insert.name, there, paint, on, (*inside, insert.name))
            elif one.kind in SOLIDS:
                self.solid(one.handle, place, paint)
            else:
                self.scene.meshes += 1
                self.scene.add(self.corners(one, place), paint)
                if sum(len(x) for x in self.scene.triangles.values()) > MAX_TRIANGLES * 3:
                    raise TooMuch

    def paint(self, one: Entity, block: Color) -> Color:
        if one.color == BY_BLOCK and one.true_color is None:
            return block
        index: int | None = one.color
        true = one.true_color
        if index == BY_LAYER and true is None:
            name, index, true = self.layers.get(one.layer or 0, ("", 7, None))
            if true is None and abs(index or 7) <= PENS:
                return _material(name)
        if true is not None:
            true &= 0xFFFFFF
            return (true >> 16) / 255, (true >> 8 & 255) / 255, (true & 255) / 255
        if not index or not PENS < abs(index) < 256:
            return GREY
        red, green, blue = aci2rgb(abs(index))
        return red / 255, green / 255, blue / 255

    def solid(self, handle: int, place: Place, color: Color) -> None:
        self.scene.solids += 1
        try:
            if handle not in self.records:
                self.records[handle] = None
                self.records[handle] = self.solid_records(handle)
            records = self.records[handle]
            if records is None:
                raise BadSolid("sin datos")
            add_solid(self.scene.step, records, place, color)
        except (BadSolid, IndexError, TypeError, ValueError):
            self.scene.lost += 1
        if self.scene.step.faces > MAX_SOLID_FACES:
            raise TooMuch

    def corners(self, one: Entity, place: Place) -> Iterator[Vec]:
        order = (0, 2, 1) if place.mirrored else (0, 1, 2)
        for corners in self.polygons(one):
            points = [place.point(corner) for corner in corners]
            for at in range(1, len(points) - 1):
                fan = (points[0], points[at], points[at + 1])
                if len(set(fan)) == 3:
                    yield from (fan[i] for i in order)

    @staticmethod
    def net(flags: int, m: int, n: int, points: Sequence[Vec]) -> Iterator[list[Vec]]:
        """Una malla de `m` por `n`, que puede cerrarse sobre sí misma."""
        if m < 1 or n < 1 or len(points) < m * n:
            return
        for i in range(m if flags & 1 else m - 1):
            for j in range(n if flags & 32 else n - 1):
                a, b = i * n, (i + 1) % m * n
                k = (j + 1) % n
                yield [points[a + j], points[b + j], points[b + k], points[a + k]]


class DwgReader(Reader):
    def __init__(self, path: Path) -> None:
        super().__init__(path)
        self.file = str(path)
        self.solid_data: dict[int, bytes] | None = None

    def load(self) -> tuple[int, str]:
        file = self.file
        try:
            declared = int(ezdwg.read(file).insunits or 0)
        except (ValueError, KeyError):
            declared = 0
        _, _, entities, _, layers, names, heads = raw.decode_document_graph(file)
        head = dict(heads).get("model_space_block_header")
        block_of = dict(names)
        model = block_of.get(head, "*Model_Space")
        # Lo del modelo y lo de la hoja no dicen de qué bloque son: `ezdwg` les pone el de al lado.
        mode = {handle: kind for handle, kind, _ in raw.decode_entity_placements(file)}
        for handle, kind, owner, color, true_color, layer, *_ in entities:
            where = mode.get(handle)
            if where == 1:  # la hoja de impresión
                continue
            name = model if where == 2 else block_of.get(owner)
            if name is not None:
                one = Entity(handle, kind, layer, color, true_color)
                self.blocks.setdefault(name, []).append(one)
        self.layers = {handle: (name, color, true) for handle, name, color, true in layers}
        self.off = _hidden_layers(file)
        self.invisible = {x[0] for x in raw.decode_entity_lineweights(file) if x[2]}
        self.inserts = _inserts(file)
        self.faces = {
            h: (points, hidden) for h, *points, hidden in raw.decode_3dface_entities(file)
        }
        self.pfaces = {h: (v, f) for h, _, _, v, f in raw.decode_polyline_pface_with_faces(file)}
        self.grids = {h: tuple(x) for h, *x in raw.decode_polyline_mesh_with_vertices(file)}
        return declared, model

    def solid_records(self, handle: int) -> list[Record] | None:
        data = self.data(handle)
        return None if data is None else read_sab(data)

    def signature(self, handle: int) -> bytes | None:
        return self.data(handle)

    def data(self, handle: int) -> bytes | None:
        if self.solid_data is None:
            found = raw.decode_acis_data(self.file)
            read = {h: data for h, _, kind, data in found if kind == "sab"}
            missing = any(
                one.kind in SOLIDS and one.handle not in read
                for inside in self.blocks.values()
                for one in inside
            )
            self.solid_data = (stored_solids(self.file) | read) if missing else read
        return self.solid_data.get(handle)

    def polygons(self, one: Entity) -> Iterator[list[Vec]]:
        if one.kind == "3DFACE":
            if one.handle in self.faces:
                yield self.faces[one.handle][0]
        elif one.kind == "POLYLINE_PFACE":
            vertices, faces = self.pfaces.get(one.handle, ([], []))
            for face in faces:
                # Negativo: ese borde no se dibuja. Aquí llegan como enteros sin signo.
                corners = [abs(i - 65536 if i > 32767 else i) for i in face]
                if all(i <= len(vertices) for i in corners):
                    yield [vertices[i - 1] for i in corners if i > 0]
        elif one.handle in self.grids:
            flags, m, n, _, points = self.grids[one.handle]
            yield from self.net(flags, m, n, points)


def _grown(by: float) -> Place:
    return Place((by, 0, 0), (0, by, 0), (0, 0, by))


def _is_oversized(size: float, unit: float) -> bool:
    return size > BIGGEST_MM and SMALLEST_MM <= size / unit <= BIGGEST_MM


def _material(layer: str) -> Color:
    name = layer.upper()
    known = next((color for word, color in MATERIALS if word in name), None)
    if known is not None:
        return known
    return STEEL if "_200_" in name or "_204_" in name else GREY


def _hidden_layers(file: str) -> set[int]:
    """Las capas apagadas o congeladas: quien dibujó el equipo no las quiso mostrar."""
    dark = {h for h, frozen, off, *_ in raw.decode_layer_flags(file) if frozen or off}
    return dark | {h for h, _, color, _ in raw.decode_document_graph(file)[4] if (color or 0) < 0}


def _inserts(file: str) -> dict[int, list[Insert]]:
    base = {x["name"]: x["base_point"] for x in raw.decode_write_blocks(file)}
    looks = {x[0]: x[1] for x in raw.decode_insert_write_properties(file)}
    origin = (0.0, 0.0, 0.0)
    up = (0.0, 0.0, 1.0)
    found: dict[int, list[Insert]] = {}
    for h, x, y, z, sx, sy, sz, angle, name in raw.decode_insert_entities(file):
        if name is not None:
            place = insertion(
                (x, y, z), (sx, sy, sz), angle, looks.get(h, up), base.get(name, origin)
            )
            found[h] = [Insert(name, place)]
    for h, x, y, z, sx, sy, sz, angle, grid in raw.decode_minsert_entities(file):
        columns, rows, wide, tall, name = grid
        if name is None or columns * rows > 1000:
            continue
        first = insertion((x, y, z), (1, 1, 1), angle, looks.get(h, up), origin)
        inner = insertion(origin, (sx, sy, sz), 0.0, up, base.get(name, origin))
        found[h] = [
            Insert(name, first.after(Place(at=(i * wide, j * tall, 0.0))).after(inner))
            for i in range(columns)
            for j in range(rows)
        ]
    return found
