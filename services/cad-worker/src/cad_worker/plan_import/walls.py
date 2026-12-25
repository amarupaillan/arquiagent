"""Muros, puertas, ventanas y pasos a partir de las líneas, ya en milímetros.

Un muro son dos líneas paralelas. Como en un plano hay muchas otras líneas paralelas (repisas,
mesones, cerámicas), mandan tres reglas: una línea es cara de un solo muro, los espesores que más se
repiten van primero, y lo que se repite a distancia pareja es una trama."""

from __future__ import annotations

import math
from bisect import bisect_left
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace

from cad_worker.plan_import.model import Arc, Line, Point

THICKNESS_MM = (45.0, 420.0)
SOLID_MM = 620.0  # uno pintado se ve entero: ahí cabe un muro de contención de 50 o 60 cm
MIN_RUN_MM = 90.0
MIN_OVERLAP_MM = 80.0
MIN_WALL_MM = 250.0
JOIN_GAP_MM = 60.0
OPENING_MM = (300.0, 6000.0)
PLAIN_GAP_MM = 1800.0  # un corte sin nada adentro más ancho que esto separa dos muros
LEAF_MM = (400.0, 1500.0)
SMALL_LEAF_MM = 200.0  # la hoja chica de una puerta desigual, si se ve dibujada
PATTERN_COUNT = 5
PANES_MM = 3000.0  # con tanto vidrio en su capa, lo demás no es una ventana
RAIL_COUNT = 4  # el riel para deslizar bandejas: cuatro líneas a la misma distancia, muy juntas
RAIL_MM = 110.0
HATCH_COUNT = 12  # líneas inclinadas, cortas y paralelas: con tantas, es el achurado de un corte
HATCH_LENGTH_MM = 900.0
Vec = tuple[float, float]


@dataclass(slots=True)
class Opening:
    lo: float  # a lo largo del muro, desde `a`
    hi: float
    kind: str  # door | window | pass
    swing: str = ""
    hinge: str = ""
    leaf: str = ""  # sliding: corredera; vacío es batiente
    sure: bool = True
    why: str = ""


@dataclass(slots=True)
class Wall:
    """Eje, espesor y vanos. `u` es la dirección; `lo` y `hi`, dónde parte y termina sobre ella."""

    u: Vec
    offset: float
    thickness: float
    lo: float
    hi: float
    openings: list[Opening] = field(default_factory=list)
    joined: list[bool] = field(default_factory=lambda: [False, False])
    why: str = ""  # si no está dibujado como muro, de dónde se dedujo: queda por revisar

    @property
    def n(self) -> Vec:
        return -self.u[1], self.u[0]

    def point(self, along: float, across: float = 0.0) -> Point:
        n, o = self.n, self.offset + across
        return self.u[0] * along + n[0] * o, self.u[1] * along + n[1] * o

    def local(self, p: Point) -> Point:
        """(a lo largo, distancia al eje)."""
        n = self.n
        return p[0] * self.u[0] + p[1] * self.u[1], p[0] * n[0] + p[1] * n[1] - self.offset

    @property
    def a(self) -> Point:
        return self.point(self.lo)

    @property
    def b(self) -> Point:
        return self.point(self.hi)

    @property
    def length(self) -> float:
        return self.hi - self.lo


@dataclass(slots=True)
class _Face:
    """Una recta del dibujo con los tramos en que está dibujada."""

    offset: float
    runs: list[tuple[float, float]]

    @property
    def total(self) -> float:
        return sum(hi - lo for lo, hi in self.runs)


@dataclass(slots=True)
class _Group:
    """Rectas paralelas, ordenadas por distancia al origen."""

    u: Vec
    faces: list[_Face]


def _merge(runs: Iterable[tuple[float, float]], gap: float) -> list[tuple[float, float]]:
    out: list[tuple[float, float]] = []
    for lo, hi in sorted(runs):
        if out and lo - out[-1][1] <= gap:
            out[-1] = (out[-1][0], max(out[-1][1], hi))
        else:
            out.append((lo, hi))
    return out


