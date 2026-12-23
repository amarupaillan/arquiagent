"""What stands inside the room: each group of points away from floor, walls and ceiling, as a box
turned like the wall it leans on."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import MultiPoint, Point, Polygon

from model_worker.geometry.groups import touching
from model_worker.geometry.outline import ON_WALL, Side
from model_worker.scene import Floats, Ints

MARGIN = 1.7 * ON_WALL
GRID = 0.1
MIN_POINTS = 25


@dataclass(frozen=True)
class Bulk:
    centre: Floats
    width: float
    depth: float
    height: float
    angle: float
    sigma: float
    members: Ints


def _range(values: Floats) -> tuple[float, float]:
    low, high = np.quantile(values, [0.005, 0.995])
    return float(low), float(high)


def _leaning(points: Floats, side: Side) -> tuple[Floats, Floats, float, float, float, float]:
    """The box in the axes of a wall: along it, and out into the room."""
    length = float(np.linalg.norm(side.end - side.start))
    along = (side.end - side.start) / length
    inward = np.array([along[1], -along[0]])
    u0, u1 = _range((points[:, :2] - side.start) @ along)
    v0, v1 = _range((points[:, :2] - side.start) @ inward)
    # The strip next to a wall was left out: what reaches it, touches the wall.
    touch = MARGIN + ON_WALL
    u0 = 0.0 if 0 < u0 < touch else u0
    u1 = length if 0 < length - u1 < touch else u1
    v0 = 0.0 if v0 < touch else v0
    return along, inward, u0, u1, v0, v1


def find_boxes(
    sides: list[Side], points: Floats, ceiling: float | None, noise: float
) -> list[Bulk]:
    room = Polygon([s.start for s in sides]).buffer(-MARGIN)
    if room.is_empty:
        return []
    keep = shapely.contains_xy(room, points[:, 0], points[:, 1]) & (points[:, 2] > MARGIN)
    if ceiling is not None:
        keep &= points[:, 2] < ceiling - MARGIN
    inside = np.flatnonzero(keep)
    boxes: list[Bulk] = []
    for group in touching(points[inside], GRID) if len(inside) else []:
        members = inside[group]
        if len(members) < MIN_POINTS:
            continue
        mine = points[members]
        middle = Point(*np.median(mine[:, :2], axis=0))
        side = min(sides, key=lambda s: shapely.LineString([s.start, s.end]).distance(middle))
        along, inward, u0, u1, v0, v1 = _leaning(mine, side)
        centre = side.start + along * (u0 + u1) / 2 + inward * (v0 + v1) / 2
        front, width, depth = inward, u1 - u0, v1 - v0
        turned = MultiPoint(mine[:, :2]).minimum_rotated_rectangle
        if v0 > 0 and turned.geom_type == "Polygon" and turned.area < 0.75 * width * depth:
            # It stands alone and turned: its own axes fit it much better than those of the wall.
            a, b, c = shapely.get_coordinates(turned)[:3]
            long, short = (b - a, c - b) if math.dist(a, b) >= math.dist(b, c) else (c - b, b - a)
            width, depth = float(np.linalg.norm(long)), float(np.linalg.norm(short))
            front, centre = short / depth, (a + c) / 2
        z0, z1 = _range(mine[:, 2])
        z0 = 0.0 if z0 < MARGIN + ON_WALL else z0
        if min(width, depth, z1 - z0) < ON_WALL:
            continue
        spacing = (2 * (width + depth) * (z1 - z0) + width * depth) / len(members)
        boxes.append(
            Bulk(
                centre=np.array([centre[0], centre[1], z0]),
                width=width,
                depth=depth,
                height=z1 - z0,
                # At 0 the front looks towards -y.
                angle=math.degrees(math.atan2(front[0], -front[1])) % 360,
                sigma=float(np.hypot(noise, spacing**0.5 / 4)),
                members=members,
            )
        )
    boxes.sort(key=lambda b: -b.width * b.depth * b.height)
    return boxes[:200]
