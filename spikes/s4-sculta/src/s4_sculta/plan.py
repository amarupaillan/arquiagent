"""Plan model, validation and analytic expectations for the Sculta S4 spike.

All lengths are millimetres. Coordinates are Sculta's own: Z up, plan in X/Y.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

# Conventions shared by the generator and the tests (documented in README.md).
FLOOR_THICKNESS_MM = 100.0  # floor slab sits from z=-100 to z=0
CEILING_THICKNESS_MM = (
    50.0  # ceiling slab sits on top of the ceiling plane: z=ceiling_z .. ceiling_z+50
)
CUT_BELOW_SILL_MM = 100.0  # door cutters start this far below z=0 (avoids a coplanar bottom face)
CUT_DEPTH_FACTOR = 3.0  # opening cutters are 3x the wall thickness deep, so they go through

ID_RE = re.compile(r"^[a-z][a-z0-9_]*$")


class PlanError(ValueError):
    """Raised when plan.json breaks a validation rule."""


@dataclass(frozen=True)
class Point:
    x: float
    y: float


@dataclass(frozen=True)
class Wall:
    id: str
    a: Point
    b: Point
    kind: str

    @property
    def axis_length(self) -> float:
        return math.hypot(self.b.x - self.a.x, self.b.y - self.a.y)

    @property
    def angle_deg(self) -> float:
        return math.degrees(math.atan2(self.b.y - self.a.y, self.b.x - self.a.x))

    @property
    def midpoint(self) -> Point:
        return Point((self.a.x + self.b.x) / 2, (self.a.y + self.b.y) / 2)


@dataclass(frozen=True)
class Opening:
    id: str
    wall_id: str
    type: str
    offset: float
    width: float
    sill: float
    head: float


@dataclass(frozen=True)
class Room:
    id: str
    name: str
    floor_id: str
    ceiling_id: str
    polygon: tuple[Point, ...]


@dataclass(frozen=True)
class Soffit:
    id: str
    polygon: tuple[Point, ...]
    drop: float
    depth: float


@dataclass(frozen=True)
class Equipment:
    id: str
    label: str
    position: Point
    rotation: float
    w: float
    d: float
    h: float


@dataclass(frozen=True)
class Plan:
    ceiling_z: float
    wall_thickness: float
    walls: tuple[Wall, ...]
    openings: tuple[Opening, ...]
    room: Room
    soffits: tuple[Soffit, ...]
    equipment: tuple[Equipment, ...]

    def wall(self, wall_id: str) -> Wall:
        for wall in self.walls:
            if wall.id == wall_id:
                return wall
        raise PlanError(f"wall not found: {wall_id}")


@dataclass(frozen=True)
class Solid:
    """Expected part: its Sculta name, axis-aligned bounds (mm) and volume (mm^3)."""

    name: str
    lo: tuple[float, float, float]
    hi: tuple[float, float, float]
    volume: float


def _point(raw: dict[str, Any]) -> Point:
    return Point(float(raw["x"]), float(raw["y"]))


def _polygon(raw: list[dict[str, Any]]) -> tuple[Point, ...]:
    return tuple(_point(p) for p in raw)


def load_plan(path: Path) -> Plan:
    """Parse and validate plan.json. Every rule below is covered by a test."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    if raw.get("units") != "mm":
        raise PlanError("units must be 'mm'")
    ceiling_z = float(raw["ceiling_z"])
    thickness = float(raw["wall_thickness"])
    if ceiling_z <= 0:
        raise PlanError("ceiling_z must be > 0")
    if thickness <= 0:
        raise PlanError("wall_thickness must be > 0")

    walls = tuple(
        Wall(str(w["id"]), _point(w["a"]), _point(w["b"]), str(w.get("kind", "new")))
        for w in raw["walls"]
    )
    for wall in walls:
        if wall.axis_length <= 0:
            raise PlanError(f"wall {wall.id} has zero length")

    openings = tuple(
        Opening(
            str(o["id"]),
            str(o["wall_id"]),
            str(o["type"]),
            float(o["offset"]),
            float(o["width"]),
            float(o["sill"]),
            float(o["head"]),
        )
        for o in raw["openings"]
    )
    for opening in openings:
        if opening.width <= 0:
            raise PlanError(f"opening {opening.id} width must be > 0")
        if opening.sill < 0:
            raise PlanError(f"opening {opening.id} sill must be >= 0")
        if opening.head <= opening.sill or opening.head > ceiling_z:
            raise PlanError(f"opening {opening.id} head must be in (sill, ceiling_z]")
        if opening.offset < 0:
            raise PlanError(f"opening {opening.id} offset must be >= 0")
        wall_ids = {w.id for w in walls}
        if opening.wall_id not in wall_ids:
            raise PlanError(f"opening {opening.id} references unknown wall {opening.wall_id}")
        host = next(w for w in walls if w.id == opening.wall_id)
        if opening.offset + opening.width > host.axis_length:
            raise PlanError(f"opening {opening.id} does not fit inside wall {host.id}")

    room_raw = raw["room"]
    room = Room(
        str(room_raw["id"]),
        str(room_raw["name"]),
        str(room_raw["floor_id"]),
        str(room_raw["ceiling_id"]),
        _polygon(room_raw["polygon"]),
    )
    if len(room.polygon) < 3 or polygon_area(room.polygon) <= 0:
        raise PlanError("room polygon needs >= 3 points and a non-zero area")
    lo, hi = bounds2d(room.polygon)

    soffits = tuple(
        Soffit(str(s["id"]), _polygon(s["polygon"]), float(s["drop"]), float(s["depth"]))
        for s in raw.get("soffits", [])
    )
    for soffit in soffits:
        if not 0 < soffit.drop < ceiling_z:
            raise PlanError(f"soffit {soffit.id} drop must be in (0, ceiling_z)")
        slo, shi = bounds2d(soffit.polygon)
        smaller_side = min(shi[0] - slo[0], shi[1] - slo[1])
        if abs(smaller_side - soffit.depth) > 1e-6:
            raise PlanError(f"soffit {soffit.id} depth must equal the polygon's smaller side")
        if slo[0] < lo[0] or slo[1] < lo[1] or shi[0] > hi[0] or shi[1] > hi[1]:
            raise PlanError(f"soffit {soffit.id} lies outside the room")

    equipment = []
    for e in raw["equipment"]:
        item = Equipment(
            str(e["id"]),
            str(e["label"]),
            _point(e["position"]),
            float(e["rotation"]),
            float(e["footprint"]["w"]),
            float(e["footprint"]["d"]),
            float(e["footprint"]["h"]),
        )
        if min(item.w, item.d, item.h) <= 0:
            raise PlanError(f"equipment {item.id} footprint must be > 0")
        if item.h > ceiling_z:
            raise PlanError(f"equipment {item.id} is taller than the ceiling")
        ex_lo, ex_hi = footprint_bounds(item)
        if ex_lo[0] < lo[0] or ex_lo[1] < lo[1] or ex_hi[0] > hi[0] or ex_hi[1] > hi[1]:
            raise PlanError(f"equipment {item.id} lies outside the room")
        equipment.append(item)

    ids = (
        [w.id for w in walls] + [o.id for o in openings] + [room.id, room.floor_id, room.ceiling_id]
    )
    ids += [s.id for s in soffits] + [e.id for e in equipment]
    for stable_id in ids:
        if not ID_RE.match(stable_id):
            raise PlanError(f"id is not a valid Sculta identifier: {stable_id}")
    if len(set(ids)) != len(ids):
        raise PlanError("ids must be unique across the plan")

    return Plan(ceiling_z, thickness, walls, openings, room, soffits, tuple(equipment))