def _groups(lines: Sequence[Line], tol: float) -> list[_Group]:
    """Junta las líneas por dirección y, en cada una, las que están sobre la misma recta."""
    angled = sorted(
        (math.degrees(math.atan2(ln.b[1] - ln.a[1], ln.b[0] - ln.a[0])) % 180.0, k)
        for k, ln in enumerate(lines)
        if ln.length >= 25.0
    )
    buckets: dict[float, list[Line]] = defaultdict(list)
    rest: list[tuple[float, Line]] = []
    for angle, k in angled:
        ln = lines[k]
        square = next((q for q in (0.0, 90.0, 180.0) if abs(angle - q) <= 0.6), None)
        if square is not None:
            buckets[square % 180.0].append(ln)
        else:
            rest.append((angle, ln))
    cluster: list[tuple[float, Line]] = []
    for item in [*rest, (999.0, None)]:
        if cluster and (item[1] is None or item[0] - cluster[-1][0] > 0.4):
            hatch = _hatch([ln for _, ln in cluster])
            cluster = [c for k, c in enumerate(cluster) if k not in hatch]
            weight = sum(ln.length for _, ln in cluster)
            if weight >= 600.0:
                mean = sum(a * ln.length for a, ln in cluster) / weight
                buckets[mean].extend(ln for _, ln in cluster)
            cluster = []
        if item[1] is not None:
            cluster.append((item[0], item[1]))
    return [
        _Group(u, faces)
        for angle, members in sorted(buckets.items())
        if (faces := _faces(members, u := _direction(angle), tol))
    ]


