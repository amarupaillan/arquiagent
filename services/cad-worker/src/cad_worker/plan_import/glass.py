"""Mamparas y fachadas de vidrio: solo vienen en la capa de las ventanas, sin caras de muro."""

from __future__ import annotations

import math
from collections.abc import Sequence

from shapely import STRtree, unary_union
from shapely.geometry import LineString, Polygon

from cad_worker.plan_import.model import Line
from cad_worker.plan_import.walls import OPENING_MM, Opening, Wall

REACH_MM = 60.0  # la mitad de lo que separa dos vidrios, o un vidrio de su marco
THICK_MM = (30.0, 350.0)
SHORTEST_MM = 450.0
TOUCH_MM = 130.0
ALIKE_MM = 40.0


GUESSED = "Un tramo es de vidrio: lo deduje de las líneas de la ventana. Revise su espesor."


def add_glass(walls: list[Wall], panes: Sequence[Line]) -> list[Wall]:
    """Los muros con las mamparas que faltaban. La que sigue la línea de un muro lo alarga."""
    out = list(walls)
    for band in bands(panes):
        body = _body(band)
        if any(_along(w, band) and _body(w).intersection(body).area > 0.3 * body.area for w in out):
            continue
        band.openings = _windows(band)
        band.why = GUESSED
        out = absorb(out, band)
    return out


def absorb(walls: Sequence[Wall], band: Wall) -> list[Wall]:
    """Los muros más `band`, unido a los que siguen su línea y lo tocan. Uno a cada lado son el
    mismo muro solo si tienen el mismo eje y espesor."""
    near = [w for w in walls if _along(w, band) and _touch(w, band)]
    if not near:
        return [*walls, band]
    first = max(near, key=_solid)
    middle = first.local(band.point((band.lo + band.hi) / 2))[0]
    out = [w for w in walls if w is not first]
    whole = _fuse(first, band)
    for wall in near:
        if (
            wall is not first
            and abs(first.local(wall.point((wall.lo + wall.hi) / 2))[1]) <= ALIKE_MM
            and abs(wall.thickness - first.thickness) <= ALIKE_MM
            and (_center(first, wall) - middle) * (_center(first, first) - middle) < 0
        ):
            out = [w for w in out if w is not wall]
            whole = _fuse(whole, wall)
    return [*out, whole]


def _center(wall: Wall, other: Wall) -> float:
    return wall.local(other.point((other.lo + other.hi) / 2))[0]


def bands(panes: Sequence[Line], reach: float = REACH_MM) -> list[Wall]:
    angled = sorted((_angle(ln), k) for k, ln in enumerate(panes) if ln.length >= 100.0)
    runs: list[list[Line]] = []
    last = -10.0
    for angle, k in angled:
        if angle - last > 1.0:
            runs.append([])
        runs[-1].append(panes[k])
        last = angle
    if len(runs) > 1 and angled[0][0] + 180.0 - last <= 1.0:
        runs[0] += runs.pop()  # 179,8° y 0,1° son la misma dirección
    out = []
    for run in runs:
        strokes = [LineString([ln.a, ln.b]).buffer(reach, cap_style="square") for ln in run]
        tree = STRtree([LineString([ln.a, ln.b]) for ln in run])
        whole = unary_union(strokes)
        for shape in getattr(whole, "geoms", [whole]):
            own = [run[i] for i in tree.query(shape, predicate="contains")]
            band = _band(own)
            if band is not None:
                out.append(band)
    return sorted(out, key=lambda w: (-w.length, w.a))


def _angle(line: Line) -> float:
    return math.degrees(math.atan2(line.b[1] - line.a[1], line.b[0] - line.a[0])) % 180.0


def _band(lines: Sequence[Line]) -> Wall | None:
    if len(lines) < 2:
        return None
    longest = max(lines, key=lambda ln: ln.length)
    k = 1 / longest.length
    u = (longest.b[0] - longest.a[0]) * k, (longest.b[1] - longest.a[1]) * k
    if u[0] < -1e-9 or (abs(u[0]) <= 1e-9 and u[1] < 0):
        u = -u[0], -u[1]
    points = [p for ln in lines for p in (ln.a, ln.b)]
    along = [p[0] * u[0] + p[1] * u[1] for p in points]
    across = [p[1] * u[0] - p[0] * u[1] for p in points]
    lo, hi, thick = min(along), max(along), max(across) - min(across)
    if hi - lo < SHORTEST_MM or not THICK_MM[0] <= thick <= THICK_MM[1] or hi - lo < 3 * thick:
        return None
    return Wall(u, (min(across) + max(across)) / 2, max(50.0, thick), lo, hi)


def _windows(band: Wall) -> list[Opening]:
    """Un vano tiene un ancho máximo: una fachada larga lleva varios."""
    count = math.ceil(band.length / OPENING_MM[1])
    step = band.length / count
    return [Opening(band.lo + i * step, band.lo + (i + 1) * step, "window") for i in range(count)]


def _body(wall: Wall) -> Polygon:
    return LineString([wall.a, wall.b]).buffer(wall.thickness / 2 + 20.0, cap_style="flat")


def _along(wall: Wall, band: Wall) -> bool:
    if abs(wall.u[0] * band.u[1] - wall.u[1] * band.u[0]) > math.sin(math.radians(1.5)):
        return False
    middle = band.point((band.lo + band.hi) / 2)
    off = min(abs(wall.local(p)[1]) for p in (band.a, band.b, middle))
    return off <= max(wall.thickness, band.thickness) / 2


def _touch(wall: Wall, band: Wall) -> bool:
    ends = sorted(wall.local(p)[0] for p in (band.a, band.b))
    return ends[0] <= wall.hi + TOUCH_MM and ends[1] >= wall.lo - TOUCH_MM


def _fuse(wall: Wall, band: Wall) -> Wall:
    """Un solo muro con el eje y el espesor del que es macizo."""
    base, other = (wall, band) if _solid(wall) >= _solid(band) else (band, wall)

    def moved(opening: Opening) -> Opening:
        lo, hi = sorted(base.local(other.point(s))[0] for s in (opening.lo, opening.hi))
        return Opening(
            lo,
            hi,
            opening.kind,
            opening.swing,
            opening.hinge,
            opening.leaf,
            opening.sure,
            opening.why,
        )

    ends = sorted(base.local(p)[0] for p in (other.a, other.b))
    return Wall(
        base.u,
        base.offset,
        max(base.thickness, other.thickness),
        min(base.lo, ends[0]),
        max(base.hi, ends[1]),
        [*base.openings, *(moved(o) for o in other.openings)],
        why=base.why or other.why,
    )


def _solid(wall: Wall) -> float:
    return wall.length - sum(o.hi - o.lo for o in wall.openings)
