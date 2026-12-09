"""Geometría de la propuesta de muros y vanos a partir de segmentos ya en milímetros.

Reglas (A6 / W31): un muro es un par de líneas casi paralelas separadas 80–400 mm y con solape de
al menos 300 mm. Pares del mismo muro se fusionan. Un hueco de 600–2000 mm entre tramos colineales
se propone como vano; uno mayor parte el muro; uno menor se considera continuidad."""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from statistics import median

ANGLE_TOL_DEG = 2.0
MIN_SEGMENT_MM = 150.0
MIN_PAIR_MM = 80.0
MAX_PAIR_MM = 400.0
MIN_OVERLAP_MM = 300.0
MERGE_OFFSET_MM = 25.0
MERGE_GAP_MM = 20.0
OPENING_MIN_MM = 600.0
OPENING_MAX_MM = 2000.0
ROOM_MIN_AREA_MM2 = 1_000_000.0  # 1 m²
# Muebles dibujados como par de líneas (mostrador, estante): grueso, corto y sin ningún extremo
# apoyado en otro muro. Un muro real suele tener al menos un extremo en otro muro.
ATTACH_TOL_MM = 150.0
FURNITURE_MIN_THICKNESS_MM = 250.0
FURNITURE_MAX_LENGTH_MM = 2500.0


@dataclass(frozen=True)
class Seg:
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def dx(self) -> float:
        return self.x1 - self.x0

    @property
    def dy(self) -> float:
        return self.y1 - self.y0

    @property
    def length(self) -> float:
        return math.hypot(self.dx, self.dy)

    def angle_deg(self) -> float:
        """Ángulo de la recta en [0, 180): una recta no tiene sentido."""
        return math.degrees(math.atan2(self.dy, self.dx)) % 180.0


@dataclass(frozen=True)
class Wall:
    x0: float
    y0: float
    x1: float
    y1: float
    thickness: float

    @property
    def length(self) -> float:
        return math.hypot(self.x1 - self.x0, self.y1 - self.y0)


@dataclass
class WallPiece:
    """Muro final: eje entre dos puntos, espesor y vanos (offset desde el inicio, ancho en mm)."""

    start: tuple[float, float]
    end: tuple[float, float]
    thickness: float
    openings: list[tuple[float, float]] = field(default_factory=list)


def _angle_diff(a: float, b: float) -> float:
    d = abs(a - b) % 180.0
    return min(d, 180.0 - d)


def _bin_key(angle: float) -> int:
    return int(math.floor(angle))


def _candidate_pairs(segs: list[Seg]) -> list[tuple[int, int]]:
    """Pares (i, j) con ángulo similar. Agrupa por ángulo entero y compara vecinos de ±2°."""
    bins: dict[int, list[int]] = defaultdict(list)
    for i, s in enumerate(segs):
        bins[_bin_key(s.angle_deg())].append(i)
    pairs: list[tuple[int, int]] = []
    for i, s in enumerate(segs):
        a = s.angle_deg()
        b0 = _bin_key(a)
        for b in range(b0 - 2, b0 + 3):
            for j in bins.get(b % 180, ()):
                if j <= i:
                    continue
                if _angle_diff(a, segs[j].angle_deg()) <= ANGLE_TOL_DEG:
                    pairs.append((i, j))
    return pairs


def _pair_wall(s: Seg, t: Seg) -> Wall | None:
    """Muro entre dos líneas casi paralelas, o None si no cumplen espesor y solape."""
    length = s.length
    ux, uy = s.dx / length, s.dy / length
    if t.dx * ux + t.dy * uy < 0:  # orientar t igual que s
        t = Seg(t.x1, t.y1, t.x0, t.y0)
    nx, ny = -uy, ux

    def along(px: float, py: float) -> float:
        return (px - s.x0) * ux + (py - s.y0) * uy

    def offset(px: float, py: float) -> float:
        return (px - s.x0) * nx + (py - s.y0) * ny

    b0, b1 = along(t.x0, t.y0), along(t.x1, t.y1)
    o0, o1 = offset(t.x0, t.y0), offset(t.x1, t.y1)
    if b1 - b0 <= 0:
        return None
    lo, hi = max(0.0, b0), min(length, b1)
    if hi - lo < MIN_OVERLAP_MM:
        return None

    def off_at(a: float) -> float:
        return o0 + (o1 - o0) * (a - b0) / (b1 - b0)

    o_lo, o_hi = off_at(lo), off_at(hi)
    thickness = (abs(o_lo) + abs(o_hi)) / 2.0
    if not MIN_PAIR_MM <= thickness <= MAX_PAIR_MM:
        return None
    # Eje: a mitad de camino entre la línea s (offset 0) y la línea t.
    p0 = (s.x0 + ux * lo + nx * o_lo / 2, s.y0 + uy * lo + ny * o_lo / 2)
    p1 = (s.x0 + ux * hi + nx * o_hi / 2, s.y0 + uy * hi + ny * o_hi / 2)
    return Wall(p0[0], p0[1], p1[0], p1[1], thickness)


