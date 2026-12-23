"""Compara lo que leyó `plan_import` con la verdad de una muestra."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from tests.cad_samples.spec import Placement, Pt, Truth

NEAR_MM = 30.0


@dataclass
class Score:
    walls: int = 0
    walls_total: int = 0
    walls_extra: list[str] = field(default_factory=list)
    openings: int = 0
    openings_total: int = 0
    openings_extra: int = 0
    equipment: int = 0
    named: int = 0
    equipment_total: int = 0
    equipment_extra: list[str] = field(default_factory=list)
    columns: int = 0
    columns_total: int = 0
    missing: list[str] = field(default_factory=list)
    worst_mm: float = 0.0

    def __str__(self) -> str:
        return (
            f"muros {self.walls}/{self.walls_total} (+{len(self.walls_extra)}), "
            f"vanos {self.openings}/{self.openings_total} (+{self.openings_extra}), "
            f"equipos {self.equipment}/{self.equipment_total} (+{len(self.equipment_extra)}), "
            f"con nombre {self.named}, pilares {self.columns}/{self.columns_total}, "
            f"error {self.worst_mm:.1f} mm"
        )


def score(answer: dict[str, Any], truth: Truth, place: Placement | None) -> Score:
    """`place` dice dónde quedó el plano (PDF). None: se calza por la esquina de los muros (DXF, que
    se corre al origen)."""
    ops = answer["ops"]
    walls = {o["id"]: o for o in ops if o["op"] == "wall.add"}
    out = Score(
        walls_total=len(truth.walls),
        openings_total=len(truth.openings),
        equipment_total=len(truth.equipment),
        columns_total=len(truth.columns),
    )
    if not walls:
        out.missing.append("todo")
        return out
    move = _by_place(answer, place) if place else _by_corner(walls, truth)
    taken: set[str] = set()
    for wall in truth.walls:
        best = None
        for ident, op in walls.items():
            a, b = move(op["a"]), move(op["b"])
            error = min(
                max(math.dist(a, wall.a), math.dist(b, wall.b)),
                max(math.dist(a, wall.b), math.dist(b, wall.a)),
            )
            if abs(op["thickness"] - wall.thickness) <= 8 and (best is None or error < best[0]):
                best = error, ident
        if best and best[0] <= NEAR_MM:
            out.walls += 1
            out.worst_mm = max(out.worst_mm, best[0])
            taken.add(best[1])
        else:
            out.missing.append(f"muro {wall.id} {wall.a}→{wall.b} e{wall.thickness}")
    out.walls_extra = [
        f"{i} {_round(move(o['a']))}→{_round(move(o['b']))} e{o['thickness']}"
        for i, o in walls.items()
        if i not in taken
    ]
    used: set[int] = set()
    found = [(o, *_edges(o, walls[o["wall_id"]], move)) for o in ops if o["op"] == "opening.add"]
    for opening in truth.openings:
        hit = next(
            (
                k
                for k, (o, a, b) in enumerate(found)
                if k not in used
                and o["type"] == opening.type
                and min(
                    max(math.dist(a, opening.start), math.dist(b, opening.end)),
                    max(math.dist(a, opening.end), math.dist(b, opening.start)),
                )
                <= 2 * NEAR_MM
            ),
            None,
        )
        if hit is None:
            out.missing.append(f"{opening.type} {opening.id} {opening.start} {opening.width}")
        else:
            used.add(hit)
            out.openings += 1
    out.openings_extra = len(found) - len(used)
    placed = [o for o in ops if o["op"] == "equipment.place"]
    seen: set[str] = set()
    for item in truth.equipment:
        near = [
            o
            for o in placed
            if o["id"] not in seen
            and math.dist(move(o["position"]), (item.x, item.y)) <= 60
            and _same_size(o["footprint"], (item.width, item.depth))
        ]
        if not near:
            out.missing.append(
                f"equipo {item.name} ({item.x:.0f},{item.y:.0f}) {item.width}x{item.depth}"
            )
            continue
        seen.add(near[0]["id"])
        out.equipment += 1
        out.named += near[0]["label"] != "Equipo"
    out.equipment_extra = [
        f"{o['label']} {_round(move(o['position']))} {o['footprint']}"
        for o in placed
        if o["id"] not in seen
    ]
    columns = [move(o["path"][0]) for o in ops if o["op"] == "element.add"]
    out.columns = sum(any(math.dist(c, (t.x, t.y)) < 40 for c in columns) for t in truth.columns)
    return out


def _by_place(answer: dict[str, Any], place: Placement) -> Any:
    k = answer["scale"]["mm_per_unit"]
    return lambda p: place.invert((p["x"] / k, p["y"] / k))


def _by_corner(walls: dict[str, Any], truth: Truth) -> Any:
    xs = [p["x"] for o in walls.values() for p in (o["a"], o["b"])]
    ys = [p["y"] for o in walls.values() for p in (o["a"], o["b"])]
    dx = min(v for w in truth.walls for v in (w.a[0], w.b[0])) - min(xs)
    dy = min(v for w in truth.walls for v in (w.a[1], w.b[1])) - min(ys)
    return lambda p: (p["x"] + dx, p["y"] + dy)


def _edges(op: dict[str, Any], wall: dict[str, Any], move: Any) -> tuple[Pt, Pt]:
    a, b = move(wall["a"]), move(wall["b"])
    length = math.dist(a, b)
    ux, uy = (b[0] - a[0]) / length, (b[1] - a[1]) / length

    def at(s: float) -> Pt:
        return a[0] + ux * s, a[1] + uy * s

    return at(op["offset"]), at(op["offset"] + op["width"])


def _same_size(found: dict[str, float], real: tuple[float, float]) -> bool:
    return all(abs(p - q) <= 40 for p, q in zip(sorted(found.values()), sorted(real), strict=True))


def _round(p: Pt) -> tuple[int, int]:
    return round(p[0]), round(p[1])
