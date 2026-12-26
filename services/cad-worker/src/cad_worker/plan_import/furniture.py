"""Sillas, mesas y plantas. Se reconocen por cómo están dibujadas, no por su capa: las oficinas
suelen dejar las sillas en la de los equipos. Lo que no calza con un símbolo no se inventa."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from shapely import STRtree, unary_union
from shapely.geometry import LineString, MultiPoint, Polygon, box
from shapely.geometry import Point as Dot
from shapely.geometry.base import BaseGeometry

from cad_worker.plan_import.codes import number_text
from cad_worker.plan_import.model import Drawing, Line, Point
from cad_worker.plan_import.names import layer_kind
from cad_worker.plan_import.pieces import SIDE_MM, UNNAMED, Piece, as_piece, may_be_piece, tight

CHAIR = "Silla"
OFFICE_CHAIR = "Silla de escritorio"
TABLE = "Mesa"
PLANT = "Planta"
BACK_MM = (330.0, 620.0), (12.0, 120.0)  # largo y grueso de un respaldo
SEAT_MM = (120.0, 620.0)  # lo que se ve del asiento: el resto puede estar bajo la mesa
GAP_MM = 110.0  # entre el respaldo y donde parten los cantos del asiento, si es redondeado
HUB_MM = (55.0, 110.0)  # la base al centro de una silla con ruedas
SPOKE_MM = (180.0, 380.0)
OFFICE_MM = 640.0
REACH_MM = 200.0  # de la silla a su mesa
PLANT_MM = (150.0, 6000.0)
BUSH_MM = 1200.0
LEAF_GAP_MM = 25.0
AGAINST_MM = 150.0  # del muro: ahí también van los lavamanos con salpicadero y los mesones
CHAIR_DOUBT = "parece una silla, pero también puede ser un equipo"
TABLE_DOUBT = "parece una mesa, pero también puede ser un mesón"


@dataclass(frozen=True, slots=True)
class Seat:
    piece: Piece
    front: Point | None  # hacia dónde mira; una de escritorio gira


def find_furniture(drawing: Drawing, walls: BaseGeometry, pieces: list[Piece]) -> list[Piece]:
    """Las piezas con el mobiliario aparte: `pieces` son los equipos ya nombrados."""
    plan = box(*walls.bounds)
    coded = [p.polygon for p in pieces if p.kind == "column" or p.clues or p.name != UNNAMED]
    seats = [
        s
        for s in _chairs(drawing)
        if plan.contains(Dot(s.piece.center))
        # Con código o nombre es un equipo, aunque su dibujo se parezca: un microondas.
        and not any(_covers(c, s.piece.polygon) for c in coded)
    ]
    shapes = [s.piece.polygon for s in seats]
    out = []
    for piece in pieces:
        shape = piece.polygon
        # Las mesas de un comedor también se numeran: un número solo no la hace equipo.
        known = piece.kind != "equipment" or (
            (bool(piece.clues) or piece.name != UNNAMED) and not _only_number(piece)
        )
        # El asiento de una silla ya leída no es otra pieza.
        if not known and any(shape.intersection(s).area > 0.6 * shape.area for s in shapes):
            continue
        if not known and any(_faces(seat, shape) for seat in seats):
            piece.kind, piece.name, piece.sure, piece.why = "furniture", TABLE, True, ""
            around = sum(_faces(s, shape) and not _backed(s, walls) for s in seats)
            if around < 2 or shape.distance(walls) <= AGAINST_MM:
                piece.sure, piece.why = False, TABLE_DOUBT
        out.append(piece)
    out += _long_tables(drawing, seats)
    tables = [p.polygon for p in out if p.kind == "furniture"]
    for seat in seats:
        # La base en estrella no se confunde. Un respaldo y dos cantos, sí.
        if seat.front is not None and (
            _backed(seat, walls) or not any(_faces(seat, t) for t in tables)
        ):
            seat.piece.sure, seat.piece.why = False, CHAIR_DOUBT
    return [*out, *(s.piece for s in seats), *_plants(drawing, plan)]


def _only_number(piece: Piece) -> bool:
    return bool(piece.clues) and all(number_text(clue) for clue in piece.clues)


def _backed(seat: Seat, walls: BaseGeometry) -> bool:
    """¿Tiene el respaldo contra un muro?"""
    if seat.front is None:
        return False
    (x, y), (fx, fy), half = seat.piece.center, seat.front, seat.piece.d / 2
    return bool(Dot(x - fx * half, y - fy * half).distance(walls) <= AGAINST_MM)


def _long_tables(drawing: Drawing, seats: Sequence[Seat]) -> list[Piece]:
    """Una mesa más larga que lo que admite una pieza: va en tramos iguales."""
    out: list[Piece] = []
    for shape in drawing.shapes:
        if len(shape.points) != 4 or shape.filled:
            continue
        table = Polygon(shape.points)
        if not table.is_valid or table.area < SIDE_MM[1] * 400.0:
            continue
        whole = as_piece(tight(table))
        if not (SIDE_MM[1] < whole.w <= 3 * SIDE_MM[1] and 400.0 <= whole.d <= 1600.0):
            continue
        if sum(_faces(seat, table) for seat in seats) < 4 or any(
            _covers(table, p.polygon) for p in out
        ):
            continue
        parts = math.ceil(whole.w / SIDE_MM[1])
        t = math.radians(whole.angle)
        for n in range(parts):
            along = whole.w * ((n + 0.5) / parts - 0.5)
            at = whole.center[0] + along * math.cos(t), whole.center[1] + along * math.sin(t)
            out.append(Piece(at, whole.w / parts, whole.d, whole.angle, TABLE, kind="furniture"))
    return out


def _covers(shape: Polygon, seat: Polygon) -> bool:
    return bool(shape.intersection(seat).area > 0.5 * seat.area)


def _faces(seat: Seat, table: Polygon) -> bool:
    if table.distance(seat.piece.polygon) > REACH_MM:
        return False
    if seat.front is None:
        return True
    x, y = seat.piece.center
    reach = seat.piece.d / 2 + REACH_MM
    ahead = LineString([(x, y), (x + seat.front[0] * reach, y + seat.front[1] * reach)])
    return bool(ahead.intersects(table))


# ---------- Sillas ----------


def _chairs(drawing: Drawing) -> list[Seat]:
    sides = [
        ln
        for ln in drawing.lines
        if SEAT_MM[0] <= ln.length <= SEAT_MM[1] and not ln.dashed and may_be_piece(ln.layer)
    ]
    if not sides:
        return []
    tree = STRtree([LineString([ln.a, ln.b]) for ln in sides])
    found = [
        seat
        for back in _curved_backs(drawing)
        if (seat := _straight(back, _touching(back.polygon.buffer(GAP_MM), sides, tree)))
    ]
    for shape in drawing.shapes:
        if len(shape.points) < 4 or shape.filled or not may_be_piece(shape.layer):
            continue
        xs, ys = [p[0] for p in shape.points], [p[1] for p in shape.points]
        across = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
        if not HUB_MM[0] <= across <= 1.1 * BACK_MM[0][1]:
            continue
        outline = MultiPoint(shape.points).convex_hull
        if not isinstance(outline, Polygon):
            continue
        part = as_piece(tight(outline))
        touching = _touching(outline.buffer(GAP_MM), sides, tree)
        seat = _straight(part, touching) or _office(part, outline, touching)
        if seat is not None:
            found.append(seat)
    return _once(found)


def _touching(near: Polygon, sides: Sequence[Line], tree: STRtree) -> list[Line]:
    return [sides[i] for i in tree.query(near) if near.intersects(tree.geometries[i])]


def _curved_backs(drawing: Drawing) -> list[Piece]:
    """Un respaldo curvo son dos arcos con el mismo centro, uno por fuera y otro por dentro."""
    (short, long), (_, thick) = BACK_MM
    arcs = [
        (a, math.dist(a.start, a.end))
        for a in drawing.arcs
        if 200.0 <= a.radius <= 700.0 and short <= math.dist(a.start, a.end) <= long
    ]
    out = []
    for outer, chord in arcs:
        for inner, _ in arcs:
            gap = outer.radius - inner.radius
            if not 15.0 <= gap <= thick or math.dist(outer.center, inner.center) > 30.0:
                continue
            if math.dist(outer.mid, inner.mid) > gap + 40.0:
                continue
            (ax, ay), (bx, by) = outer.start, outer.end
            center = (ax + bx) / 2, (ay + by) / 2
            angle = math.degrees(math.atan2(by - ay, bx - ax)) % 180
            out.append(Piece(center, chord, gap, angle))
            break
    return out


def _straight(back: Piece, near: Sequence[Line]) -> Seat | None:
    """Un respaldo delgado y, hacia un solo lado, los dos cantos del asiento."""
    (short, long), (thin, thick) = BACK_MM
    if not (short <= back.w <= long and thin <= back.d <= thick):
        return None
    t = math.radians(back.angle)
    ux, uy = math.cos(t), math.sin(t)
    x, y = back.center
    # Por lado del respaldo: hasta dónde llega el canto de cada extremo.
    depth = {(1, 1): 0.0, (1, -1): 0.0, (-1, 1): 0.0, (-1, -1): 0.0}
    for ln in near:
        ends = [
            ((p[0] - x) * ux + (p[1] - y) * uy, (p[1] - y) * ux - (p[0] - x) * uy)
            for p in (ln.a, ln.b)
        ]
        (a0, b0), (a1, b1) = sorted(ends, key=lambda e: abs(e[1]))
        if abs(a1 - a0) > 0.2 * ln.length or b0 * b1 < 0 or abs(b0) > back.d / 2 + GAP_MM:
            continue
        if abs(abs(a0) - back.w / 2) <= 0.14 * back.w:
            key = (1 if b1 > 0 else -1, 1 if a0 > 0 else -1)
            depth[key] = max(depth[key], abs(b1))
    front = [s for s in (1, -1) if min(depth[(s, 1)], depth[(s, -1)]) >= SEAT_MM[0]]
    if len(front) != 1:
        return None
    side = front[0]
    pair = depth[(side, 1)], depth[(side, -1)]
    if min(pair) < 0.7 * max(pair):
        return None
    deep = max(pair) + back.d / 2
    off = side * (deep / 2 - back.d / 2)
    center = x - off * uy, y + off * ux
    # El frente de una pieza mira hacia abajo con giro 0: el del asiento, hacia la mesa.
    angle = (back.angle + (0.0 if side > 0 else 180.0)) % 360
    piece = Piece(center, back.w, deep, angle, CHAIR, clues=[], kind="furniture")
    return Seat(piece, (-side * uy, side * ux))


def _office(hub: Piece, outline: Polygon, near: Sequence[Line]) -> Seat | None:
    """Una base chica y redonda de la que salen las patas en estrella."""
    if not (HUB_MM[0] <= hub.d and hub.w <= HUB_MM[1] and hub.w <= 1.25 * hub.d):
        return None
    if outline.area < 0.65 * hub.w * hub.d:
        return None
    x, y = hub.center
    ways: list[float] = []
    for ln in near:
        if not SPOKE_MM[0] <= ln.length <= SPOKE_MM[1]:
            continue
        a, b = sorted((ln.a, ln.b), key=lambda p: math.dist(p, hub.center))
        ux, uy = (b[0] - a[0]) / ln.length, (b[1] - a[1]) / ln.length
        off = abs((x - a[0]) * uy - (y - a[1]) * ux)
        if off > hub.w or math.dist(a, hub.center) > 1.6 * hub.w:
            continue
        way = math.degrees(math.atan2(b[1] - y, b[0] - x)) % 360
        if all(min(abs(way - w), 360 - abs(way - w)) > 30 for w in ways):
            ways.append(way)
    if len(ways) < 4:
        return None
    piece = Piece(hub.center, OFFICE_MM, OFFICE_MM, 0.0, OFFICE_CHAIR, kind="furniture", round=True)
    return Seat(piece, None)


def _once(seats: list[Seat]) -> list[Seat]:
    """Un símbolo trae el respaldo dibujado dos veces, por fuera y por dentro."""
    kept: list[Seat] = []
    for seat in sorted(seats, key=lambda s: -s.piece.w * s.piece.d):
        if all(math.dist(seat.piece.center, k.piece.center) > 0.4 * k.piece.w for k in kept):
            kept.append(seat)
    return kept


# ---------- Plantas ----------


def _plants(drawing: Drawing, plan: Polygon) -> list[Piece]:
    """Solo lo que el archivo trae en su capa de paisajismo: sus hojas sueltas, juntas."""
    parts = [
        LineString([ln.a, ln.b])
        for ln in drawing.lines
        if ln.length > 0 and layer_kind(ln.layer) == "plant"
    ]
    parts += [
        LineString([a.start, a.mid, a.end]) for a in drawing.arcs if layer_kind(a.layer) == "plant"
    ]
    if not parts:
        return []
    area = plan.buffer(100.0)
    joined = unary_union([p.buffer(LEAF_GAP_MM, quad_segs=1) for p in parts if area.covers(p)])
    groups = [
        box(x0 + LEAF_GAP_MM, y0 + LEAF_GAP_MM, x1 - LEAF_GAP_MM, y1 - LEAF_GAP_MM)
        for group in getattr(joined, "geoms", [joined])
        if not group.is_empty
        for x0, y0, x1, y1 in [group.bounds]
        if min(x1 - x0, y1 - y0) >= PLANT_MM[0] + 2 * LEAF_GAP_MM
    ]
    out = []
    for shape in _whole_bushes(groups):
        x0, y0, x1, y1 = shape.bounds
        if max(x1 - x0, y1 - y0) <= PLANT_MM[1]:
            center = shape.centroid.x, shape.centroid.y
            out.append(Piece(center, x1 - x0, y1 - y0, 0.0, PLANT, kind="plant", round=True))
    return out


def _whole_bushes(groups: list[Polygon]) -> list[Polygon]:
    """Un arbusto puede venir en dos partes que casi se tocan. Un árbol no se junta con nada."""
    rest = sorted(groups, key=lambda g: (g.area, g.bounds))
    tree = STRtree(rest)
    used: set[int] = set()
    out: list[Polygon] = []
    for number, shape in enumerate(rest):
        if number in used:
            continue
        near = [int(n) for n in tree.query(shape, predicate="dwithin", distance=60.0)]
        near = [n for n in near if n > number and n not in used]
        for n in sorted(near, key=lambda n: (shape.distance(rest[n]), n)):
            x0, y0, x1, y1 = shape.union(rest[n]).bounds
            if max(x1 - x0, y1 - y0) <= BUSH_MM:
                used.add(n)
                shape = box(x0, y0, x1, y1)
                break
        out.append(shape)
    return out