def wall_candidates(segs: list[Seg]) -> tuple[list[Wall], int]:
    """Muros candidatos y número de segmentos que no formaron ningún par."""
    long = [s for s in segs if s.length >= MIN_SEGMENT_MM]
    paired: set[int] = set()
    walls: list[Wall] = []
    for i, j in _candidate_pairs(long):
        w = _pair_wall(long[i], long[j]) or _pair_wall(long[j], long[i])
        if w is not None:
            walls.append(w)
            paired.add(i)
            paired.add(j)
    return walls, len(long) - len(paired)


def _unit(w: Wall) -> tuple[float, float]:
    ln = w.length
    return (w.x1 - w.x0) / ln, (w.y1 - w.y0) / ln


def _cluster(walls: list[Wall]) -> list[list[Wall]]:
    """Agrupa candidatos del mismo muro: ángulo similar, eje a <25 mm y hueco ≤ 2000 mm."""
    parent = list(range(len(walls)))

    def find(k: int) -> int:
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    bins: dict[int, list[int]] = defaultdict(list)
    for i, w in enumerate(walls):
        ang = math.degrees(math.atan2(w.y1 - w.y0, w.x1 - w.x0)) % 180.0
        bins[_bin_key(ang)].append(i)
    for i, a in enumerate(walls):
        ang_a = math.degrees(math.atan2(a.y1 - a.y0, a.x1 - a.x0)) % 180.0
        ux, uy = _unit(a)
        nx, ny = -uy, ux
        for b_key in range(_bin_key(ang_a) - 2, _bin_key(ang_a) + 3):
            for j in bins.get(b_key % 180, ()):
                if j <= i:
                    continue
                b = walls[j]
                ang_b = math.degrees(math.atan2(b.y1 - b.y0, b.x1 - b.x0)) % 180.0
                if _angle_diff(ang_a, ang_b) > ANGLE_TOL_DEG:
                    continue
                mx, my = (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2
                off_mid = (mx - a.x0) * nx + (my - a.y0) * ny
                if abs(off_mid) > MERGE_OFFSET_MM + max(a.thickness, b.thickness) / 2:
                    continue
                ba = [(p - a.x0) * ux + (q - a.y0) * uy for p, q in ((b.x0, b.y0), (b.x1, b.y1))]
                aa = [0.0, a.length]
                gap = max(min(ba), min(aa)) - min(max(ba), max(aa))
                # Hueco ≤ OPENING_MAX: mismo muro (el hueco se decide al fusionar tramos).
                if gap <= OPENING_MAX_MM:
                    parent[find(j)] = find(i)
    groups: dict[int, list[Wall]] = defaultdict(list)
    for i, w in enumerate(walls):
        groups[find(i)].append(w)
    return list(groups.values())


def merge_walls(walls: list[Wall]) -> list[WallPiece]:
    """Fusiona candidatos en muros finales. Los vanos se expresan como offset desde el inicio."""
    out: list[WallPiece] = []
    for cluster in _cluster(walls):
        out.extend(_merge_cluster(cluster))
    return out


def _merge_cluster(cluster: list[Wall]) -> list[WallPiece]:
    """Tramos de un mismo muro con sus vanos (offset desde el inicio del tramo)."""
    ref = max(cluster, key=lambda w: w.length)
    ux, uy = _unit(ref)
    ox, oy = ref.x0, ref.y0
    spans: list[tuple[float, float]] = []
    for w in cluster:
        a0 = (w.x0 - ox) * ux + (w.y0 - oy) * uy
        a1 = (w.x1 - ox) * ux + (w.y1 - oy) * uy
        spans.append((min(a0, a1), max(a0, a1)))
    spans.sort()
    pieces: list[list[float]] = []
    for lo, hi in spans:
        if pieces and lo - pieces[-1][1] <= MERGE_GAP_MM:
            pieces[-1][1] = max(pieces[-1][1], hi)
        else:
            pieces.append([lo, hi])
    nx, ny = -uy, ux
    offset = median(((w.x0 + w.x1) / 2 - ox) * nx + ((w.y0 + w.y1) / 2 - oy) * ny for w in cluster)
    thickness = median(w.thickness for w in cluster)

    def point(a: float) -> tuple[float, float]:
        return (ox + ux * a + nx * offset, oy + uy * a + ny * offset)

    groups: list[WallPiece] = []
    start = pieces[0][0]
    current_lo = start
    openings: list[tuple[float, float]] = []
    last_hi = pieces[0][1]
    for k in range(1, len(pieces)):
        gap = pieces[k][0] - last_hi
        if gap > OPENING_MAX_MM:
            groups.append(_piece(point, current_lo, last_hi, thickness, openings))
            current_lo, openings = pieces[k][0], []
        elif OPENING_MIN_MM <= gap:
            openings.append((last_hi - current_lo, gap))
        last_hi = pieces[k][1]
    groups.append(_piece(point, current_lo, last_hi, thickness, openings))
    return groups


def _piece(
    point: Callable[[float], tuple[float, float]],
    lo: float,
    hi: float,
    thickness: float,
    openings: list[tuple[float, float]],
) -> WallPiece:
    return WallPiece(start=point(lo), end=point(hi), thickness=thickness, openings=list(openings))


def rooms_from_walls(pieces: list[WallPiece]) -> list[list[tuple[float, float]]]:
    """Recintos: huecos cerrados entre los muros (cada eje engrosado a su espesor). Un vano no abre
    el recinto: la puerta cuenta como cerramiento. Devuelve polígonos en mm."""
    from shapely.geometry import LineString, Polygon
    from shapely.ops import unary_union

    bodies = []
    for p in pieces:
        if p.start == p.end:
            continue
        bodies.append(LineString([p.start, p.end]).buffer(p.thickness / 2, cap_style=2))
    if not bodies:
        return []
    union = unary_union(bodies)
    geoms = list(union.geoms) if hasattr(union, "geoms") else [union]
    rooms: list[list[tuple[float, float]]] = []
    for geom in geoms:
        for ring in geom.interiors:
            face = Polygon(ring)
            if face.area >= ROOM_MIN_AREA_MM2:
                rooms.append([(float(x), float(y)) for x, y in face.exterior.coords[:-1]])
    return rooms


def _point_segment_distance(
    p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]
) -> float:
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    t = 0.0 if denom == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / denom))
    return math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy))


def _has_attached_end(piece: WallPiece, others: list[WallPiece]) -> bool:
    for end in (piece.start, piece.end):
        for other in others:
            if other is piece:
                continue
            reach = ATTACH_TOL_MM + other.thickness / 2
            if _point_segment_distance(end, other.start, other.end) <= reach:
                return True
    return False


def split_furniture(pieces: list[WallPiece]) -> tuple[list[WallPiece], list[WallPiece]]:
    """Separa muros reales de muebles con forma de muro: grueso (≥250 mm), corto (≤2500 mm) y sin
    ningún extremo apoyado en otro muro. Un muro real simple (150 mm, o grueso unido a otro muro)
    se conserva. Devuelve (muros, sospechosos de mueble); los sospechosos no se proponen."""
    walls: list[WallPiece] = []
    suspects: list[WallPiece] = []
    for piece in pieces:
        length = math.dist(piece.start, piece.end)
        looks_like_furniture = (
            piece.thickness >= FURNITURE_MIN_THICKNESS_MM
            and length <= FURNITURE_MAX_LENGTH_MM
            and not _has_attached_end(piece, pieces)
        )
        (suspects if looks_like_furniture else walls).append(piece)
    return walls, suspects
