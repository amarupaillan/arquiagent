"""Puertas y pasos que no se ven como un corte entre dos tramos del mismo muro."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import replace

from shapely import STRtree
from shapely.geometry import LineString
from shapely.geometry import Point as ShapelyPoint

from cad_worker.plan_import.glass import absorb, bands
from cad_worker.plan_import.model import Arc, Line
from cad_worker.plan_import.walls import (
    LEAF_MM,
    SMALL_LEAF_MM,
    Opening,
    Wall,
    door_of,
    halves,
    is_placed,
    leaves_on,
    next_wall,
    sorted_pair,
)

CURTAIN_REACH_MM = 90.0
GUESSED = "Donde está la puerta no hay muro dibujado: supuse el tramo y su espesor."


def opened(arcs: Sequence[Arc], leaves: Sequence[Line]) -> list[Arc]:
    """Los arcos con la punta donde se ve la hoja: una línea del largo del radio, desde la bisagra.
    Abierta queda en línea con el muro de al lado, y sin esto la puerta podría ir en él."""
    arcs = [part for arc in arcs for part in halves(arc)]
    if not leaves:
        return arcs
    tree = STRtree([LineString([ln.a, ln.b]) for ln in leaves])

    def side(arc: Arc) -> str:
        if not SMALL_LEAF_MM <= arc.radius <= LEAF_MM[1] or not 40 <= arc.sweep_deg <= 100:
            return ""
        sides = set()
        for k in tree.query(ShapelyPoint(arc.center).buffer(80.0)):
            near, tip = sorted((leaves[k].a, leaves[k].b), key=lambda p: math.dist(p, arc.center))
            long = math.dist(near, tip)
            if math.dist(near, arc.center) > 80 or abs(long - arc.radius) > 0.12 * arc.radius:
                continue
            ends = {"start": math.dist(tip, arc.start), "end": math.dist(tip, arc.end)}
            best = min(ends, key=lambda name: ends[name])
            if ends[best] <= 0.6 * arc.radius <= max(ends.values()):
                sides.add(best)
        return sides.pop() if len(sides) == 1 else ""

    return [replace(arc, opened=side(arc)) for arc in arcs]


def add_doors(walls: Sequence[Wall], arcs: Sequence[Arc]) -> list[Wall]:
    """Puertas entre dos pilares, o al fondo entre dos tabiques: no hay muro en su línea, así que
    llevan uno propio, que es solo el vano. Solo si se ve la hoja."""
    placed = {
        id(leaf.arc) for wall in walls for leaf in leaves_on(wall, arcs) if is_placed(wall, leaf)
    }
    free = [a for a in arcs if a.opened and id(a) not in placed]
    usual = sorted(w.thickness for w in walls)
    thick = min(150.0, usual[len(usual) // 2]) if usual else 100.0
    out = list(walls)
    while free:
        arc = max(free, key=lambda a: a.radius)
        shut, tip = (arc.end, arc.start) if arc.opened == "start" else (arc.start, arc.end)
        size = math.dist(arc.center, shut)
        u = (shut[0] - arc.center[0]) / size, (shut[1] - arc.center[1]) / size
        if u[0] < -1e-6 or (abs(u[0]) <= 1e-6 and u[1] < 0):
            u = -u[0], -u[1]
        axis = Wall(u, 0.0, 0.0, 0.0, 0.0)
        side = 1 if axis.local(tip)[1] > axis.local(arc.center)[1] else -1
        axis = Wall(u, axis.local(arc.center)[1] - side * thick / 2, thick, 0.0, 0.0)
        found = [f for f in leaves_on(axis, free) if f.arc is arc]
        if not found:
            free.remove(arc)
            continue
        first = found[0]
        pair = [
            f
            for f in leaves_on(axis, free)
            if f.arc is not arc
            and abs(f.closed - first.closed) <= 150.0
            and (f.hinge - f.closed) * (first.hinge - first.closed) < 0
        ][:1]
        leaves = [first, *pair]
        for leaf in leaves:
            free = [a for a in free if a is not leaf.arc]
        axis.lo = min(min(f.hinge, f.closed) for f in leaves)
        axis.hi = max(max(f.hinge, f.closed) for f in leaves)
        if axis.length < LEAF_MM[0]:
            continue
        ends = [
            next_wall(axis, axis.lo, walls, -1),
            next_wall(axis, axis.hi, walls, 1),
        ]
        axis.lo = ends[0] if ends[0] is not None else axis.lo
        axis.hi = ends[1] if ends[1] is not None else axis.hi
        axis.openings.append(door_of(axis.lo, axis.hi, leaves))
        axis.why = GUESSED
        if not _fill_pass(out, axis):
            out = absorb(out, axis)
    return out


def _fill_pass(walls: Sequence[Wall], door: Wall) -> bool:
    """Si ahí el muro ya tenía un paso, ese paso es esta puerta."""
    for wall in walls:
        if abs(wall.u[0] * door.u[1] - wall.u[1] * door.u[0]) > 0.03:
            continue
        (lo, off), (hi, _) = wall.local(door.a), wall.local(door.b)
        lo, hi = sorted_pair(lo, hi)
        if abs(off) > wall.thickness / 2 + 80.0:
            continue
        for k, old in enumerate(wall.openings):
            if old.kind == "pass" and min(old.hi, hi) - max(old.lo, lo) >= 0.6 * (old.hi - old.lo):
                new = door.openings[0]
                wall.openings[k] = replace(new, lo=old.lo, hi=old.hi)
                return True
    return False


def add_passes(walls: list[Wall], curtains: Sequence[Line]) -> list[Wall]:
    """Una cortina de aire va sobre un paso: el vano está entre las dos puntas de muro."""
    for band in bands(curtains, CURTAIN_REACH_MM):

        def beside(wall: Wall, band: Wall = band) -> bool:
            sin = abs(wall.u[0] * band.u[1] - wall.u[1] * band.u[0])
            off = abs(wall.local(band.point((band.lo + band.hi) / 2))[1])
            return sin < 0.03 and off <= (wall.thickness + band.thickness) / 2 + 200.0

        near = [
            (w, sorted_pair(w.local(band.a)[0], w.local(band.b)[0])) for w in walls if beside(w)
        ]
        if any(w.lo < hi - 200 and w.hi > lo + 200 for w, (lo, hi) in near):
            continue  # el muro sigue, o ya tiene su vano
        before = [w for w, (lo, _) in near if abs(w.hi - lo) <= 250]
        after = [w for w, (_, hi) in near if abs(w.lo - hi) <= 250]
        both = [
            (p, q)
            for p in before
            for q in after
            if abs(p.local(q.a)[1]) <= max(p.thickness, q.thickness) / 2
        ]
        if not both:
            continue
        left, right = max(both, key=lambda two: two[0].thickness + two[1].thickness)
        gap = Wall(left.u, left.offset, left.thickness, left.hi, left.local(right.a)[0])
        gap.openings.append(
            Opening(gap.lo, gap.hi, "pass", sure=False, why="Paso con cortina de aire, sin puerta.")
        )
        walls = absorb(walls, gap)
    return walls


def mark_sliding(walls: Sequence[Wall], leaves: Sequence[Line], arcs: Sequence[Arc]) -> None:
    """Una corredera: el corte del muro lleva la hoja dibujada por fuera, a lo largo. No es la hoja
    abierta de otra puerta: esa parte de una bisagra."""
    hinges = [arc.center for arc in arcs if arc.opened]

    def hung(line: Line) -> bool:
        return any(min(math.dist(line.a, h), math.dist(line.b, h)) <= 80 for h in hinges)

    for wall in walls:
        for opening in wall.openings:
            if opening.kind != "pass":
                continue
            beside = [(ln, off) for ln in leaves if (off := _beside(wall, opening, ln)) is not None]
            sides = {round(off) for ln, off in beside if not hung(ln)}
            if any(20 <= abs(p - q) <= 110 for p in sides for q in sides):
                opening.kind, opening.leaf = "door", "sliding"
                opening.sure, opening.why = False, "Parece una puerta corredera."


def _beside(wall: Wall, opening: Opening, line: Line) -> float | None:
    """A qué distancia del eje va `line`, si tapa el vano por fuera del muro."""
    (s0, o0), (s1, o1) = wall.local(line.a), wall.local(line.b)
    lo, hi = sorted_pair(s0, s1)
    width = opening.hi - opening.lo
    if (
        abs(o0 - o1) > 5.0
        or not wall.thickness / 2 - 5 <= abs(o0) <= wall.thickness / 2 + 200
        or not 0.7 * width <= hi - lo <= 1.5 * width
        or min(hi, opening.hi) - max(lo, opening.lo) < -60.0  # abierta, queda al lado del vano
    ):
        return None
    return o0
