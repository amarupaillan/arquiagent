"""Convierte el plano verdadero en entidades de dibujo, como las dejaría un arquitecto.

Las coordenadas siguen en mm del plano con Y hacia abajo. `to_dxf.py` y `to_pdf.py` dibujan lo
mismo a partir de aquí; lo que cambia entre una oficina y otra está en `Style`.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Literal

from shapely.geometry import Polygon
from shapely.ops import unary_union

from tests.cad_samples.spec import (
    Box,
    Column,
    Decoy,
    Dimension,
    Equipment,
    Opening,
    Pt,
    Truth,
    Wall,
)

LineType = Literal["solid", "hidden", "center"]
Unit = Literal["mm", "cm", "m"]


# --- Entidades -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Line:
    a: Pt
    b: Pt
    role: str
    ltype: LineType = "solid"


@dataclass(frozen=True)
class Poly:
    points: tuple[Pt, ...]
    closed: bool
    role: str
    ltype: LineType = "solid"


@dataclass(frozen=True)
class Arc:
    """Ángulos en grados, crecientes en sentido horario (Y hacia abajo), de `start` a `end`."""

    center: Pt
    radius: float
    start: float
    end: float
    role: str


@dataclass(frozen=True)
class Circle:
    center: Pt
    radius: float
    role: str
    ltype: LineType = "solid"


@dataclass(frozen=True)
class Fill:
    """Relleno sólido. `rings[0]` es el borde y los demás, huecos."""

    rings: tuple[tuple[Pt, ...], ...]
    role: str


@dataclass(frozen=True)
class Hatch:
    """Achurado de líneas paralelas; `angles` en grados con Y hacia arriba, como en el CAD."""

    rings: tuple[tuple[Pt, ...], ...]
    pattern: str
    angles: tuple[float, ...]
    spacing: float  # mm reales
    role: str


@dataclass(frozen=True)
class Text:
    """`at` es el centro del texto; `angle` 90 se lee de abajo hacia arriba. `height` en mm."""

    content: str
    at: Pt
    height: float
    role: str
    angle: float = 0.0


@dataclass(frozen=True)
class Insert:
    block: str
    at: Pt
    role: str
    rotation: float = 0.0  # horario
    sx: float = 1.0
    sy: float = 1.0


@dataclass(frozen=True)
class Dim:
    a: Pt
    b: Pt
    line_at: Pt  # un punto de la línea de cota
    axis: Literal["x", "y", "aligned"]
    text: str
    override: str = ""  # texto escrito a mano; "" si lo calcula el CAD
    role: str = "dim"


Entity = Line | Poly | Arc | Circle | Fill | Hatch | Text | Insert | Dim


@dataclass(frozen=True)
class Style:
    outline: Literal["lines", "polylines"] = "lines"
    fill: Literal["none", "ansi31", "solid"] = "none"
    # False: los tabiques van aparte y topan contra la cara del muro, que sigue de largo.
    joined: bool = True
    dim_unit: Unit = "m"
    dim_split: bool = False  # estilo Standard: el texto corta la línea
    dim_arrow: bool = False  # flechas en vez de ticks oblicuos
    text_height: float = 2.0  # mm en el papel
    corner_blocks: bool = False  # bloques insertados por la esquina de atrás
    unit_doors: bool = False  # un solo bloque de puerta de 1000, escalado


@dataclass
class Drawing:
    denominator: float
    paper: tuple[float, float]  # mm
    origin: tuple[float, float]  # dónde cae el 0,0 del plano, en mm de papel
    style: Style
    entities: list[Entity] = field(default_factory=list)
    blocks: dict[str, tuple[Entity, ...]] = field(default_factory=dict)

    def paper_pt(self, x: float, y: float) -> Pt:
        """De mm de papel (desde arriba a la izquierda) a mm del plano."""
        return (x - self.origin[0]) * self.denominator, (y - self.origin[1]) * self.denominator

    @property
    def sheet(self) -> Box:
        x0, y0 = self.paper_pt(0, 0)
        x1, y1 = self.paper_pt(*self.paper)
        return x0, y0, x1, y1


def rect(x0: float, y0: float, x1: float, y1: float, role: str, ltype: LineType = "solid") -> Poly:
    return Poly(((x0, y0), (x1, y0), (x1, y1), (x0, y1)), True, role, ltype)


def format_dim(mm: float, unit: Unit) -> str:
    if unit == "m":
        return f"{mm / 1000:.2f}".replace(".", ",")
    return f"{mm / 10:.0f}" if unit == "cm" else f"{mm:.0f}"


# --- Muros -----------------------------------------------------------------------------------


def _meet(p: Pt, u: Pt, q: Pt, v: Pt) -> Pt | None:
    cross = u[0] * v[1] - u[1] * v[0]
    if abs(cross) < 1e-6:
        return None
    t = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / cross
    return p[0] + u[0] * t, p[1] + u[1] * t


def wall_quad(wall: Wall, walls: Sequence[Wall]) -> list[Pt]:
    """Las cuatro esquinas del muro, a inglete donde se junta con otro por la punta."""

    def corners(end: Pt, along: float) -> list[Pt]:
        half = wall.thickness / 2
        plain = [wall.at(along, half), wall.at(along, -half)]
        others = [o for o in walls if o is not wall and end in (o.a, o.b)]
        if len(others) != 1:
            return plain
        other = others[0]
        out: list[Pt] = []
        for side, fallback in zip((1, -1), plain, strict=True):
            # Mirando desde el encuentro, la cara izquierda de uno topa con la derecha del otro.
            same_way = (end == wall.a) != (end == other.a)
            other_side = side if same_way else -side
            hit = _meet(
                wall.at(0, side * half),
                wall.u,
                other.at(0, other_side * other.thickness / 2),
                other.u,
            )
            out.append(hit or fallback)
        return out

    a0, a1 = corners(wall.a, 0)
    b0, b1 = corners(wall.b, wall.length)
    return [a0, b0, b1, a1]


def gap_quad(wall: Wall, opening: Opening) -> list[Pt]:
    reach = wall.thickness / 2 + 1
    s, e = opening.offset, opening.offset + opening.width
    return [wall.at(s, reach), wall.at(e, reach), wall.at(e, -reach), wall.at(s, -reach)]


Rings = tuple[tuple[Pt, ...], ...]


def union(shapes: Sequence[Any]) -> Any:
    kept = [s for s in shapes if not s.is_empty]
    return unary_union(kept) if kept else Polygon()


def rings_of(shape: Any) -> list[Rings]:
    """Polígonos de una forma de shapely, sin el punto final repetido ni vértices alineados."""
    out: list[Rings] = []
    for part in getattr(shape, "geoms", [shape]):
        if part.is_empty or part.geom_type != "Polygon" or part.area < 1:
            continue
        clean = part.simplify(0.01)
        rings: list[tuple[Pt, ...]] = []
        for ring in (clean.exterior, *clean.interiors):
            # simplify no toca el punto de partida, que puede haber quedado en medio de un lado.
            pts = [(round(x, 4), round(y, 4)) for x, y in ring.coords[:-1]]
            a, b, c = pts[-1], pts[0], pts[1]
            if abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < 1:
                pts = pts[1:]
            rings.append(tuple(pts))
        out.append(tuple(rings))
    return out


# --- Dibujante -------------------------------------------------------------------------------


class Drafter:
    """Dibuja una lámina. Lo que se dibuja del plano queda anotado en la verdad."""

    def __init__(self, truth: Truth, drawing: Drawing) -> None:
        self.truth = truth
        self.dwg = drawing
        self.style = drawing.style

    @property
    def text_mm(self) -> float:
        return self.style.text_height * self.dwg.denominator

    def add(self, *entities: Entity) -> None:
        self.dwg.entities.extend(entities)

    def block(self, name: str, shapes: Sequence[Entity]) -> None:
        self.dwg.blocks.setdefault(name, tuple(shapes))

    # Muros, pilares y vanos

    def _outline(self, rings: Rings, role: str) -> None:
        for ring in rings:
            if self.style.outline == "polylines":
                self.add(Poly(ring, True, role))
            else:
                self.add(
                    *(Line(p, q, role) for p, q in zip(ring, ring[1:] + ring[:1], strict=True))
                )

    def _fill(self, rings: Rings, role: str = "wall_hatch") -> None:
        if self.style.fill == "ansi31":
            self.add(Hatch(rings, "ANSI31", (45.0,), 1.6 * self.dwg.denominator, role))
        elif self.style.fill == "solid":
            self.add(Fill(rings, role))

    def walls(self) -> None:
        truth = self.truth
        gaps = [
            Polygon(gap_quad(truth.wall(o.wall), o))
            for o in truth.openings
            if o.window != "in_wall"
        ]
        cut = union(gaps)
        quads = {w.id: Polygon(wall_quad(w, truth.walls)) for w in truth.walls}
        thick = union([quads[w.id] for w in truth.walls if w.thickness > 100])
        thin = union([quads[w.id] for w in truth.walls if w.thickness <= 100])
        if self.style.joined:
            groups = [(union([thick, thin]), "wall")]
        else:
            groups = [(thick, "wall"), (thin.difference(thick), "partition")]
        for shape, role in groups:
            for rings in rings_of(shape.difference(cut)):
                self._fill(rings)
                self._outline(rings, role)
        for o in truth.openings:
            self._opening(truth.wall(o.wall), o)

    def columns(self) -> None:
        for c in self.truth.columns:
            box = _column_box(c)
            self._fill((box.points,), "column")
            self.add(box)
            if self.style.fill == "none":
                p = box.points
                self.add(Line(p[0], p[2], "column"), Line(p[1], p[3], "column"))

    def _opening(self, wall: Wall, o: Opening) -> None:
        half = wall.thickness / 2
        turn = math.degrees(math.atan2(wall.u[1], wall.u[0]))
        if o.type == "pass":
            # Dintel proyectado: dos líneas segmentadas que cruzan el paso.
            for side in (half, -half):
                self.add(
                    Line(
                        wall.at(o.offset, side),
                        wall.at(o.offset + o.width, side),
                        "door",
                        "hidden",
                    )
                )
            return
        if o.type == "window":
            w = o.width
            if o.window == "in_wall":
                for side in (half / 3, -half / 3):
                    self.add(
                        Line(wall.at(o.offset, side), wall.at(o.offset + w, side), "window"),
                    )
                for along in (o.offset, o.offset + w):
                    self.add(Line(wall.at(along, half), wall.at(along, -half), "window"))
                return
            name = f"VENTANA_{w / 10:.0f}_{wall.thickness / 10:.0f}"
            depths = (half, 0.0, -half) if o.window == "block3" else (half, 20.0, -20.0, -half)
            shapes: list[Entity] = [Line((0, y), (w, y), "window") for y in depths]
            shapes += [Line((x, -half), (x, half), "window") for x in (0.0, w)]
            self.block(name, shapes)
            self.add(Insert(name, o.start, "window", turn))
            return

        side = 1.0 if o.swing == "left" else -1.0
        at_end = o.hinge == "end"
        along = o.offset + (o.width if at_end else 0)
        name, shapes, scale = door_block(o, self.style.unit_doors)
        self.block(name, shapes)
        # La hoja gira en la cara hacia donde abre; la de vaivén, en el eje del muro.
        across = 0.0 if o.leaf == "swing" else side * half
        self.add(
            Insert(
                name,
                wall.at(along, across),
                "door",
                turn,
                -scale if at_end else scale,
                side * scale,
            )
        )

    # Equipos

    def equipment(self, only: Sequence[Equipment] | None = None) -> None:
        from tests.cad_samples.symbols import draw_symbol, nested_blocks

        for e in only if only is not None else self.truth.equipment:
            for name, shapes in nested_blocks(e.symbol).items():
                self.block(name, shapes)
            local = draw_symbol(e.symbol, e.width, e.depth)
            if e.block:
                dx, dy = (e.width / 2, e.depth / 2) if self.style.corner_blocks else (0.0, 0.0)
                self.block(e.block, [moved(s, (dx, dy)) for s in local])
                at = _turned((-dx, -dy), e.rotation, (e.x, e.y))
                self.add(Insert(e.block, at, "equipment", e.rotation))
            else:
                self.add(*(moved(s, (e.x, e.y), e.rotation) for s in local))
            if e.shown_as == "inside":
                self._label_inside(e)
            elif e.shown_as == "tag":
                self._tag(e)

    def _label_inside(self, e: Equipment) -> None:
        xs = [p[0] for p in e.corners()]
        ys = [p[1] for p in e.corners()]
        w, d = max(xs) - min(xs), max(ys) - min(ys)
        upright = d > w * 1.2
        room = (d if upright else w) * 0.92
        lines = e.label.split("\n")
        height = min(self.text_mm * 0.8, room / (0.95 * max(len(s) for s in lines)))
        for i, line in enumerate(lines):
            shift = (i - (len(lines) - 1) / 2) * height * 1.6
            at = (e.x + shift, e.y) if upright else (e.x, e.y + shift)
            self.add(Text(line, at, height, "equipment_text", 90.0 if upright else 0.0))

    def _tag(self, e: Equipment) -> None:
        r = self.text_mm * (0.95 if len(e.tag) < 3 else 1.6)
        self.add(
            Circle((e.x, e.y), r, "equipment_text"),
            Text(e.tag, (e.x, e.y), self.text_mm * 0.8, "equipment_text"),
        )

    def leader(self, e: Equipment, to: Pt) -> None:
        """Texto afuera con línea guía desde el equipo."""
        h = self.text_mm
        way = 1.0 if to[0] >= e.x else -1.0
        elbow = (to[0], to[1])
        tail = (to[0] + way * 1.5 * h, to[1])
        width = max(len(s) for s in e.label.split("\n")) * h * 0.72
        self.add(Poly(((e.x, e.y), elbow, tail), False, "leader"))
        self.add(*_arrow((e.x, e.y), elbow, h, "leader"))
        for i, line in enumerate(e.label.split("\n")):
            at = (tail[0] + way * (0.4 * h + width / 2), to[1] + i * 1.6 * h)
            self.add(Text(line, at, h, "equipment_text"))

    def rooms(self) -> None:
        for r in self.truth.rooms:
            self.add(Text(r.name, (r.x, r.y), self.text_mm * 1.5, "room"))

    # Cotas

    def dim(
        self,
        a: Pt,
        b: Pt,
        line_at: Pt,
        axis: Literal["x", "y", "aligned"],
        written: str = "",
        written_mm: float | None = None,
        record: bool = True,
    ) -> None:
        """`written`: texto a mano en vez del medido, con su valor en `written_mm`."""
        real = {
            "x": abs(b[0] - a[0]),
            "y": abs(b[1] - a[1]),
            "aligned": math.dist(a, b),
        }[axis]
        text = written or format_dim(real, self.style.dim_unit)
        self.add(Dim(a, b, line_at, axis, text, written))
        if record:
            mm = real if written_mm is None else written_mm
            self.truth.dimensions.append(Dimension(text, mm, real, a, b, abs(mm - real) < 5))

    def chain(
        self, axis: Literal["x", "y"], stops: Sequence[float], face: float, at: float
    ) -> None:
        """Cadena de cotas: `stops` sobre el eje, medidas en la cara `face`, dibujadas en `at`."""
        for p, q in zip(stops, stops[1:], strict=False):
            if axis == "x":
                self.dim((p, face), (q, face), (p, at), "x")
            else:
                self.dim((face, p), (face, q), (at, p), "y")

    # Lámina

    def frame(self, project: str, content: str, scale_text: str, sheet: str) -> None:
        d = self.dwg
        w, h = d.paper
        pt = d.paper_pt
        k = d.denominator

        def box(x0: float, y0: float, x1: float, y1: float, role: str = "frame") -> None:
            self.add(rect(*pt(x0, y0), *pt(x1, y1), role))

        box(0.5, 0.5, w - 0.5, h - 0.5, "frame_thin")
        box(20, 8, w - 8, h - 8)
        x0, x1, y1 = w - 8 - 150, w - 8, h - 8
        rows = [
            ("PROYECTO", project),
            ("CONTENIDO", content),
            ("UBICACIÓN", "CAMINO LOS BOLDOS 1450, TALCA"),
            ("DIBUJÓ", "R.M.S."),
        ]
        top = y1 - 8 * len(rows)
        box(x0, top, x1, y1)
        for i, (key, value) in enumerate(rows):
            y = top + 8 * i
            if i:
                self.add(Line(pt(x0, y), pt(x1 if i == 2 else x1 - 35, y), "frame"))
            self.add(
                Text(key, pt(x0 + 10, y + 2.2), 1.4 * k, "title"),
                Text(value, pt(x0 + 60, y + 5), 2.4 * k, "title"),
            )
        self.add(
            Line(pt(x1 - 35, top), pt(x1 - 35, y1), "frame"),
            Text("ESCALA", pt(x1 - 26, top + 3), 1.4 * k, "title"),
            Text(scale_text, pt(x1 - 17.5, top + 9), 3 * k, "title"),
            Text("LÁMINA", pt(x1 - 26, top + 19), 1.4 * k, "title"),
            Text(sheet, pt(x1 - 17.5, top + 25), 4 * k, "title"),
        )

    def drawing_title(self, text: str, at_paper: Pt, scale_text: str = "") -> None:
        k = self.dwg.denominator
        x, y = at_paper
        pt = self.dwg.paper_pt
        half = len(text) * 1.45
        self.add(
            Text(text, pt(x, y), 3.5 * k, "title"),
            Line(pt(x - half, y + 3.2), pt(x + half, y + 3.2), "frame"),
        )
        if scale_text:
            self.add(Text(scale_text, pt(x, y + 6), 2 * k, "title"))

    def schedule(self, at_paper: Pt) -> None:
        """Nómina: cuadro que dice qué es cada número."""
        k = self.dwg.denominator
        pt = self.dwg.paper_pt
        x0, y0 = at_paper
        rows: dict[str, list[str]] = {}
        for e in self.truth.equipment:
            if not e.tag:
                continue
            if e.tag in rows:
                rows[e.tag][2] = str(int(rows[e.tag][2]) + 1)
            else:
                size = f"{e.width / 10:.0f}x{e.depth / 10:.0f}"
                rows[e.tag] = [e.tag, e.name.upper(), "1", size]
        table = [["N°", "EQUIPO", "CANT.", "DIM. (cm)"], *rows.values()]
        cols = [0.0, 13.0, 75.0, 88.0, 110.0]
        step = 5.0
        self.add(Text("NÓMINA DE EQUIPOS", pt(x0 + 55, y0 - 3), 2.5 * k, "title"))
        for i in range(len(table) + 1):
            y = y0 + i * step
            self.add(Line(pt(x0, y), pt(x0 + cols[-1], y), "schedule"))
        for c in cols:
            self.add(Line(pt(x0 + c, y0), pt(x0 + c, y0 + len(table) * step), "schedule"))
        for i, row in enumerate(table):
            for value, c0, c1 in zip(row, cols, cols[1:], strict=False):
                at = pt(x0 + (c0 + c1) / 2, y0 + (i + 0.5) * step)
                self.add(Text(value, at, 1.8 * k, "schedule_text"))

    def north(self, at_paper: Pt) -> None:
        k = self.dwg.denominator
        x, y = self.dwg.paper_pt(*at_paper)
        r = 7 * k
        self.add(
            Circle((x, y), r, "north"),
            Fill((((x, y - r), (x + r * 0.35, y + r * 0.7), (x, y + r * 0.35)),), "north"),
            Poly(((x, y - r), (x - r * 0.35, y + r * 0.7), (x, y + r * 0.35)), True, "north"),
            Text("N", (x, y - r - 2.5 * k), 3.5 * k, "north"),
        )

    def axis_line(self, name: str, a: Pt, b: Pt) -> None:
        """Eje con globo en las dos puntas."""
        r = 4 * self.dwg.denominator
        length = math.dist(a, b)
        u = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        self.add(Line(a, b, "axis", "center"))
        for p, way in ((a, -1.0), (b, 1.0)):
            c = (p[0] + u[0] * r * way, p[1] + u[1] * r * way)
            self.add(
                Circle(c, r, "axis_bubble"),
                Text(name, c, 3 * self.dwg.denominator, "axis_text"),
            )

    def tiles(self, box: Box, spacing: float, skip_equipment: bool = True) -> None:
        """Achurado de baldosas del piso, cortado alrededor de los equipos y muros."""
        x0, y0, x1, y1 = box
        shape = Polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])
        if skip_equipment:
            holes = [Polygon(e.corners()) for e in self.truth.equipment]
            holes += [Polygon(wall_quad(w, self.truth.walls)) for w in self.truth.walls]
            holes += [Polygon(_column_box(c).points) for c in self.truth.columns]
            shape = shape.difference(union(holes))
        for rings in rings_of(shape):
            self.add(Hatch(rings, "NET", (0.0, 90.0), spacing, "tile"))
        self.truth.decoys.append(Decoy("achurado de baldosas", box))

    def duct(self, box: Box, label: str = "DUCTO") -> None:
        """Ducto: rectángulo cruzado, del ancho de un muro grueso."""
        x0, y0, x1, y1 = box
        self.add(
            rect(x0, y0, x1, y1, "duct"),
            Line((x0, y0), (x1, y1), "duct"),
            Line((x0, y1), (x1, y0), "duct"),
        )
        if label:
            side = 90.0 if y1 - y0 > x1 - x0 else 0.0
            at = (x1 + self.text_mm, (y0 + y1) / 2) if side else ((x0 + x1) / 2, y1 + self.text_mm)
            self.add(Text(label, at, self.text_mm * 0.8, "equipment_text", side))
        self.truth.decoys.append(Decoy("ducto", box))

    def elevation(
        self,
        at: Pt,
        span: float,
        height: float,
        items: Sequence[tuple[float, float, float, float, str]],
        title: str,
    ) -> None:
        """Elevación con muros y losa cortados. `at` es el piso terminado, a la izquierda de la
        cara interior; cada item es (x, ancho, altura de la base, alto, texto)."""
        x0, floor = at
        top = floor - height
        cut = [
            ((x0 - 150, top), (x0, top), (x0, floor), (x0 - 150, floor)),
            (
                (x0 + span, top),
                (x0 + span + 150, top),
                (x0 + span + 150, floor),
                (x0 + span, floor),
            ),
            (
                (x0 - 400, top - 150),
                (x0 + span + 400, top - 150),
                (x0 + span + 400, top),
                (x0 - 400, top),
            ),
        ]
        for ring in cut:
            self._fill((ring,))
            self._outline((ring,), "wall")
        self.add(Line((x0 - 700, floor), (x0 + span + 700, floor), "wall"))
        for x, w, base, h, label in items:
            box = rect(x0 + x, floor - base - h, x0 + x + w, floor - base, "equipment")
            self.add(box)
            if base == 0:
                self.add(
                    Line((x0 + x, floor - 150), (x0 + x + w, floor - 150), "equipment_detail"),
                    Line(
                        (x0 + x, floor - h + 60), (x0 + x + w, floor - h + 60), "equipment_detail"
                    ),
                )
            size = min(self.text_mm, 0.9 * w / (0.95 * len(label)))
            self.add(Text(label, (x0 + x + w / 2, floor - base - h / 2), size, "equipment_text"))
        out = x0 - 900
        self.dim((x0 - 150, top), (x0 - 150, floor), (out, top), "y", record=False)
        self.dim((x0, floor), (x0 + span, floor), (x0, floor + 600), "x", record=False)
        self.add(
            Text(
                title, (x0 + span / 2, floor + 600 + 5 * self.text_mm), self.text_mm * 1.7, "title"
            ),
            Text(
                "N.P.T. ±0,00",
                (x0 + span + 1500, floor - self.text_mm),
                self.text_mm * 0.8,
                "elevation_text",
            ),
        )


def door_block(o: Opening, unit: bool) -> tuple[str, list[Entity], float]:
    """Nombre, dibujo y escala. La bisagra queda en 0,0, el vano hacia +x y la hoja hacia +y."""
    w = 1000.0 if unit else o.width
    t = 40.0

    def leaf(x: float, way: float, size: float) -> list[Entity]:
        start, end = (0.0, 90.0) if way > 0 else (90.0, 180.0)
        return [
            Poly(((x, 0), (x + way * t, 0), (x + way * t, size), (x, size)), True, "door"),
            Arc((x, 0), size, start, end, "door"),
        ]

    suffix = "" if unit else f"_{w / 10:.0f}"
    if o.leaf == "double":
        shapes = [*leaf(0, 1, w / 2), *leaf(w, -1, w / 2)]
        return f"PUERTA_DOBLE{suffix}", shapes, o.width / w
    if o.leaf == "swing":
        body = Poly(((0, 0), (t, 0), (t, w), (0, w)), True, "door")
        return f"PUERTA_VAIVEN{suffix}", [body, Arc((0, 0), w, -90, 90, "door")], o.width / w
    return f"PUERTA{suffix}", leaf(0, 1, w), o.width / w


def _column_box(c: Column) -> Poly:
    w, d = c.width / 2, c.depth / 2
    return rect(c.x - w, c.y - d, c.x + w, c.y + d, "column")


def _arrow(tip: Pt, tail: Pt, size: float, role: str) -> list[Entity]:
    length = math.dist(tip, tail)
    ux, uy = (tail[0] - tip[0]) / length, (tail[1] - tip[1]) / length
    bx, by = tip[0] + ux * size, tip[1] + uy * size
    k = size / 6
    return [Fill(((tip, (bx - uy * k, by + ux * k), (bx + uy * k, by - ux * k)),), role)]


def _turned(p: Pt, degrees: float, at: Pt) -> Pt:
    t = math.radians(degrees)
    c, s = math.cos(t), math.sin(t)
    return at[0] + p[0] * c - p[1] * s, at[1] + p[0] * s + p[1] * c


def moved(e: Entity, by: Pt, turn: float = 0.0) -> Entity:
    """La misma entidad girada (horario) y desplazada."""

    def m(p: Pt) -> Pt:
        return _turned(p, turn, by)

    match e:
        case Line(a, b, role, ltype):
            return Line(m(a), m(b), role, ltype)
        case Poly(points, closed, role, ltype):
            return Poly(tuple(m(p) for p in points), closed, role, ltype)
        case Arc(c, r, start, end, role):
            return Arc(m(c), r, start + turn, end + turn, role)
        case Circle(c, r, role, ltype):
            return Circle(m(c), r, role, ltype)
        case Fill(rings, role):
            return Fill(tuple(tuple(m(p) for p in ring) for ring in rings), role)
        case Text(content, at, height, role, angle):
            return Text(content, m(at), height, role, angle - turn)
        case Insert(block, at, role, rotation, sx, sy):
            return Insert(block, m(at), role, rotation + turn, sx, sy)
    raise TypeError(f"no se puede mover {type(e).__name__}")