def polygon_area(poly: tuple[Point, ...]) -> float:
    """Signed shoelace area; positive for counter-clockwise polygons."""
    total = 0.0
    for p, q in zip(poly, poly[1:] + poly[:1], strict=True):
        total += p.x * q.y - q.x * p.y
    return total / 2


def bounds2d(poly: tuple[Point, ...]) -> tuple[tuple[float, float], tuple[float, float]]:
    xs = [p.x for p in poly]
    ys = [p.y for p in poly]
    return (min(xs), min(ys)), (max(xs), max(ys))


def footprint_bounds(item: Equipment) -> tuple[tuple[float, float], tuple[float, float]]:
    """Plan-view bounds of a rotated box footprint (w along local X, d along local Y)."""
    c = math.cos(math.radians(item.rotation))
    s = math.sin(math.radians(item.rotation))
    hx = abs(c) * item.w / 2 + abs(s) * item.d / 2
    hy = abs(s) * item.w / 2 + abs(c) * item.d / 2
    return (item.position.x - hx, item.position.y - hy), (
        item.position.x + hx,
        item.position.y + hy,
    )


def wall_length_with_corners(wall: Wall, thickness: float) -> float:
    """Walls are extended by half a thickness at each end so the corners close."""
    return wall.axis_length + thickness


def removed_volume(opening: Opening, thickness: float) -> float:
    """Material removed by an opening: width x thickness x (head - sill)."""
    return opening.width * thickness * (opening.head - opening.sill)


def expected_solids(plan: Plan) -> list[Solid]:
    """Analytic bounds and volumes of every scene part, computed from the plan alone."""
    solids: list[Solid] = []
    t = plan.wall_thickness
    h = plan.ceiling_z
    for wall in plan.walls:
        length = wall_length_with_corners(wall, t)
        c = math.cos(math.radians(wall.angle_deg))
        s = math.sin(math.radians(wall.angle_deg))
        hx = abs(c) * length / 2 + abs(s) * t / 2
        hy = abs(s) * length / 2 + abs(c) * t / 2
        m = wall.midpoint
        volume = length * t * h
        for opening in plan.openings:
            if opening.wall_id == wall.id:
                volume -= removed_volume(opening, t)
        solids.append(Solid(wall.id, (m.x - hx, m.y - hy, 0.0), (m.x + hx, m.y + hy, h), volume))

    for equip in plan.equipment:
        (x0, y0), (x1, y1) = footprint_bounds(equip)
        solids.append(
            Solid(equip.id, (x0, y0, 0.0), (x1, y1, equip.h), equip.w * equip.d * equip.h)
        )

    for soffit in plan.soffits:
        (x0, y0), (x1, y1) = bounds2d(soffit.polygon)
        z0 = h - soffit.drop
        volume = abs(polygon_area(soffit.polygon)) * soffit.drop
        solids.append(Solid(soffit.id, (x0, y0, z0), (x1, y1, h), volume))

    (x0, y0), (x1, y1) = bounds2d(plan.room.polygon)
    floor_area = abs(polygon_area(plan.room.polygon))
    solids.append(
        Solid(
            plan.room.floor_id,
            (x0, y0, -FLOOR_THICKNESS_MM),
            (x1, y1, 0.0),
            floor_area * FLOOR_THICKNESS_MM,
        )
    )
    solids.append(
        Solid(
            plan.room.ceiling_id,
            (x0, y0, h),
            (x1, y1, h + CEILING_THICKNESS_MM),
            floor_area * CEILING_THICKNESS_MM,
        )
    )
    return solids
