"""Equipos, pilares y nombres de recintos: bloques, rectángulos y textos dentro de la planta."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from statistics import median

from shapely import STRtree, unary_union
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize

from cad_worker.plan_import.codes import (
    Code,
    Number,
    code_text,
    find_codes,
    find_numbers,
    number_text,
    pair,
    split_codes,
    symbols,
    zone_name,
)
from cad_worker.plan_import.model import Drawing, Label, Line, Point
from cad_worker.plan_import.names import (
    ROOMS,
    block_kind,
    code_of,
    equipment_name,
    is_mark,
    is_readable,
    layer_kind,
    plain,
    tidy,
)
from cad_worker.plan_import.scale import parse_dim
from cad_worker.plan_import.walls import Wall

SIDE_MM = (200.0, 5000.0)
MAX_AREA_MM2 = 14e6
COLUMN_MM = (100.0, 900.0)
MAX_LOOSE_LINES = 20_000
UNNAMED = "Equipo"
NUMBERED = 5  # equipos con su número adentro desde los que se entiende que la oficina numera así


@dataclass(slots=True)
class Piece:
    center: Point
    w: float
    d: float
    angle: float  # grados, horario en pantalla
    name: str = ""
    sure: bool = True
    why: str = ""
    clues: list[str] = field(default_factory=list)
    kind: str = "equipment"  # equipment | column | furniture | plant
    round: bool = False

    @property
    def polygon(self) -> Polygon:
        t = math.radians(self.angle)
        ux, uy = math.cos(t), math.sin(t)
        x, y = self.center
        w, d = self.w / 2, self.d / 2
        return Polygon(
            [
                (x + a * w * ux - b * d * uy, y + a * w * uy + b * d * ux)
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ]
        )


@dataclass(frozen=True, slots=True)
class Room:
    name: str
    at: Point


@dataclass(slots=True)
class Found:
    pieces: list[Piece]
    rooms: list[Room]
    unused: list[Label]
    loose_codes: list[Code] = field(default_factory=list)  # sin una pieza a la que unirlos
    skipped: int = 0


def find_pieces(
    drawing: Drawing,
    walls: Sequence[Wall],
    used_blocks: set[int],
    measured: set[tuple[int, int]] | None = None,
) -> Found:
    """`drawing` ya viene en mm. `used_blocks`: los que resultaron ser puertas o ventanas.
    `measured`: dónde están las cotas que miden lo que dicen."""
    bodies = unary_union(
        [
            LineString([w.a, w.b]).buffer(w.thickness / 2, cap_style="flat")
            for w in walls
            if w.length > 1
        ]
    )
    x0, y0, x1, y1 = bodies.bounds
    plan = box(x0, y0, x1, y1)
    # Adentro de la planta: sin los muros. Un equipo puede asomarse unos centímetros.
    pieces = _from_blocks(drawing, plan, used_blocks)
    loose = _from_outlines(drawing, plan, bodies)
    # Un bloque adentro de un contorno más grande es un detalle suyo: los quemadores de una cocina.
    bodies_of = [p.polygon for p in loose if p.kind == "equipment" and p.w * p.d <= 6e6]
    pieces = [
        p
        for p in pieces
        if not any(
            p.w * p.d < 0.5 * shape.area
            and shape.intersection(p.polygon).area > 0.95 * p.polygon.area
            for shape in bodies_of
        )
    ]
    pieces += [p for p in loose if not _repeated(p, pieces)]
    codes = _table(drawing.labels, plan)
    labels = split_codes([t for t in drawing.labels if t.block < 0])
    marks = find_codes(labels, plan)
    # Si la oficina usa letras, un número solo es otra cosa: un eje, un peldaño.
    numbers = [] if marks else _numbers(drawing, plan, pieces, used_blocks, measured or set())
    numbers = [n for n in numbers if n.code.text not in codes]
    frames = [n.frame for n in numbers if n.frame is not None]
    pieces = [p for p in pieces if not _is_frame(p, frames)]
    marked = {id(c.label) for c in marks}
    left = _name(pieces, [t for t in labels if id(t) not in marked], drawing.lines, codes, plan)
    # Lo que trae su nombre escrito y ningún contorno: una cortina de aire, un evaporador.
    named = [t for t in left if equipment_name(t.text) and not ROOMS.search(plain(t.text))]
    lost = _by_code(pieces, [*marks, *(Code(t.text, t) for t in named)], drawing, codes, bodies)
    loose_codes = [c for c in lost if code_text(c.text)]
    if numbers:
        bare = _without_frames(drawing, frames)
        own, told = _numbered(pieces, numbers, bare)
        lost_numbers = _by_code(pieces, own, bare, codes, bodies, told)
        framed = {id(n.code.label) for n in numbers if n.frame is not None}
        lost_ids = {id(c.label) for c in lost_numbers}
        used = {c.text for c in own if id(c.label) not in lost_ids}
        # Sin globo, solo se pregunta por un número que en otra parte sí es un equipo.
        loose_codes += [c for c in lost_numbers if id(c.label) in framed or c.text in used]
    lost_labels = {id(c.label) for c in lost}
    asked = {id(t) for t in named}
    left = [t for t in left if id(t) not in asked or id(t) in lost_labels]
    kept = [p for p in pieces if p.name or p.kind == "column" or max(p.w, p.d) >= 450.0]
    for piece in kept:
        if piece.kind == "column":
            continue
        if not piece.name:
            piece.name, piece.sure = UNNAMED, False
            piece.why = "No tiene un nombre que yo entienda."
        _turn_to_wall(piece, walls)
    rooms, unused = _rooms(left)
    return Found(kept, rooms, unused, loose_codes, len(pieces) - len(kept))


def _from_blocks(drawing: Drawing, plan: Polygon, used: set[int]) -> list[Piece]:
    out = []
    for index, block in enumerate(drawing.blocks):
        kind = block_kind(block.name)
        if index in used or kind in ("skip", "door", "window"):
            continue
        if layer_kind(block.layer) in ("title", "axis", "dim", "door", "window"):
            continue
        a, b, _, d = block.corners
        w, depth = math.dist(a, b), math.dist(a, d)
        cx = sum(p[0] for p in block.corners) / 4
        cy = sum(p[1] for p in block.corners) / 4
        if not (60.0 <= min(w, depth) and max(w, depth) <= SIDE_MM[1]):
            continue
        piece = Piece((cx, cy), w, depth, block.angle)
        if not plan.contains(piece.polygon.centroid):
            continue
        if kind == "column" or layer_kind(block.layer) == "column":
            piece.kind = "column"
        words = [t for t in block.texts if not parse_dim(t)]
        # Un bloque que se llama "10" no lleva por eso el código 10.
        piece.clues = [*words, *([] if number_text(block.name) else [block.name])]
        for text in piece.clues:
            _call(piece, text)
            if piece.name:
                break
        out.append(piece)
    return out


def _call(piece: Piece, text: str) -> None:
    """Pone el nombre que dice un texto, si se entiende."""
    if is_readable(text) and equipment_name(text):
        piece.name = tidy(text)
    elif (name := equipment_name(text)) is not None:
        piece.name = name


def _from_outlines(drawing: Drawing, plan: Polygon, bodies: Polygon) -> list[Piece]:
    """Rectángulos y círculos dibujados sueltos."""
    outlines: list[tuple[Polygon, bool, str]] = []
    for shape in drawing.shapes:
        if shape.block < 0 and len(shape.points) >= 3 and may_be_piece(shape.layer):
            outlines.append((Polygon(shape.points), shape.filled, shape.layer))
    lines = [
        ln
        for ln in drawing.lines
        if ln.block < 0 and ln.length >= 100.0 and may_be_piece(ln.layer) and _inside(ln, plan)
    ]
    if len(lines) <= MAX_LOOSE_LINES:
        # Un pelo más largas: dos líneas que se topan en la esquina pueden no tocarse.
        net = unary_union([_stretch(ln, 3.0) for ln in lines])
        for face in polygonize(net):
            outlines.append((Polygon(face.exterior), False, ""))
    found = _bare_pillars(drawing, plan, bodies)
    slanted = _Guides([ln for ln in drawing.lines if ln.block < 0 and _is_slanted(ln)])
    for polygon, filled, layer in outlines:
        for piece in _boxes(polygon):
            if not plan.contains(piece.polygon.centroid):
                continue
            small = COLUMN_MM[0] <= min(piece.w, piece.d) and max(piece.w, piece.d) <= COLUMN_MM[1]
            if small and (layer_kind(layer) == "column" or (filled and _squarish(piece))):
                piece.kind = "column"
            elif min(piece.w, piece.d) < SIDE_MM[0] or max(piece.w, piece.d) > SIDE_MM[1]:
                continue
            area = piece.polygon.area
            if piece.kind != "column" and piece.polygon.intersection(bodies).area > 0.2 * area:
                continue
            # Un lavafondos girado también tiene diagonales: un pilar va derecho.
            straight = min(piece.angle % 90, 90 - piece.angle % 90) < 1.0
            if small and straight and _squarish(piece) and _crossed(piece, slanted):
                piece.kind = "column"
            found.append(piece)
    pillars = [p.polygon for p in found if p.kind == "column"]
    found = [
        p
        for p in found
        if p.kind == "column"
        or not any(p.polygon.intersection(c).area > 0.7 * p.polygon.area for c in pillars)
    ]
    found = _without_tiles(found)
    for circle in drawing.circles:
        if (
            circle.block >= 0
            or not 200.0 <= circle.radius <= 1500.0
            or not may_be_piece(circle.layer)
        ):
            continue
        piece = Piece(circle.center, 2 * circle.radius, 2 * circle.radius, 0.0, round=True)
        if plan.contains(piece.polygon.centroid):
            found.append(piece)
    return _outermost(found)


def _bare_pillars(drawing: Drawing, plan: Polygon, bodies: Polygon) -> list[Piece]:
    """Pilares sueltos dibujados en la capa de los muros: cuadrados chicos que ningún muro usa."""
    lines = [
        ln
        for ln in drawing.lines
        if ln.block < 0
        and SIDE_MM[0] <= ln.length <= COLUMN_MM[1]
        and layer_kind(ln.layer) in ("wall", "column")
        and _inside(ln, plan)
    ]
    out: list[Piece] = []
    for face in polygonize(unary_union([_stretch(ln, 3.0) for ln in lines])):
        for piece in _boxes(Polygon(face.exterior)):
            size = min(piece.w, piece.d), max(piece.w, piece.d)
            if not (SIDE_MM[0] <= size[0] and size[1] <= COLUMN_MM[1] and _squarish(piece)):
                continue
            if piece.polygon.intersection(bodies).area <= 0.2 * piece.polygon.area:
                piece.kind = "column"
                out.append(piece)
    return out


def _without_tiles(pieces: list[Piece]) -> list[Piece]:
    """Saca las baldosas del piso: muchos rectángulos chicos del mismo porte."""

    def size(piece: Piece) -> tuple[int, int]:
        return round(piece.w / 10), round(piece.d / 10)

    many: dict[tuple[int, int], int] = {}
    for piece in pieces:
        if piece.kind == "equipment" and piece.w <= 700:
            many[size(piece)] = many.get(size(piece), 0) + 1

    def tile(piece: Piece) -> bool:
        w, d = size(piece)
        alike = sum(many.get((w + a, d + b), 0) for a in (-1, 0, 1) for b in (-1, 0, 1))
        return piece.kind == "equipment" and piece.w <= 700 and alike >= 20

    floor = {size(p)[1] for p in pieces if tile(p)}

    def strip(piece: Piece) -> bool:
        # Una corrida de baldosas cortada por un equipo.
        return piece.kind == "equipment" and any(abs(size(piece)[1] - d) <= 1 for d in floor)

    return [p for p in pieces if not tile(p) and not strip(p)]


def _is_slanted(line: Line) -> bool:
    dx, dy = abs(line.a[0] - line.b[0]), abs(line.a[1] - line.b[1])
    return min(dx, dy) > 0.4 * max(dx, dy) and max(dx, dy) <= COLUMN_MM[1]


def _crossed(piece: Piece, slanted: _Guides) -> bool:
    """Un pilar se dibuja achurado o con sus dos diagonales, y es más chico que un equipo."""
    if max(piece.w, piece.d) > 620.0:
        return False
    inside = piece.polygon.buffer(12.0)
    lines = [LineString([ln.a, ln.b]) for ln in slanted.touching(*inside.bounds)]
    return sum(1 for ln in lines if inside.contains(ln) and ln.length > 0.6 * piece.d) >= 2


def may_be_piece(layer: str) -> bool:
    """¿Puede haber un equipo o un mueble en esta capa?"""
    return layer_kind(layer) not in (
        "dim",
        "axis",
        "hatch",
        "title",
        "door",
        "window",
        "wall",
        "building",
        "plant",
    )


def _inside(line: Line, plan: Polygon) -> bool:
    x0, y0, x1, y1 = plan.bounds
    return all(x0 - 5 <= p[0] <= x1 + 5 and y0 - 5 <= p[1] <= y1 + 5 for p in (line.a, line.b))


def _stretch(line: Line, by: float) -> LineString:
    k = by / line.length
    dx, dy = (line.b[0] - line.a[0]) * k, (line.b[1] - line.a[1]) * k
    return LineString([(line.a[0] - dx, line.a[1] - dy), (line.b[0] + dx, line.b[1] + dy)])


def _squarish(piece: Piece) -> bool:
    return max(piece.w, piece.d) <= 1.6 * min(piece.w, piece.d)


def _boxes(polygon: Polygon) -> list[Piece]:
    """El rectángulo que es, o los dos en que se parte una L."""
    if not polygon.is_valid or polygon.area < SIDE_MM[0] * 60 or polygon.area > 4 * MAX_AREA_MM2:
        return []
    rect = tight(polygon)
    if polygon.area >= 0.96 * rect.area and rect.area <= MAX_AREA_MM2:
        return [as_piece(rect)]
    corners = [p for p in polygon.simplify(5.0).exterior.coords[:-1]]
    if len(corners) != 6:
        return []
    for i in range(6):
        prev, here, nxt = corners[i - 1], corners[i], corners[(i + 1) % 6]
        turn = (here[0] - prev[0]) * (nxt[1] - here[1]) - (here[1] - prev[1]) * (nxt[0] - here[0])
        if turn * (1 if polygon.exterior.is_ccw else -1) >= 0:
            continue
        # La esquina que entra: se corta siguiendo el lado que llega a ella.
        k = 20_000.0 / max(math.dist(prev, here), 1e-9)
        far = (here[0] + (here[0] - prev[0]) * k, here[1] + (here[1] - prev[1]) * k)
        cut = LineString([here, far]).buffer(0.01, cap_style="flat")
        parts = [g for g in getattr(polygon.difference(cut), "geoms", []) if g.area > 1000]
        rects = [tight(g) for g in parts]
        if len(parts) == 2 and all(
            g.area >= 0.95 * r.area for g, r in zip(parts, rects, strict=True)
        ):
            return [as_piece(r) for r in rects]
    return []


def tight(polygon: Polygon) -> Polygon:
    """El rectángulo más chico que lo contiene, apoyado en uno de sus lados."""
    points = list(polygon.convex_hull.exterior.coords)
    best: tuple[float, Polygon] | None = None
    for a, b in zip(points, points[1:], strict=False):
        side = math.dist(a, b)
        if side < 1e-6:
            continue
        ux, uy = (b[0] - a[0]) / side, (b[1] - a[1]) / side
        along = [p[0] * ux + p[1] * uy for p in points]
        across = [-p[0] * uy + p[1] * ux for p in points]
        x0, x1, y0, y1 = min(along), max(along), min(across), max(across)
        area = (x1 - x0) * (y1 - y0)
        if best is None or area < best[0] - 1e-6:
            corners = ((x0, y0), (x1, y0), (x1, y1), (x0, y1))
            best = area, Polygon([(x * ux - y * uy, x * uy + y * ux) for x, y in corners])
    return best[1] if best else polygon


def as_piece(rect: Polygon) -> Piece:
    a, b, c = list(rect.exterior.coords)[:3]
    w, d = math.dist(a, b), math.dist(b, c)
    angle = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    if d > w:
        w, d, angle = d, w, angle + 90
    angle = angle % 180
    if min(angle, 180 - angle) < 0.6:
        angle = 0.0
    elif abs(angle - 90) < 0.6:
        angle = 90.0
    center = rect.centroid
    return Piece((center.x, center.y), w, d, angle)


def _outermost(pieces: list[Piece]) -> list[Piece]:
    """Saca lo dibujado adentro de otra pieza (quemadores, tazas) y lo repetido."""
    order = sorted(pieces, key=lambda p: (-p.polygon.area, p.center))
    shapes = [p.polygon for p in order]
    if not shapes:
        return []
    tree = STRtree(shapes)
    kept: list[Piece] = []
    alive: set[int] = set()
    for i, piece in enumerate(order):
        inside = any(
            j in alive
            and order[j].kind == piece.kind
            and shapes[j].intersection(shapes[i]).area > 0.85 * shapes[i].area
            for j in tree.query(shapes[i])
        )
        if not inside:
            alive.add(i)
            kept.append(piece)
    return kept


def _repeated(piece: Piece, others: Sequence[Piece]) -> bool:
    shape = piece.polygon
    return any(
        o.polygon.intersection(shape).area > 0.6 * min(shape.area, o.polygon.area) for o in others
    )


# ---------- Nombres ----------


def _table(labels: Sequence[Label], plan: Polygon) -> dict[str, str]:
    """Cuadro de equipos: una columna de números con su nombre al lado."""
    x0, y0, x1, y1 = plan.bounds
    outside = [
        t for t in labels if not (x0 <= t.at[0] <= x1 and y0 <= t.at[1] <= y1) and t.angle == 0
    ]
    rows: dict[str, tuple[Label, str]] = {}
    for label in outside:
        code = code_of(label.text) or code_text(label.text)
        if code is None or code in rows:
            continue
        beside = [
            t
            for t in outside
            if t is not label
            and abs(t.at[1] - label.at[1]) <= 0.7 * label.size
            and t.at[0] > label.at[0]
            and len(plain(t.text)) >= 3
            and code_of(t.text) is None
            and code_text(t.text) is None
            and not parse_dim(t.text)
        ]
        if beside:
            rows[code] = label, min(beside, key=lambda t: t.at[0] - t.width / 2).text
    aligned = [
        code
        for code, (label, _) in rows.items()
        if sum(abs(o.at[0] - label.at[0]) <= 2.5 * label.size for o, _ in rows.values()) >= 3
    ]
    return {code: rows[code][1] for code in aligned}


def _name(
    pieces: list[Piece],
    labels: Sequence[Label],
    lines: Sequence[Line],
    codes: dict[str, str],
    plan: Polygon,
) -> list[Label]:
    """Reparte los textos entre las piezas y devuelve los que sobran, dentro de la planta."""
    x0, y0, x1, y1 = plan.bounds
    ours = [
        t
        for t in labels
        if x0 <= t.at[0] <= x1 and y0 <= t.at[1] <= y1 and layer_kind(t.layer) != "dim"
    ]
    shapes = [p.polygon for p in pieces]
    inside: dict[int, list[Label]] = {}
    left: list[Label] = []
    for label in sorted(ours, key=lambda t: (t.at[1], t.at[0])):
        owner = _owner(label, pieces, shapes)
        numeric = bool(parse_dim(label.text))
        if owner is not None and (not numeric or code_of(label.text) in codes):
            inside.setdefault(owner, []).append(label)
        elif not numeric or code_of(label.text) in codes:
            left.append(label)
    for index, texts in inside.items():
        _call_by(pieces[index], texts, codes)
    return _by_leader(pieces, shapes, left, lines, codes)


def _by_code(
    pieces: list[Piece],
    marks: Sequence[Code],
    drawing: Drawing,
    table: dict[str, str],
    bodies: Polygon,
    pointed: Mapping[int, int] | None = None,
) -> list[Code]:
    """Une cada código a su pieza, agrega las piezas chicas que solo el código delata y devuelve los
    códigos que no se pudieron unir. `pointed`: de qué pieza es, si lo dice una línea guía."""
    held: dict[int, list[Code]] = {}
    waiting: list[Code] = []
    machines = [i for i, p in enumerate(pieces) if p.kind == "equipment"]
    shapes = {i: pieces[i].polygon for i in machines}
    for place, mark in enumerate(marks):
        if pointed and place in pointed:
            held.setdefault(pointed[place], []).append(mark)
            continue
        holders = [i for i in machines if shapes[i].contains(mark.at)]
        if holders:
            held.setdefault(min(holders, key=lambda i: shapes[i].area), []).append(mark)
        else:
            waiting.append(mark)
    drawn = [
        s
        for s in symbols(drawing, waiting, list(shapes.values()))
        if s.intersection(bodies).area <= 0.2 * s.area
        and not any(s.intersection(p).area > 0.5 * min(s.area, p.area) for p in shapes.values())
    ]
    # Un código al lado de un rectángulo sin código también es suyo.
    free = [i for i in machines if i not in held]
    found = pair(waiting, [*drawn, *(shapes[i] for i in free)])
    for number, mark in enumerate(waiting):
        if number not in found:
            continue
        target = found[number]
        if target < len(drawn):
            pieces.append(as_piece(tight(drawn[target])))
            held[len(pieces) - 1] = [mark]
        else:
            held[free[target - len(drawn)]] = [mark]
    for index, own in held.items():
        _mark(pieces[index], sorted(own, key=lambda c: (c.label.at[1], c.label.at[0])), table)
    return [mark for number, mark in enumerate(waiting) if number not in found]


def _is_code(text: str) -> bool:
    return code_text(text) is not None or number_text(text) is not None


def _numbers(
    drawing: Drawing,
    plan: Polygon,
    pieces: Sequence[Piece],
    used: set[int],
    measured: set[tuple[int, int]],
) -> list[Number]:
    openings = ("skip", "door", "window")
    skipped = used | {i for i, b in enumerate(drawing.blocks) if block_kind(b.name) in openings}
    outlines = [p.polygon for p in pieces if p.kind == "equipment"]
    return find_numbers(drawing, plan, outlines, skipped, measured)


def _is_frame(piece: Piece, frames: Sequence[Polygon]) -> bool:
    """¿Es el cuadro o el globo de un número, y no un equipo?"""
    shape = piece.polygon
    return any(shape.intersection(f).area > 0.75 * max(shape.area, f.area) for f in frames)


def _without_frames(drawing: Drawing, frames: Sequence[Polygon]) -> Drawing:
    """Sin los globos: si no, el dibujo más cercano a un número sería su propio globo."""
    if not frames:
        return drawing
    tree = STRtree([f.buffer(5.0) for f in frames])

    def own(shape: LineString) -> bool:
        return len(tree.query(shape, predicate="within")) > 0

    return replace(
        drawing,
        lines=[ln for ln in drawing.lines if not own(LineString([ln.a, ln.b]))],
        arcs=[a for a in drawing.arcs if not own(LineString([a.start, a.mid, a.end]))],
        circles=[
            c
            for c in drawing.circles
            if not any(
                math.dist(c.center, (f.centroid.x, f.centroid.y)) <= 5.0
                and abs(math.pi * c.radius**2 - f.area) <= 0.1 * f.area
                for f in frames
            )
        ],
    )


def _numbered(
    pieces: Sequence[Piece], numbers: Sequence[Number], drawing: Drawing
) -> tuple[list[Code], dict[int, int]]:
    """Los números que pueden ser de un equipo, y de cuál es el que está adentro o tiene línea guía.
    Suelto en la planta y sin globo puede ser cualquier cosa: solo vale si la oficina numera así."""
    shapes = [p.polygon for p in pieces]
    known = [i for i, p in enumerate(pieces) if p.kind == "equipment"]
    placed = STRtree([shapes[i] for i in known])
    guides = _Guides([ln for ln in drawing.lines if ln.block < 0 and ln.length <= 4000])
    out: list[Code] = []
    told: dict[int, int] = {}
    free: list[Code] = []
    for number in numbers:
        code = number.code
        inside = [known[int(j)] for j in placed.query(code.at, predicate="within")]
        owner = min(inside, key=lambda i: shapes[i].area, default=None)
        if owner is None:
            owner = _pointed(number.near, guides, shapes, known, placed)
        elif number.frame is None and _is_side(code.text, pieces[owner]):
            continue
        if owner is not None:
            told[len(out)] = owner
        elif number.frame is None:
            free.append(code)
            continue
        out.append(code)
    if len(told) >= NUMBERED:
        usual = median(out[i].label.size for i in told)
        out += [c for c in free if 0.6 * usual <= c.label.size <= 1.15 * usual]
    return out, told


def _is_side(text: str, piece: Piece) -> bool:
    """¿Es la medida de un lado, en centímetros o en milímetros?"""
    return text.isdigit() and any(
        abs(int(text) * unit - side) <= 6.0 for unit in (1, 10) for side in (piece.w, piece.d)
    )


def _mark(piece: Piece, marks: Sequence[Code], table: dict[str, str]) -> None:
    texts = list(dict.fromkeys(c.text for c in marks if _is_code(c.text)))
    written = [c.text for c in marks if not _is_code(c.text)]
    piece.clues = [*texts, *written, *piece.clues]
    if written:
        _call(piece, " ".join(dict.fromkeys(written)))
        return
    listed = [table[t] for t in texts if t in table]
    if listed and len(listed) == len(texts):
        piece.name, piece.sure, piece.why = tidy(" + ".join(listed)), True, ""
        piece.clues += listed
    elif not piece.name or piece.name == UNNAMED:
        piece.name, piece.sure = f"{UNNAMED} {' + '.join(texts)}", False
        piece.why = f"El plano dice {' y '.join(texts)}, pero no trae el listado. ¿Qué es?"


def _owner(label: Label, pieces: Sequence[Piece], shapes: Sequence[Polygon]) -> int | None:
    at = box(label.at[0] - 1, label.at[1] - 1, label.at[0] + 1, label.at[1] + 1)
    holders = [i for i, shape in enumerate(shapes) if shape.intersects(at)]
    if not holders or (
        ROOMS.search(plain(label.text)) and min(shapes[i].area for i in holders) > 6e6
    ):
        return None
    return min(holders, key=lambda i: shapes[i].area)


def _call_by(piece: Piece, texts: Sequence[Label], codes: dict[str, str]) -> None:
    piece.clues = [*(t.text for t in texts), *piece.clues]
    for t in texts:
        code = code_of(t.text)
        if code is not None and code in codes:
            piece.name, piece.sure, piece.why = tidy(codes[code]), True, ""
            piece.clues.append(codes[code])
            return
    said = " ".join(t.text for t in texts if code_of(t.text) is None)
    if not said:
        return
    known = equipment_name(said)
    if is_readable(said):
        piece.name, piece.sure, piece.why = tidy(said), True, ""
    elif known is not None and (not piece.name or piece.name == UNNAMED):
        piece.name, piece.sure = known, False
        piece.why = f"Lo entendí por la abreviatura “{said}”."


def _by_leader(
    pieces: list[Piece],
    shapes: list[Polygon],
    labels: Sequence[Label],
    lines: Sequence[Line],
    codes: dict[str, str],
) -> list[Label]:
    """Texto afuera con una línea que apunta a la pieza, o pegado a ella."""
    rest: list[Label] = []
    waiting = [i for i, p in enumerate(pieces) if not p.name and p.kind == "equipment"]
    known = [i for i, p in enumerate(pieces) if p.kind == "equipment"]
    guides = _Guides([ln for ln in lines if ln.block < 0 and ln.length <= 4000])
    # Cientos de piezas por cientos de puntas: se busca por lugar, no una por una.
    placed = STRtree([shapes[i] for i in known])
    for label in _paragraphs(labels):
        if ROOMS.fullmatch(plain(label.text)):
            rest.append(label)
            continue
        half = label.width / 2 + 1.5 * label.size
        near = box(
            label.at[0] - (half if abs(label.angle) < 45 else 1.8 * label.size),
            label.at[1] - (1.8 * label.size if abs(label.angle) < 45 else half),
            label.at[0] + (half if abs(label.angle) < 45 else 1.8 * label.size),
            label.at[1] + (1.8 * label.size if abs(label.angle) < 45 else half),
        )
        target = _pointed(near, guides, shapes, known, placed)
        sure = target is not None
        if target is None and (equipment_name(label.text) or code_of(label.text) in codes):
            close = [i for i in waiting if shapes[i].intersects(near)]
            target = min(close, key=lambda i: math.dist(pieces[i].center, label.at), default=None)
        if target is None:
            rest.append(label)
            continue
        _call_by(pieces[target], [label], codes)
        if not sure and pieces[target].name:
            pieces[target].sure = False
            pieces[target].why = "El nombre está al lado: revise que sea de esta pieza."
        if target in waiting:
            waiting.remove(target)
    return rest


class _Guides:
    """Líneas por sus puntas: en un plano real son cientos de miles y se busca una por texto."""

    CELL = 100.0

    def __init__(self, lines: Sequence[Line]) -> None:
        self.lines = lines
        self.cells: dict[tuple[int, int], list[int]] = {}
        for i, ln in enumerate(lines):
            for x, y in (ln.a, ln.b):
                self.cells.setdefault((int(x // self.CELL), int(y // self.CELL)), []).append(i)

    def touching(self, x0: float, y0: float, x1: float, y1: float) -> list[Line]:
        """Las que tienen una punta en la caja, en el orden del dibujo."""
        found = set()
        lines = self.lines
        for cx in range(int(x0 // self.CELL), int(x1 // self.CELL) + 1):
            for cy in range(int(y0 // self.CELL), int(y1 // self.CELL) + 1):
                for i in self.cells.get((cx, cy), ()):
                    ln = lines[i]
                    (ax, ay), (bx, by) = ln.a, ln.b
                    if (x0 <= ax <= x1 and y0 <= ay <= y1) or (x0 <= bx <= x1 and y0 <= by <= y1):
                        found.add(i)
        return [lines[i] for i in sorted(found)]


def _pointed(
    near: Polygon,
    guides: _Guides,
    shapes: Sequence[Polygon],
    known: Sequence[int],
    placed: STRtree,
) -> int | None:
    """La pieza donde termina la línea guía que sale del texto. Puede traer un quiebre."""
    x0, y0, x1, y1 = near.bounds
    for ln in guides.touching(x0, y0, x1, y1):
        for start, tip in ((ln.a, ln.b), (ln.b, ln.a)):
            if not (x0 <= start[0] <= x1 and y0 <= start[1] <= y1):
                continue
            ends = [
                q
                for other in guides.touching(tip[0] - 5, tip[1] - 5, tip[0] + 5, tip[1] + 5)
                if other is not ln
                for p, q in ((other.a, other.b), (other.b, other.a))
                if math.dist(p, tip) <= 5 and math.dist(q, start) > 5
            ]
            if len(ends) > 4:
                continue  # una esquina de otra cosa, no el quiebre de una guía
            for end in (*ends, tip):
                spot = box(end[0] - 40, end[1] - 40, end[0] + 40, end[1] + 40)
                hit = [known[int(j)] for j in sorted(placed.query(spot, predicate="intersects"))]
                if hit and not near.intersects(shapes[hit[0]]):
                    return min(hit, key=lambda i: shapes[i].area)
    return None


def _paragraphs(labels: Sequence[Label]) -> list[Label]:
    """Junta los renglones de un mismo texto: "HORNO" sobre "PIZZERO"."""
    out: list[Label] = []
    for label in sorted(labels, key=lambda t: (t.at[1], t.at[0])):
        above = next(
            (
                i
                for i, t in enumerate(out)
                if max(abs(t.angle), abs(label.angle)) < 1
                and abs(t.size - label.size) <= 0.1 * t.size
                and 1.1 * t.size <= label.at[1] - t.at[1] <= 2.4 * t.size
                and abs(t.at[0] - label.at[0]) <= max(t.width, label.width) / 2
                and not ROOMS.fullmatch(plain(t.text))
            ),
            None,
        )
        if above is None:
            out.append(label)
            continue
        t = out[above]
        out[above] = replace(
            t, text=f"{t.text} {label.text}", at=label.at, width=max(t.width, label.width)
        )
    return out


def _rooms(labels: Sequence[Label]) -> tuple[list[Room], list[Label]]:
    rooms: list[Room] = []
    unused: list[Label] = []
    for label in labels:
        if is_mark(label.text):
            continue
        zone = zone_name(label.text)
        words = plain(label.text)
        machine = any(ch.isdigit() for ch in words) and equipment_name(label.text)
        if zone or (ROOMS.search(words) and len(words) <= 40 and not machine):
            if not any(
                r.name == tidy(label.text) and math.dist(r.at, label.at) < 500 for r in rooms
            ):
                rooms.append(Room(tidy(label.text), label.at))
        elif len(words) >= 3 and code_of(label.text) is None:
            unused.append(label)
    return rooms, unused


def _turn_to_wall(piece: Piece, walls: Sequence[Wall]) -> None:
    """Deja el respaldo contra el muro más cercano: el frente (hacia +y con giro 0) mira al lado
    contrario."""
    best: tuple[float, float] | None = None
    for wall in walls:
        along, off = wall.local(piece.center)
        if not wall.lo <= along <= wall.hi:
            continue
        n = wall.n
        away = math.degrees(math.atan2(n[1], n[0])) + (0 if off > 0 else 180)
        turn = (away - 90) % 360  # giro con que el frente mira para afuera del muro
        quarter = round((turn - piece.angle) / 90)
        if abs(turn - piece.angle - 90 * quarter) > 3:
            continue
        deep = piece.d if quarter % 2 == 0 else piece.w
        gap = abs(off) - wall.thickness / 2 - deep / 2
        if -60 <= gap <= 400 and (best is None or gap < best[0]):
            best = gap, piece.angle + 90 * quarter
    if best is None:
        piece.angle %= 360
        return
    if round((best[1] - piece.angle) / 90) % 2:
        piece.w, piece.d = piece.d, piece.w
    piece.angle = best[1] % 360
