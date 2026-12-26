"""Lectura de un DXF con ezdxf (MIT): líneas, arcos, textos, cotas y bloques del espacio modelo.

Lo que está en una capa apagada o congelada no se lee: el arquitecto tampoco lo ve. Un bloque chico
es una pieza (una cocina, una puerta); uno que trae el dibujo entero adentro se abre."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from cad_worker.ezdxf_api import ezdxf
from cad_worker.plan_import.arcs import fit
from cad_worker.plan_import.model import (
    Arc,
    Block,
    Circle,
    DimEntity,
    Drawing,
    Label,
    Line,
    Point,
    Refused,
    Shape,
    bounds,
)

MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_ENTITIES = 200_000
MAX_DEPTH = 6
UNIT_MM = {1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0, 14: 100.0}
CURVES = frozenset({"ARC", "CIRCLE", "ELLIPSE", "SPLINE"})
COMPOUND = frozenset({"LWPOLYLINE", "POLYLINE", "MLINE", "LEADER", "MULTILEADER"})


def read_dxf(path: Path) -> Drawing:
    return read_document(open_dxf(path))


def open_dxf(path: Path) -> Any:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese archivo pesa más de 50 MB. Exporte solo la planta.")
    from ezdxf import recover

    try:
        doc, _ = recover.readfile(path)
    except (ezdxf.DXFError, OSError, ValueError, KeyError, AttributeError) as exc:
        raise Refused(
            "No pude abrir ese DXF: está dañado o incompleto. "
            "Expórtelo de nuevo, o guárdelo como PDF."
        ) from exc
    return doc


def read_document(doc: Any) -> Drawing:
    reader = _Reader(doc)
    reader.read()
    return reader.drawing


class _Reader:
    def __init__(self, doc: Any) -> None:
        self.doc = doc
        self.drawing = Drawing(0, 0, unit_mm=UNIT_MM.get(int(doc.header.get("$INSUNITS", 0) or 0)))
        self.hidden = {
            layer.dxf.name.lower() for layer in doc.layers if layer.is_off() or layer.is_frozen()
        } | {"defpoints"}
        self.count = 0
        self.unread: set[str] = set()
        self.size = 1.0

    def read(self) -> None:
        entities = [e for e in self.doc.modelspace() if self._visible(e, "0")]
        self.size = self._extent(entities)
        for entity in entities:
            self._entity(entity, "0", -1, 0)
        self._to_screen()
        if self.unread:
            names = ", ".join(sorted(self.unread))
            self.drawing.notes.append(f"Hay partes del archivo que no supe leer: {names}.")

    # ---------- Recorrido ----------

    def _visible(self, entity: Any, parent: str) -> bool:
        layer = self._layer(entity, parent)
        return layer.lower() not in self.hidden and not entity.dxf.get("invisible", 0)

    @staticmethod
    def _layer(entity: Any, parent: str) -> str:
        """En la capa 0 de un bloque, una línea toma la capa del bloque."""
        layer = str(entity.dxf.get("layer", "0"))
        return parent if layer == "0" else layer

    def _extent(self, entities: list[Any]) -> float:
        # Un plano puede venir entero adentro de un bloque.
        inside = [p for e in entities[:2000] if e.dxftype() == "INSERT" for p in self._parts(e)]
        points = [
            (float(p.x), float(p.y))
            for e in (*entities, *inside)
            if e.dxftype() == "LINE"
            for p in (e.dxf.start, e.dxf.end)
        ]
        points += [
            (float(e.dxf.insert.x), float(e.dxf.insert.y))
            for e in entities
            if e.dxftype() == "INSERT"
        ]
        points += [
            (float(p[0]), float(p[1]))
            for e in entities
            if e.dxftype() == "LWPOLYLINE" and not e.dxf.hasattr("extrusion")
            for p in e.get_points("xy")
        ]
        if not points:
            return 1.0
        x0, y0, x1, y1 = bounds(points)
        return max(x1 - x0, y1 - y0, 1e-9)

    def _entity(self, entity: Any, parent: str, block: int, depth: int) -> None:
        self.count += 1
        if self.count > MAX_ENTITIES:
            raise Refused("El dibujo es demasiado grande. Exporte solo la planta.")
        kind = entity.dxftype()
        layer = self._layer(entity, parent)
        out = self.drawing
        dashed = self._dashed(entity, layer)
        if kind == "LINE":
            self._line(entity.dxf.start, entity.dxf.end, layer, block, dashed)
        elif kind in CURVES:
            self._curve(entity, layer, block)
        elif kind in COMPOUND:
            self._closed(entity, kind, layer, block)
            for part in self._parts(entity):
                self._entity(part, layer, block, depth)
        elif kind in ("SOLID", "TRACE"):
            points = [(float(p.x), float(p.y)) for p in entity.wcs_vertices()]
            out.shapes.append(Shape(tuple(points), layer, block, filled=True))
        elif kind == "HATCH":
            self._hatch(entity, layer, block)
        elif kind in ("TEXT", "ATTRIB", "MTEXT"):
            self._text(entity, kind, layer, block)
        elif kind == "DIMENSION":
            self._dimension(entity, block)
        elif kind == "INSERT":
            self._insert(entity, layer, block, depth)
        elif kind in ("ACAD_PROXY_ENTITY", "3DSOLID", "REGION", "BODY", "IMAGE", "PDFUNDERLAY"):
            self.unread.add(kind)

    @staticmethod
    def _parts(entity: Any) -> list[Any]:
        try:
            return list(entity.virtual_entities())
        except (ezdxf.DXFError, ValueError, TypeError, AttributeError, ZeroDivisionError):
            return []

    def _dashed(self, entity: Any, layer: str) -> bool:
        name = str(entity.dxf.get("linetype", "BYLAYER")).upper()
        if name == "BYLAYER" and layer in self.doc.layers:
            name = str(self.doc.layers.get(layer).dxf.get("linetype", "CONTINUOUS")).upper()
        return name not in ("BYLAYER", "BYBLOCK", "CONTINUOUS", "")

    # ---------- Figuras ----------

    def _line(self, a: Any, b: Any, layer: str, block: int, dashed: bool) -> None:
        p, q = (float(a.x), float(a.y)), (float(b.x), float(b.y))
        if math.dist(p, q) <= 0:
            return
        self.drawing.lines.append(Line(p, q, layer, block, dashed))
        self.drawing.trace.append((p, q))

    def _curve(self, entity: Any, layer: str, block: int) -> None:
        try:
            if entity.dxftype() in ("ARC", "CIRCLE"):
                radius = float(entity.dxf.radius)
                points = [
                    (float(p.x), float(p.y)) for p in entity.flattening(max(radius / 100, 1e-9))
                ]
            else:
                size = self.size / 2000
                points = [(float(p.x), float(p.y)) for p in entity.flattening(size)]
        except (ezdxf.DXFError, ValueError, ZeroDivisionError):
            return
        if len(points) < 2:
            return
        self.drawing.trace.append(tuple(points))
        found = fit(points, layer, block)
        if isinstance(found, Arc):
            self.drawing.arcs.append(found)
        elif isinstance(found, Circle):
            self.drawing.circles.append(found)

    def _closed(self, entity: Any, kind: str, layer: str, block: int) -> None:
        if kind not in ("LWPOLYLINE", "POLYLINE"):
            return
        try:
            if kind == "LWPOLYLINE":
                if entity.has_arc:
                    return
                points = [(float(p.x), float(p.y)) for p in entity.vertices_in_wcs()]
                closed = bool(entity.closed)
            else:
                points = [(float(p.x), float(p.y)) for p in entity.points_in_wcs()]
                closed = bool(entity.is_closed)
        except (ezdxf.DXFError, ValueError, AttributeError):
            return
        if len(points) >= 4 and math.dist(points[0], points[-1]) <= 1e-6 * self.size:
            points, closed = points[:-1], True
        if closed and len(points) >= 3:
            self.drawing.shapes.append(Shape(tuple(points), layer, block))

    def _hatch(self, entity: Any, layer: str, block: int) -> None:
        """Solo el relleno sólido dice algo; un achurado es adorno, salvo el de un pilar."""
        solid = bool(entity.dxf.get("solid_fill", 0))
        from ezdxf import path as ezpath

        try:
            for border in ezpath.from_hatch(entity):
                points = [(float(p.x), float(p.y)) for p in border.flattening(self.size / 2000)]
                if len(points) >= 4 and (solid or self._is_small_box(points[:-1])):
                    self.drawing.shapes.append(Shape(tuple(points[:-1]), layer, block, True))
        except (ezdxf.DXFError, ValueError, TypeError):
            return

    def _is_small_box(self, points: list[Point]) -> bool:
        if len(points) != 4:
            return False
        w, d = math.dist(points[0], points[1]), math.dist(points[1], points[2])
        return max(w, d) <= min(0.06 * self.size, 1.6 * min(w, d))

    def _text(self, entity: Any, kind: str, layer: str, block: int) -> None:
        if kind == "MTEXT":
            text = " ".join(entity.plain_text().split())
            size = float(entity.dxf.char_height)
            angle = float(entity.get_rotation())
            rows = entity.plain_text().strip().count("\n") + 1
            longest = max((len(r) for r in entity.plain_text().split("\n")), default=1)
            width = 0.85 * size * longest
            tall = size * (1 + 1.6 * (rows - 1))
            place = int(entity.dxf.get("attachment_point", 1)) - 1
            across, down = (0.5, 0.0, -0.5)[place % 3], (-0.5, 0.0, 0.5)[place // 3]
            origin = entity.dxf.insert
        else:
            if entity.dxf.get("invisible", 0) or (kind == "ATTRIB" and entity.is_invisible):
                return
            text = " ".join(entity.plain_text().split())
            size, angle = float(entity.dxf.height), float(entity.dxf.rotation)
            width, tall = 0.85 * size * len(text), size
            align, p1, p2 = entity.get_placement()
            name = align.name
            origin = p1
            across = 0.0 if "CENTER" in name else -0.5 if "RIGHT" in name else 0.5
            down = 0.0 if "MIDDLE" in name else -0.5 if "TOP" in name else 0.5
            if name in ("MIDDLE",):
                across = 0.0
            if name in ("ALIGNED", "FIT") and p2 is not None:
                origin, across = p1.lerp(p2), 0.0
        if not text or size <= 0:
            return
        t = math.radians(angle)
        dx, dy = across * width, down * tall
        at = (
            float(origin.x) + dx * math.cos(t) - dy * math.sin(t),
            float(origin.y) + dx * math.sin(t) + dy * math.cos(t),
        )
        self.drawing.labels.append(Label(text, at, size, angle, width, layer, block))

    def _dimension(self, entity: Any, block: int) -> None:
        parts = self._parts(entity)
        shown = ""
        for part in parts:
            if part.dxftype() in ("TEXT", "MTEXT"):
                shown = shown or " ".join(part.plain_text().split())
            elif part.dxftype() == "LINE":
                a, b = part.dxf.start, part.dxf.end
                self.drawing.trace.append(((float(a.x), float(a.y)), (float(b.x), float(b.y))))
        if entity.dimtype not in (0, 1) or block >= 0:
            return
        written = str(entity.dxf.get("text", "") or "").strip()
        if written and "<>" not in written:
            shown = written
        a, b = entity.dxf.get("defpoint2"), entity.dxf.get("defpoint3")
        if a is None or b is None:
            return
        try:
            measured = float(entity.get_measurement())
        except (ezdxf.DXFError, ValueError, TypeError, ZeroDivisionError):
            return
        if not shown:
            shown = self._written(entity, measured)
        # La cota mide en su dirección, aunque los dos puntos no estén a la misma altura.
        angle = float(entity.dxf.get("angle", 0.0))
        if entity.dimtype == 1:
            angle = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
        t = math.radians(angle)
        along = (float(b.x) - float(a.x)) * math.cos(t) + (float(b.y) - float(a.y)) * math.sin(t)
        line = entity.dxf.get("defpoint")
        n = (-math.sin(t), math.cos(t))
        lift = (float(line.x) - float(a.x)) * n[0] + (float(line.y) - float(a.y)) * n[1]
        start = (float(a.x) + n[0] * lift, float(a.y) + n[1] * lift)
        end = (start[0] + along * math.cos(t), start[1] + along * math.sin(t))
        if abs(along) > 0:
            self.drawing.dims.append(DimEntity(shown, start, end))

    @staticmethod
    def _written(entity: Any, measured: float) -> str:
        """Lo que mostraría el CAD, si el archivo no trae el dibujo de la cota."""
        style = entity.override()
        value = measured * float(style.get("dimlfac", 1.0) or 1.0)
        return f"{value:.{int(style.get('dimdec', 2))}f}".replace(".", ",")

    # ---------- Bloques ----------

    def _insert(self, entity: Any, layer: str, block: int, depth: int) -> None:
        if depth >= MAX_DEPTH:
            return
        copies = list(entity.multi_insert()) if entity.mcount > 1 else [entity]
        for copy in copies:
            parts = [p for p in self._parts(copy) if self._visible(p, layer)]
            parts += [a for a in copy.attribs if self._visible(a, layer)]
            if block >= 0:
                for part in parts:
                    self._entity(part, layer, block, depth + 1)
                continue
            if self._is_drawing(copy, parts):
                for part in parts:
                    self._entity(part, layer, -1, depth + 1)
                continue
            index = len(self.drawing.blocks)
            # Se reserva el lugar: las partes ya apuntan a este bloque.
            zero = (0.0, 0.0)
            name = str(copy.dxf.name)
            self.drawing.blocks.append(Block(name, (zero, zero, zero, zero), 0.0, layer))
            starts = (
                len(self.drawing.lines),
                len(self.drawing.arcs),
                len(self.drawing.circles),
                len(self.drawing.shapes),
                len(self.drawing.labels),
            )
            for part in parts:
                self._entity(part, layer, index, depth + 1)
            self._finish_block(index, name, float(copy.dxf.rotation), layer, starts)

    def _is_drawing(self, insert: Any, parts: list[Any]) -> bool:
        """¿El bloque es el plano entero (o buena parte) y no una pieza?"""
        nested = [p for p in parts if p.dxftype() == "INSERT"]
        points = [(float(p.dxf.insert.x), float(p.dxf.insert.y)) for p in nested]
        points += [
            (float(p.x), float(p.y))
            for e in parts
            if e.dxftype() == "LINE"
            for p in (e.dxf.start, e.dxf.end)
        ]
        points += [
            (float(p[0]), float(p[1]))
            for e in parts
            if e.dxftype() == "LWPOLYLINE" and not e.dxf.hasattr("extrusion")
            for p in e.get_points("xy")
        ]
        if len(points) < 8:
            return False
        x0, y0, x1, y1 = bounds(points)
        # Con varias piezas distintas adentro, es una planta aunque ocupe menos.
        many = len({p.dxf.name for p in nested}) >= 3
        return max(x1 - x0, y1 - y0) > (0.2 if many else 0.45) * self.size

    def _finish_block(
        self, index: int, name: str, rotation: float, layer: str, starts: tuple[int, ...]
    ) -> None:
        out = self.drawing
        points: list[Point] = []
        for line in out.lines[starts[0] :]:
            points += [line.a, line.b]
        for arc in out.arcs[starts[1] :]:
            points += [arc.start, arc.mid, arc.end]
        t = math.radians(rotation)
        ux, uy = math.cos(t), math.sin(t)
        for circle in out.circles[starts[2] :]:
            (x, y), r = circle.center, circle.radius
            points += [(x + r * a * ux - r * b * uy, y + r * a * uy + r * b * ux)
                       for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))]  # fmt: skip
        for shape in out.shapes[starts[3] :]:
            points += shape.points
        texts = tuple(t.text for t in out.labels[starts[4] :])
        if not points:
            points = [(0.0, 0.0)]
        local = [(p[0] * ux + p[1] * uy, -p[0] * uy + p[1] * ux) for p in points]
        x0, y0, x1, y1 = bounds(local)

        def back(x: float, y: float) -> Point:
            return x * ux - y * uy, x * uy + y * ux

        corners = (back(x0, y0), back(x1, y0), back(x1, y1), back(x0, y1))
        out.blocks[index] = Block(name, corners, rotation, layer, texts)

    # ---------- A pantalla ----------

    def _to_screen(self) -> None:
        """Y hacia abajo y el origen en la esquina del dibujo (un plano puede venir a 6000 km)."""
        out = self.drawing
        points = [p for path in out.trace for p in path]
        if not points:
            return
        x0, y0, x1, y1 = bounds(points)
        pad = 0.02 * max(x1 - x0, y1 - y0)
        left, top = x0 - pad, y1 + pad

        def at(p: Point) -> Point:
            return p[0] - left, top - p[1]

        out.width, out.height = x1 - x0 + 2 * pad, y1 - y0 + 2 * pad
        out.trace = [tuple(at(p) for p in path) for path in out.trace]
        out.lines = [Line(at(v.a), at(v.b), v.layer, v.block, v.dashed) for v in out.lines]
        out.arcs = [
            Arc(at(v.center), v.radius, at(v.start), at(v.mid), at(v.end), v.layer, v.block)
            for v in out.arcs
        ]
        out.circles = [Circle(at(v.center), v.radius, v.layer, v.block) for v in out.circles]
        out.shapes = [
            Shape(tuple(at(p) for p in v.points), v.layer, v.block, v.filled) for v in out.shapes
        ]
        out.labels = [
            Label(v.text, at(v.at), v.size, -v.angle, v.width, v.layer, v.block) for v in out.labels
        ]
        out.dims = [DimEntity(v.text, at(v.a), at(v.b)) for v in out.dims]
        out.blocks = [
            Block(
                v.name,
                (at(v.corners[3]), at(v.corners[2]), at(v.corners[1]), at(v.corners[0])),
                -v.angle,
                v.layer,
                v.texts,
            )
            for v in out.blocks
        ]
