"""Geometría de la propuesta de muros y vanos a partir de segmentos ya en milímetros.

Reglas (A6 / W31): un muro es un par de líneas casi paralelas separadas 80–400 mm y con solape de
al menos 300 mm. Pares del mismo muro se fusionan. Un hueco de 600–2000 mm entre tramos colineales
se propone como vano; uno mayor parte el muro; uno menor se considera continuidad. Las líneas de una
trama (pareja a igual distancia a cada lado) no son cara de muro."""

from __future__ import annotations

import math
from bisect import bisect_left, bisect_right
from collections import defaultdict
from collections.abc import Callable, Iterator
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
# Trama (achurado, piso, eje dentro del muro): pareja a cada lado a la misma distancia, ±5 %.
PATTERN_SPACING_TOL = 0.05
# Poda de pares: cota del giro de un segmento respecto del marco común (≤ 1,5°, se usa 2°) y
# holgura numérica. La poda nunca descarta un par que `_pair_wall` aceptaría.
_SIN_TILT = math.sin(math.radians(ANGLE_TOL_DEG))
_EPS_MM = 1.0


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


_Coords = tuple[float, float, float, float]  # x0, y0, x1, y1


def _angle(c: _Coords) -> float:
    """Ángulo de la recta en [0, 180), igual que `Seg.angle_deg`."""
    return math.degrees(math.atan2(c[3] - c[1], c[2] - c[0])) % 180.0


@dataclass(frozen=True)
class _Span:
    """Línea en el marco común de dos grupos de ángulo: rango de offset y de avance."""

    index: int
    off_lo: float
    off_hi: float
    along_lo: float
    along_hi: float


def _spans(lines: list[_Coords], indices: list[int], angle_deg: float) -> list[_Span]:
    a = math.radians(angle_deg)
    ux, uy = math.cos(a), math.sin(a)
    out: list[_Span] = []
    for i in indices:
        x0, y0, x1, y1 = lines[i]
        o0, o1 = y0 * ux - x0 * uy, y1 * ux - x1 * uy
        a0, a1 = x0 * ux + y0 * uy, x1 * ux + y1 * uy
        out.append(_Span(i, min(o0, o1), max(o0, o1), min(a0, a1), max(a0, a1)))
    return out


def _near_pairs(lines: list[_Coords], reach: float) -> Iterator[tuple[_Span, _Span]]:
    """Pares de líneas a ≤ ANGLE_TOL_DEG cuyos rangos de offset quedan a ≤ `reach` en el marco
    común; cada par una vez, con el índice menor primero. Se generan de a uno, sin armar la lista.

    Agrupa por ángulo entero y cruza cada grupo con él mismo y con los dos siguientes (±2°), en el
    marco del ángulo medio de los grupos cruzados: cada línea queda a ≤ 1,5° de él. Ordena por
    offset y recorre solo la ventana de `reach` más el rango de offset más ancho del grupo."""
    angles = [_angle(c) for c in lines]
    bins: dict[int, list[int]] = defaultdict(list)
    for i, angle in enumerate(angles):
        bins[_bin_key(angle)].append(i)
    for b, members in bins.items():
        for d in (0, 1, 2):
            others = bins.get((b + d) % 180)
            if not others:
                continue
            ref = b + (d + 1) / 2  # centro de [b, b + d + 1)
            left = _spans(lines, members, ref)
            right = sorted(left if d == 0 else _spans(lines, others, ref), key=lambda q: q.off_lo)
            keys = [q.off_lo for q in right]
            widest = max(q.off_hi - q.off_lo for q in right)
            for p in left:
                start = bisect_left(keys, p.off_lo - reach - widest)
                stop = bisect_right(keys, p.off_hi + reach)
                for k in range(start, stop):
                    q = right[k]
                    if d == 0 and q.index <= p.index:
                        continue
                    if max(p.off_lo, q.off_lo) - min(p.off_hi, q.off_hi) > reach:
                        continue
                    if _angle_diff(angles[p.index], angles[q.index]) <= ANGLE_TOL_DEG:
                        yield (p, q) if p.index < q.index else (q, p)


def _candidate_pairs(segs: list[Seg]) -> Iterator[tuple[int, int]]:
    """Pares (i, j), i < j, que pueden formar muro; el resto se descarta sin medir el espesor.

    - Offset: si los rangos quedan a `gap` de distancia, cada punto de una línea está al menos a
      `gap` de la otra (medido sobre su propia normal) y el espesor no baja de `gap`.
    - Avance: el giro de cada línea respecto del marco común mueve cada extremo a lo más
      sin(giro) · alto / 2, con `alto` el rango de offset de ambas. Si el solape en el marco común
      no llega a MIN_OVERLAP_MM − sin(giro) · alto, el solape real tampoco llega a MIN_OVERLAP_MM.
    """
    lines = [(s.x0, s.y0, s.x1, s.y1) for s in segs]
    for p, q in _near_pairs(lines, MAX_PAIR_MM + _EPS_MM):
        height = max(p.off_hi, q.off_hi) - min(p.off_lo, q.off_lo)
        overlap = min(p.along_hi, q.along_hi) - max(p.along_lo, q.along_lo)
        if max(overlap, 0.0) >= MIN_OVERLAP_MM - _SIN_TILT * height - _EPS_MM:
            yield p.index, q.index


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


@dataclass(frozen=True)
class WallSearch:
    """Muros candidatos. Solo los segmentos de al menos MIN_SEGMENT_MM entran en la búsqueda: los
    cortos (marcas, texto dibujado) no cuentan como parte de un muro ni como sueltos."""

    walls: list[Wall]
    paired: int  # segmentos que forman al menos un muro
    unpaired: int  # segmentos sin pareja (incluye los de una trama)
    pattern: int  # segmentos de una trama: no se usan como cara de muro