def _hatch(lines: Sequence[Line]) -> set[int]:
    """Las del achurado de un corte: cortas, paralelas y juntas. Repartidas por la hoja son
    las caras de muros diagonales."""
    cells: dict[tuple[int, int], list[int]] = defaultdict(list)
    for k, ln in enumerate(lines):
        if ln.length <= HATCH_LENGTH_MM:
            x, y = (ln.a[0] + ln.b[0]) / 2, (ln.a[1] + ln.b[1]) / 2
            cells[int(x // HATCH_LENGTH_MM), int(y // HATCH_LENGTH_MM)].append(k)
    out: set[int] = set()
    for (cx, cy), own in cells.items():
        around = [
            k for i in (-1, 0, 1) for j in (-1, 0, 1) for k in cells.get((cx + i, cy + j), ())
        ]
        if len(around) >= HATCH_COUNT:
            out.update(own)
    return out


def _direction(angle: float) -> Vec:
    if angle in (0.0, 90.0):
        return (1.0, 0.0) if angle == 0.0 else (0.0, 1.0)
    return math.cos(math.radians(angle)), math.sin(math.radians(angle))


def _faces(lines: Sequence[Line], u: Vec, tol: float) -> list[_Face]:
    rows = []
    for ln in lines:
        s0, s1 = ln.a[0] * u[0] + ln.a[1] * u[1], ln.b[0] * u[0] + ln.b[1] * u[1]
        o0, o1 = ln.a[1] * u[0] - ln.a[0] * u[1], ln.b[1] * u[0] - ln.b[0] * u[1]
        rows.append(((o0 + o1) / 2, min(s0, s1), max(s0, s1)))
    rows.sort()
    out: list[_Face] = []
    group: list[tuple[float, float, float]] = []
    for row in [*rows, (math.inf, 0.0, 0.0)]:
        if group and row[0] - group[0][0] > tol:
            weight = sum(hi - lo for _, lo, hi in group)
            offset = sum(o * (hi - lo) for o, lo, hi in group) / max(weight, 1e-9)
            runs = [r for r in _merge(((lo, hi) for _, lo, hi in group), 6.0) if r[1] - r[0] >= 25]
            runs = _without_dashes(group, runs)
            if runs:
                out.append(_Face(offset, runs))
            group = []
        group.append(row)
    return out


def _without_dashes(
    group: Sequence[tuple[float, float, float]], runs: list[tuple[float, float]]
) -> list[tuple[float, float]]:
    """Saca un eje o una proyección que el CAD exportó trazo por trazo: muchos cortes chicos e
    iguales. Lo largo que haya en la misma recta se queda."""
    dashes = _merge(((lo, hi) for _, lo, hi in group), 0.5)
    if len(dashes) < 6:
        return runs
    gaps = sorted(b[0] - a[1] for a, b in zip(dashes, dashes[1:], strict=False))
    usual = gaps[len(gaps) // 2]
    alike = sum(abs(g - usual) <= max(2.0, 0.15 * usual) for g in gaps)
    if not 8.0 <= usual <= 400.0 or alike < 0.6 * len(gaps):
        return runs
    lengths = sorted(hi - lo for lo, hi in dashes)
    if usual < 0.04 * lengths[len(lengths) // 2]:
        return runs  # tramos largos casi pegados: un muro dibujado por partes, no una segmentada
    top = max(4 * lengths[len(lengths) // 2], 6 * usual)
    return [r for r in runs if r[1] - r[0] > top]


def _overlap(p: _Face, q: _Face) -> list[tuple[float, float]]:
    out, i, j = [], 0, 0
    while i < len(p.runs) and j < len(q.runs):
        lo, hi = max(p.runs[i][0], q.runs[j][0]), min(p.runs[i][1], q.runs[j][1])
        if hi - lo >= MIN_OVERLAP_MM:
            out.append((lo, hi))
        if p.runs[i][1] < q.runs[j][1]:
            i += 1
        else:
            j += 1
    return out


def _without_pattern(group: _Group) -> _Group:
    """Saca las rectas de una trama: cinco o más seguidas a la misma distancia."""
    faces = group.faces
    offsets = [f.offset for f in faces]
    dropped: set[int] = set()
    for i in range(len(faces)):
        for j in range(i + 1, len(faces)):
            step = offsets[j] - offsets[i]
            if step > 1100.0:
                break
            if step < 12.0:
                continue
            chain = [i, j]
            while True:
                want = offsets[chain[-1]] + step
                slack = max(1.5, 0.01 * step)
                k = bisect_left(offsets, want - slack)
                if k >= len(offsets) or offsets[k] > want + slack or k <= chain[-1]:
                    break
                chain.append(k)
            enough = RAIL_COUNT if step <= RAIL_MM else PATTERN_COUNT
            if len(chain) >= enough and _shared(faces, chain):
                dropped.update(chain)
    return _Group(group.u, [f for k, f in enumerate(faces) if k not in dropped])


def _shared(faces: list[_Face], chain: list[int]) -> bool:
    """¿Las rectas van una al lado de la otra y con largos parecidos?"""
    lo = max(faces[k].runs[0][0] for k in chain)
    hi = min(faces[k].runs[-1][1] for k in chain)
    longest = max(faces[k].runs[-1][1] - faces[k].runs[0][0] for k in chain)
    return hi - lo > 0.5 * longest


@dataclass(frozen=True, slots=True)
class _Pair:
    i: int
    j: int
    thickness: float
    spans: tuple[tuple[float, float], ...]


def find_walls(
    lines: Sequence[Line],
    arcs: Sequence[Arc],
    tol: float,
    inner: Sequence[Line] = (),
    thickest: float = THICKNESS_MM[1],
    *,
    lined: bool = False,
    panes: Sequence[Line] = (),
) -> list[Wall]:
    """`lines`: las que pueden ser cara de muro. `inner`: las que además pueden ser vidrio. `lined`:
    el archivo dice cuáles son los muros, así que uno y su forro pueden compartir una cara. `panes`:
    las que el archivo dice que son de ventanas."""
    arcs = [part for arc in arcs for part in halves(arc)]
    groups = [_without_pattern(g) for g in _groups(lines, tol)]
    pairs = [(g, _pairs(g, thickest)) for g in groups]
    popular = _popularity([p for _, found in pairs for p in found], tol)
    details = _groups([*lines, *inner], tol)
    glass = _groups(panes, tol) if sum(ln.length for ln in panes) >= PANES_MM else details
    walls: list[Wall] = []
    for group, found in pairs:
        bands = _choose(group, found, popular, lined)
        walls.extend(_chain(bands, group, details, glass, arcs, tol))
    walls = _doors_at_corners(walls, arcs)
    join(walls)
    kept = _drop_odd(walls, popular)
    if len(kept) < len(walls):
        walls = kept
        for wall in walls:
            wall.joined = [False, False]
        join(walls)
    if thickest <= THICKNESS_MM[1]:
        # Pintado, no hay duda: no es una línea de cota, aunque termine en un pilar.
        _trim(walls, details)
    walls = [w for w in walls if w.length >= 1.0]
    for wall in walls:
        _windows(wall, glass)
        _loose_doors(wall, arcs)
        if glass is not details:
            _curtains(wall, glass)
    return walls


def _pairs(group: _Group, thickest: float) -> list[_Pair]:
    out = []
    faces = group.faces
    for i, p in enumerate(faces):
        for j in range(i + 1, len(faces)):
            d = faces[j].offset - p.offset
            if d > thickest:
                break
            if d < THICKNESS_MM[0]:
                continue
            spans = _overlap(p, faces[j])
            if spans:
                out.append(_Pair(i, j, d, tuple(spans)))
    return out


def _popularity(pairs: Sequence[_Pair], tol: float) -> dict[int, float]:
    """Metros de muro que habría con cada espesor. Un mismo largo cuenta hasta 6 m por par: una
    repisa larga no puede ganarle a muchos muros."""
    weight: dict[int, float] = defaultdict(float)
    for pair in pairs:
        length = min(6000.0, sum(hi - lo for lo, hi in pair.spans))
        weight[round(pair.thickness)] += length
    reach = max(3, round(tol))
    return {t: sum(weight.get(t + k, 0.0) for k in range(-reach, reach + 1)) for t in list(weight)}


def _choose(
    group: _Group, pairs: Sequence[_Pair], popular: dict[int, float], lined: bool
) -> list[Wall]:
    """Reparte las líneas entre los muros: cada tramo de línea es cara de uno solo. Con `lined`, dos
    muros pegados comparten la de en medio; el hueco entre dos muros no es otro."""
    used: dict[int, list[tuple[float, float]]] = defaultdict(list)
    bands: list[Wall] = []

    def rank(pair: _Pair) -> tuple[float, float]:
        length = sum(hi - lo for lo, hi in pair.spans)
        # Entre dos espesores igual de comunes, el más delgado: el otro abarca dos cosas.
        return -popular[round(pair.thickness)] / (1 + pair.thickness / 600), -length

    top = max(popular.values(), default=0.0)
    for pair in sorted(pairs, key=rank):
        if popular[round(pair.thickness)] < min(1200.0, 0.1 * top):
            continue
        lo_off, hi_off = group.faces[pair.i].offset, group.faces[pair.j].offset
        for span in pair.spans:
            taken = used[pair.i] + used[pair.j]
            if lined:
                taken = _both(used[pair.i], used[pair.j])
            free = _subtract([span], taken)
            free = _subtract(
                free,
                [
                    (b.lo, b.hi)
                    for b in bands
                    if min(hi_off, b.offset + b.thickness / 2)
                    - max(lo_off, b.offset - b.thickness / 2)
                    > 5.0
                ],
            )
            for lo, hi in free:
                if hi - lo < MIN_OVERLAP_MM:
                    continue
                bands.append(Wall(group.u, (lo_off + hi_off) / 2, pair.thickness, lo, hi))
                used[pair.i].append((lo, hi))
                used[pair.j].append((lo, hi))
    return bands


def _both(
    p: Sequence[tuple[float, float]], q: Sequence[tuple[float, float]]
) -> list[tuple[float, float]]:
    return [(lo, hi) for a in p for b in q if (hi := min(a[1], b[1])) - (lo := max(a[0], b[0])) > 1]


def _subtract(
    spans: Sequence[tuple[float, float]], taken: Sequence[tuple[float, float]]
) -> list[tuple[float, float]]:
    out = list(spans)
    for a, b in taken:
        rest = []
        for lo, hi in out:
            if b <= lo or a >= hi:
                rest.append((lo, hi))
                continue
            if a - lo > 1:
                rest.append((lo, a))
            if hi - b > 1:
                rest.append((b, hi))
        out = rest
    return out


# ---------- Tramos en línea: vanos y cruces ----------


def _chain(
    bands: list[Wall],
    group: _Group,
    details: list[_Group],
    glass: list[_Group],
    arcs: Sequence[Arc],
    tol: float,
) -> list[Wall]:
    """Une los tramos de un mismo muro y decide qué es cada corte."""
    rows: list[list[Wall]] = []
    for band in sorted(bands, key=lambda w: -w.length):
        row = next(
            (
                r
                for r in rows
                if abs(r[0].offset - band.offset) <= max(10.0, 2 * tol)
                and abs(r[0].thickness - band.thickness) <= max(12.0, 2 * tol)
            ),
            None,
        )
        if row is None:
            rows.append([band])
        else:
            row.append(band)
    out: list[Wall] = []
    for row in rows:
        row.sort(key=lambda w: w.lo)
        current = row[0]
        for nxt in row[1:]:
            opening = _gap(current, nxt, group, details, glass, arcs)
            if opening is None:
                out.append(current)
                current = nxt
                continue
            total = current.length + nxt.length
            current = Wall(
                current.u,
                (current.offset * current.length + nxt.offset * nxt.length) / total,
                (current.thickness * current.length + nxt.thickness * nxt.length) / total,
                current.lo,
                max(current.hi, nxt.hi),
                [
                    *current.openings,
                    *nxt.openings,
                    *([opening] if opening.kind else _bare(current, opening, glass)),
                ],
            )
        out.append(current)
    return out


def _gap(
    left: Wall,
    right: Wall,
    group: _Group,
    details: list[_Group],
    glass: list[_Group],
    arcs: Sequence[Arc],
) -> Opening | None:
    """Qué hay entre dos tramos: un vano, un cruce (`kind` vacío) o nada (None: son dos muros)."""
    lo, hi = left.hi, right.lo
    width = hi - lo
    if width <= JOIN_GAP_MM:
        return Opening(lo, hi, "")
    door = _door_in(left, lo, hi, arcs)
    if door is not None:
        return door
    middle = Wall(left.u, left.offset, left.thickness, lo, hi)
    if width >= OPENING_MM[0]:
        panes = _merge(_inner_runs(middle, glass, 280.0), 10.0)
        if width <= OPENING_MM[1] and any(b - a >= 0.7 * width for a, b in panes):
            return Opening(lo, hi, "window")
        if sum(b - a for a, b in panes) >= 0.6 * width:
            return Opening(lo, hi, "")  # varias, con un muro o un pilar entre medio
    faces = [
        any(
            abs(f.offset - (left.offset + side * left.thickness / 2)) <= 6.0
            and any(r[0] <= lo + 15 and r[1] >= hi - 15 for r in f.runs)
            for f in group.faces
        )
        for side in (-1, 1)
    ]
    closed = [_jamb(middle, at, details) for at in (lo, hi)]
    if any(faces) and width <= 1000.0:
        return Opening(lo, hi, "")  # le llega otro muro por un lado
    if not all(closed) and width <= THICKNESS_MM[1] + 20:
        return Opening(lo, hi, "")  # lo cruza otro muro
    if width < OPENING_MM[0]:
        return Opening(lo, hi, "")
    if width <= (2600.0 if all(closed) else PLAIN_GAP_MM):
        return Opening(
            lo,
            hi,
            "pass",
            sure=False,
            why=OPEN_CUT,
        )
    return None


OPEN_CUT = "Hay un corte en el muro, pero no se ve puerta ni ventana."
BARE_MM = 1000.0  # más que un pilar


def _bare(wall: Wall, gap: Opening, glass: list[_Group]) -> list[Opening]:
    """En un corte largo que se cerró por su ventanal, lo que no tiene vidrio no es muro."""
    if gap.hi - gap.lo <= OPENING_MM[1]:
        return []
    middle = Wall(wall.u, wall.offset, wall.thickness, gap.lo, gap.hi)
    panes = _merge(_inner_runs(middle, glass, 280.0), 10.0)
    return [
        Opening(lo, hi, "pass", sure=False, why=OPEN_CUT)
        for lo, hi in _subtract([(gap.lo, gap.hi)], panes)
        if BARE_MM <= hi - lo <= OPENING_MM[1]
    ]


def _jamb(wall: Wall, at: float, details: list[_Group]) -> bool:
    """¿Hay una línea que cierra el muro en `at`?"""
    for group in details:
        if abs(group.u[0] * wall.u[0] + group.u[1] * wall.u[1]) > 0.05:
            continue
        for face in group.faces:
            for lo, hi in face.runs:
                if not 0.7 * wall.thickness <= hi - lo <= 2.0 * wall.thickness:
                    continue
                mid = (lo + hi) / 2
                n = (-group.u[1], group.u[0])
                p = (
                    group.u[0] * mid + n[0] * face.offset,
                    group.u[1] * mid + n[1] * face.offset,
                )
                along, off = wall.local(p)
                if abs(along - at) <= 25.0 and abs(off) <= 0.4 * wall.thickness:
                    return True
    return False


def _inner_runs(wall: Wall, details: list[_Group], shortest: float) -> list[tuple[float, float]]:
    """Líneas dibujadas dentro del muro, a lo largo: el vidrio de una ventana."""
    margin = max(4.0, 0.08 * wall.thickness)
    runs: list[tuple[float, float]] = []
    for group in details:
        cos = group.u[0] * wall.u[0] + group.u[1] * wall.u[1]
        if abs(cos) < math.cos(math.radians(0.5)):
            continue
        for face in group.faces:
            along, off = wall.local((-group.u[1] * face.offset, group.u[0] * face.offset))
            if abs(off) > wall.thickness / 2 - margin:
                continue
            sign = 1 if cos > 0 else -1
            for r in face.runs:
                lo, hi = sorted((along + sign * r[0], along + sign * r[1]))
                if lo >= wall.lo - 30 and hi <= wall.hi + 30 and hi - lo >= shortest:
                    runs.append((lo, hi))
    return runs


def _windows(wall: Wall, details: list[_Group]) -> None:
    """Ventanas dibujadas sobre un muro continuo."""
    runs = _inner_runs(wall, details, 280.0)
    for lo, hi in _merge(runs, 10.0):
        width = hi - lo
        if width > min(OPENING_MM[1], 0.96 * wall.length) and wall.length > 1200:
            continue  # el eje del muro o una terminación
        if not OPENING_MM[0] <= width <= OPENING_MM[1]:
            continue
        if any(o.lo < hi - 20 and o.hi > lo + 20 for o in wall.openings):
            continue
        wall.openings.append(Opening(max(lo, wall.lo), min(hi, wall.hi), "window"))


def _curtains(wall: Wall, glass: list[_Group]) -> None:
    """Un ventanal más largo que un vano: va en paños iguales. `glass` es solo lo de su capa."""
    for lo, hi in _merge(_inner_runs(wall, glass, 280.0), 10.0):
        taken = any(o.lo < hi - 20 and o.hi > lo + 20 for o in wall.openings)
        if taken or hi - lo <= OPENING_MM[1]:
            continue
        wall.openings.extend(split_window(max(lo, wall.lo), min(hi, wall.hi)))


def split_window(lo: float, hi: float) -> list[Opening]:
    """Un vano tiene un ancho máximo: una fachada larga lleva varios."""
    count = math.ceil((hi - lo) / OPENING_MM[1])
    step = (hi - lo) / count
    return [Opening(lo + i * step, lo + (i + 1) * step, "window") for i in range(count)]


# ---------- Puertas ----------


def halves(arc: Arc) -> tuple[Arc, ...]:
    """Una puerta vaivén se dibuja con un solo arco de media vuelta: son dos hojas."""
    if not 150.0 <= arc.sweep_deg <= 200.0:
        return (arc,)

    def mid(p: Point, q: Point) -> Point:
        x, y = (p[0] + q[0]) / 2 - arc.center[0], (p[1] + q[1]) / 2 - arc.center[1]
        k = arc.radius / max(math.hypot(x, y), 1e-9)
        return arc.center[0] + x * k, arc.center[1] + y * k

    return (
        replace(arc, mid=mid(arc.start, arc.mid), end=arc.mid),
        replace(arc, start=arc.mid, mid=mid(arc.mid, arc.end)),
    )


def _is_leaf(arc: Arc) -> bool:
    if arc.opened:
        return True
    return LEAF_MM[0] <= arc.radius <= LEAF_MM[1] and 40.0 <= arc.sweep_deg <= 100.0


@dataclass(frozen=True, slots=True)
class _Leaf:
    hinge: float
    closed: float
    side: int  # hacia dónde abre, según la normal del muro
    arc: Arc


def leaves_on(wall: Wall, arcs: Sequence[Arc], slack: float = 70.0) -> list[_Leaf]:
    """Hojas con la bisagra y el cierre sobre este muro."""
    out = []
    reach = wall.thickness / 2 + slack
    for arc in arcs:
        if not _is_leaf(arc):
            continue
        hinge, off = wall.local(arc.center)
        if abs(off) > reach:
            continue
        ends = [wall.local(arc.start), wall.local(arc.end)]
        if not arc.opened:
            ends.sort(key=lambda p: abs(p[1]))
        elif arc.opened == "start":
            ends.reverse()
        shut, open_ = ends
        if abs(shut[1]) > reach or abs(open_[1]) < 0.5 * arc.radius:
            continue
        if abs(abs(shut[0] - hinge) - arc.radius) > 0.12 * arc.radius:
            continue
        out.append(_Leaf(hinge, shut[0], 1 if open_[1] > 0 else -1, arc))
    return out


def _door_in(wall: Wall, lo: float, hi: float, arcs: Sequence[Arc]) -> Opening | None:
    width = hi - lo
    if not OPENING_MM[0] <= width <= OPENING_MM[1]:
        return None
    slack = max(80.0, 0.12 * width)
    inside = [
        leaf
        for leaf in leaves_on(wall, arcs)
        if lo - slack <= min(leaf.hinge, leaf.closed) and max(leaf.hinge, leaf.closed) <= hi + slack
    ]
    covered = _merge([sorted_pair(f.hinge, f.closed) for f in inside], 150.0)
    if not covered or covered[0][1] - covered[0][0] < 0.6 * width:
        return None
    return door_of(lo, hi, inside)


def sorted_pair(a: float, b: float) -> tuple[float, float]:
    return (a, b) if a <= b else (b, a)


def door_of(lo: float, hi: float, leaves: Sequence[_Leaf]) -> Opening:
    side = "left" if sum(f.side for f in leaves) >= 0 else "right"
    middle = (lo + hi) / 2
    hinges = {"start" if f.hinge < middle else "end" for f in leaves}
    both_ways = len({f.side for f in leaves}) == 2
    if len(hinges) == 2 and max(abs(f.hinge - f.closed) for f in leaves) < 0.75 * (hi - lo):
        door = Opening(lo, hi, "door", "double")
        if side == "right":
            door.sure, door.why = False, "Puerta doble: revise hacia qué lado abre."
    else:
        door = Opening(lo, hi, "door", side, hinges.pop() if len(hinges) == 1 else "start")
    if both_ways:
        door.sure, door.why = False, "Puerta vaivén: quedó abriendo hacia un solo lado."
    return door


def _loose_doors(wall: Wall, arcs: Sequence[Arc]) -> None:
    """Puertas sobre un muro que se dibujó sin cortar."""
    leaves = [
        f
        for f in leaves_on(wall, arcs)
        if min(f.hinge, f.closed) >= wall.lo - 60 and max(f.hinge, f.closed) <= wall.hi + 60
    ]
    for lo, hi in _merge([sorted_pair(f.hinge, f.closed) for f in leaves], 60.0):
        inside = [
            f
            for f in leaves
            if min(f.hinge, f.closed) >= lo - 1 and max(f.hinge, f.closed) <= hi + 1
        ]
        if any(o.lo < hi - 20 and o.hi > lo + 20 for o in wall.openings):
            continue
        wall.openings.append(door_of(max(lo, wall.lo), min(hi, wall.hi), inside))


def is_placed(wall: Wall, leaf: _Leaf) -> bool:
    lo, hi = sorted_pair(leaf.hinge, leaf.closed)
    return any(
        o.kind == "door" and min(o.hi, hi) - max(o.lo, lo) >= 0.6 * (hi - lo) for o in wall.openings
    )


def _doors_at_corners(walls: list[Wall], arcs: Sequence[Arc]) -> list[Wall]:
    """Puerta pegada a la esquina: el muro termina donde ella empieza y se alarga hasta el otro."""
    # Abierta, la hoja también queda en línea con el muro de al lado: esa puerta ya tiene el suyo.
    placed = {
        id(leaf.arc) for wall in walls for leaf in leaves_on(wall, arcs) if is_placed(wall, leaf)
    }
    free = [arc for arc in arcs if id(arc) not in placed]
    for wall in walls:
        for leaf in leaves_on(wall, free):
            lo, hi = sorted_pair(leaf.hinge, leaf.closed)
            if any(o.lo < hi - 20 and o.hi > lo + 20 for o in wall.openings):
                continue
            if abs(lo - wall.hi) <= 80:
                lo, end = wall.hi, next_wall(wall, hi, walls, 1)
                hi = end if end is not None else hi
                wall.openings.append(door_of(lo, hi, [leaf]))
                wall.hi = hi
            elif abs(hi - wall.lo) <= 80:
                hi, end = wall.lo, next_wall(wall, lo, walls, -1)
                lo = end if end is not None else lo
                wall.openings.append(door_of(lo, hi, [leaf]))
                wall.lo = lo
    return walls


def next_wall(wall: Wall, at: float, walls: Sequence[Wall], way: int) -> float | None:
    """Cara del muro que cruza a menos de 200 mm del final de la puerta."""
    best: float | None = None
    for other in walls:
        cross = _crossing(wall, other)
        if cross is None:
            continue
        along, _ = cross
        face = along - way * other.thickness / 2
        if -80 <= way * (face - at) <= 200 and (best is None or abs(face - at) < abs(best - at)):
            best = face
    return best


# ---------- Encuentros ----------


def _crossing(wall: Wall, other: Wall) -> tuple[float, float] | None:
    """Dónde se cruzan los ejes, si `other` pasa por ahí: (sobre `wall`, sobre `other`)."""
    sin = wall.u[0] * other.u[1] - wall.u[1] * other.u[0]
    if abs(sin) < 0.17:
        return None
    p = wall.point(0.0)
    n = other.n
    gap = other.offset - (p[0] * n[0] + p[1] * n[1])
    along = gap / (wall.u[0] * n[0] + wall.u[1] * n[1])
    there = other.local(wall.point(along))[0]
    slack = (wall.thickness + other.thickness) / 2 / abs(sin) + 45.0
    if other.lo - slack <= there <= other.hi + slack:
        return along, there
    return None


def plans(walls: Sequence[Wall]) -> list[list[Wall]]:
    """Separa los dibujos de la hoja: cada grupo de muros que se tocan. El más grande va primero."""
    left = list(walls)
    out: list[list[Wall]] = []
    while left:
        group = [left.pop()]
        for wall in group:
            near = [w for w in left if _crossing(wall, w) and _crossing(w, wall)]
            left = [w for w in left if not any(w is n for n in near)]
            group.extend(near)
        out.append(group)
    out.sort(key=_size, reverse=True)
    return out


def _size(group: Sequence[Wall]) -> float:
    """Cuánto parece ser la planta: lo que abarca, y sus puertas y ventanas. Una viñeta tiene muchas
    líneas, pero ocupa poco."""
    xs = [p[0] for w in group for p in (w.a, w.b)]
    ys = [p[1] for w in group for p in (w.a, w.b)]
    area = (max(xs) - min(xs) + 500.0) * (max(ys) - min(ys) + 500.0)
    sure = sum(o.kind in ("door", "window") for w in group for o in w.openings)
    return area * (1 + 0.5 * min(sure, 4))


def join(walls: list[Wall]) -> None:
    """Lleva cada punta hasta el eje del muro que toca, para que las esquinas cierren."""
    moves: list[tuple[Wall, int, float]] = []
    for wall in walls:
        for end in (0, 1):
            at = wall.lo if end == 0 else wall.hi
            way = -1 if end == 0 else 1
            best: float | None = None
            for other in walls:
                if other is wall:
                    continue
                cross = _crossing(wall, other)
                if cross is None:
                    continue
                sin = abs(wall.u[0] * other.u[1] - wall.u[1] * other.u[0])
                reach = (other.thickness + wall.thickness) / 2 / sin + 40.0
                move = way * (cross[0] - at)
                if -reach <= move <= reach and (
                    best is None or abs(cross[0] - at) < abs(best - at)
                ):
                    best = cross[0]
            if best is not None:
                moves.append((wall, end, best))
    for wall, end, value in moves:
        if end == 0:
            wall.lo = value
        else:
            wall.hi = value
        wall.joined[end] = True


def _trim(walls: list[Wall], details: list[_Group]) -> None:
    """Una punta que sigue de largo más allá del último cruce y no está cerrada no es muro: es una
    línea de cota que venía en la misma recta."""
    for wall in walls:
        for end in (0, 1):
            if wall.joined[end]:
                continue
            at = wall.hi if end else wall.lo
            way = 1 if end else -1
            crossings = [
                cross[0]
                for other in walls
                if other is not wall and (cross := _crossing(wall, other)) is not None
            ]
            behind = [c for c in crossings if 0 < way * (at - c) <= 2500.0]
            if not behind or _jamb(wall, at, details):
                continue
            stop = max(behind) if end else min(behind)
            edge = sorted_pair(stop, at)
            if any(o.lo < edge[1] and o.hi > edge[0] for o in wall.openings):
                continue
            if end:
                wall.hi = stop
            else:
                wall.lo = stop
            wall.joined[end] = True


def _drop_odd(walls: list[Wall], popular: dict[int, float]) -> list[Wall]:
    """Saca lo corto de un espesor raro: una repisa o un equipo que quedó junto a un muro."""
    top = max(popular.values(), default=0.0)

    def fits(wall: Wall) -> bool:
        common = popular.get(round(wall.thickness), 0.0) >= 0.3 * top
        both = all(wall.joined)
        if wall.length < 1.0:
            return False
        if common:
            return wall.length >= 2 * wall.thickness or both or bool(wall.openings)
        return wall.length >= (1200.0 if both else 2500.0) or bool(wall.openings)

    return [w for w in walls if fits(w)]