def wall_candidates(segs: list[Seg]) -> WallSearch:
    """Muros candidatos y cuántos segmentos formaron pareja."""
    long = [s for s in segs if s.length >= MIN_SEGMENT_MM]
    found: list[tuple[int, int, Wall]] = []
    for i, j in _candidate_pairs(long):
        w = _pair_wall(long[i], long[j]) or _pair_wall(long[j], long[i])
        if w is not None:
            found.append((i, j, w))
    # Orden de antes de indexar: por i, luego por grupo de ángulo de j (de −2° a +2°) y por j.
    # `_same_wall` no es simétrico y `_cluster` lo evalúa en el orden de la lista.
    bins = [_bin_key(s.angle_deg()) for s in long]
    found.sort(key=lambda f: (f[0], (bins[f[1]] - bins[f[0]] + 2) % 180, f[1]))
    pattern = _pattern_lines(long, found)
    kept = [w for i, j, w in found if i not in pattern and j not in pattern]
    paired = {k for i, j, _ in found if i not in pattern and j not in pattern for k in (i, j)}
    return WallSearch(
        walls=kept,
        paired=len(paired),
        unpaired=len(long) - len(paired),
        pattern=len(pattern),
    )


# (espesor, inicio, fin) de un muro candidato medido sobre una de sus dos líneas
_Partner = tuple[float, float, float]


def _pattern_lines(segs: list[Seg], found: list[tuple[int, int, Wall]]) -> set[int]:
    """Líneas de una trama: con pareja a cada lado, a la misma distancia (±5 %) y en el mismo tramo
    (solape ≥ MIN_OVERLAP_MM). Así se ve un achurado, una trama de piso o un eje dibujado dentro
    del muro. Esas líneas no son cara: de tres líneas a igual distancia queda un muro entre las
    exteriores si están a ≤ MAX_PAIR_MM; si no, ninguno."""
    sides: dict[int, tuple[list[_Partner], list[_Partner]]] = {}
    for i, j, w in found:
        for k in (i, j):
            s = segs[k]
            ux, uy = s.dx / s.length, s.dy / s.length
            mx, my = (w.x0 + w.x1) / 2 - s.x0, (w.y0 + w.y1) / 2 - s.y0
            a0 = (w.x0 - s.x0) * ux + (w.y0 - s.y0) * uy
            a1 = (w.x1 - s.x0) * ux + (w.y1 - s.y0) * uy
            below, above = sides.setdefault(k, ([], []))
            side = above if my * ux - mx * uy > 0 else below
            side.append((w.thickness, min(a0, a1), max(a0, a1)))
    return {k for k, (below, above) in sides.items() if _same_spacing(below, above)}


def _same_spacing(below: list[_Partner], above: list[_Partner]) -> bool:
    if not below or not above:
        return False
    above = sorted(above)
    keys = [t for t, _, _ in above]
    for t, lo, hi in below:
        start = bisect_left(keys, t * (1 - PATTERN_SPACING_TOL))
        stop = bisect_right(keys, t / (1 - PATTERN_SPACING_TOL))
        for k in range(start, stop):
            _, lo2, hi2 = above[k]
            if min(hi, hi2) - max(lo, lo2) >= MIN_OVERLAP_MM:
                return True
    return False


def _unit(w: Wall) -> tuple[float, float]:
    ln = w.length
    return (w.x1 - w.x0) / ln, (w.y1 - w.y0) / ln


def _same_wall(a: Wall, b: Wall) -> bool:
    """b es tramo del mismo muro que a (ángulo ya comparado): el punto medio de b queda a
    ≤ MERGE_OFFSET_MM + medio espesor del eje de a, y el hueco entre ambos es ≤ OPENING_MAX_MM
    (el vano se decide al fusionar tramos)."""
    ux, uy = _unit(a)
    nx, ny = -uy, ux
    mx, my = (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2
    off_mid = (mx - a.x0) * nx + (my - a.y0) * ny
    if abs(off_mid) > MERGE_OFFSET_MM + max(a.thickness, b.thickness) / 2:
        return False
    ba = [(p - a.x0) * ux + (q - a.y0) * uy for p, q in ((b.x0, b.y0), (b.x1, b.y1))]
    aa = [0.0, a.length]
    gap = max(min(ba), min(aa)) - min(max(ba), max(aa))
    return gap <= OPENING_MAX_MM


def _cluster(walls: list[Wall]) -> list[list[Wall]]:
    """Agrupa candidatos del mismo muro: ángulo similar, eje cercano y hueco ≤ 2000 mm.

    Solo compara candidatos cercanos por offset. Si b es tramo de a, el punto medio de b queda a
    lo más a (largo de a + hueco + medio largo de b) del inicio de a, y el giro respecto del marco
    común (≤ 1,5°) suma a lo más sin(giro) por esa distancia: `reach` acota todo eso."""
    parent = list(range(len(walls)))

    def find(k: int) -> int:
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k

    if walls:
        longest = max(w.length for w in walls)
        thickest = max(w.thickness for w in walls)
        reach = (
            MERGE_OFFSET_MM + thickest / 2 + _SIN_TILT * (2 * longest + OPENING_MAX_MM) + _EPS_MM
        )
        lines = [(w.x0, w.y0, w.x1, w.y1) for w in walls]
        for p, q in _near_pairs(lines, reach):
            if _same_wall(walls[p.index], walls[q.index]):
                parent[find(q.index)] = find(p.index)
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
