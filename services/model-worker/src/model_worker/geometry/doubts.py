"""Reasons to distrust an outline that closed well.

A mirror shows a second room behind the wall. An arm of the room that was hardly seen can be left
out, and a corner that nobody looked at can be filled. The outline looks fine in all three cases,
so it is compared here with what else is known: where the person stood and where wall was seen."""

from __future__ import annotations

from dataclasses import dataclass
from itertools import product

import numpy as np
import shapely
from shapely.geometry import Polygon

from model_worker.geometry.outline import BIN, ON_WALL, Line, Side, fitted_lines
from model_worker.scene import Bools, Floats, Ints

NEAR = 0.1
MIRROR_BIN = 0.15
MIN_RAYS = 100


def _cells(points: Floats) -> Ints:
    cells = np.floor(points / NEAR).astype(np.int64) + 1000
    return np.asarray((cells[:, 0] * 4096 + cells[:, 1]) * 4096 + cells[:, 2])


def _around(points: Floats) -> Ints:
    """The cells with a point, and the ones next to them."""
    steps = np.array(list(np.ndindex(3, 3, 3))) - 1
    full = np.unique(np.floor(points / NEAR).astype(np.int64), axis=0)
    return np.unique(_cells((full[:, None] + steps + 0.5).reshape(-1, 3) * NEAR))


def _reflected(
    line: Line, front: float, points: Floats, cameras: Floats, sightings: Ints, top: float
) -> Bools | None:
    """Points that are only the reflection, in this wall, of others in front of it. A mirror is
    a stretch of wall where nearly all that is seen behind is also in front, at the same
    distance."""
    where = line.distance(cameras[:, :2])
    depth, eye = -front * line.distance(points[:, :2]), front * where
    upright = (points[:, 2] > 1.5 * NEAR) & (points[:, 2] < top - 1.5 * NEAR)
    rays = sightings[(depth[sightings[:, 0]] > 1.5 * NEAR) & (eye[sightings[:, 1]] > NEAR)]
    if len(rays) < MIN_RAYS:
        return None
    ghost, viewer = rays[:, 0], rays[:, 1]
    turned = points[ghost].copy()
    turned[:, :2] += 2 * front * depth[ghost, None] * line.normal
    match = np.isin(_cells(turned), _around(points[(depth < -NEAR / 2) & upright]))
    a, b = line.reach(cameras[viewer, :2]), line.reach(points[ghost, :2])
    spot = a + (b - a) * eye[viewer] / (eye[viewer] + depth[ghost])
    place = np.floor((spot - spot.min()) / MIRROR_BIN).astype(np.int64)
    counted = upright[ghost]
    # The other arm of the room has people inside, who see its points from there.
    from_behind = np.zeros(len(points), dtype=np.bool_)
    from_behind[sightings[eye[sightings[:, 1]] < -NEAR, 0]] = True
    total = np.bincount(place[counted], minlength=int(place.max()) + 1)
    same = np.bincount(place[counted & match], minlength=len(total))
    on_line = line.reach(points[(np.abs(depth) < ON_WALL) & upright, :2])
    real = np.bincount(place[counted & from_behind[ghost]], minlength=len(total))
    good = (total >= 10) & (same >= 0.9 * total) & (real <= 0.05 * total)
    good = np.concatenate([[False], good, [False]])
    found = np.zeros(len(points), dtype=np.bool_)
    steps = np.flatnonzero(np.diff(good.astype(np.int64)))
    for first, last in zip(steps[::2], steps[1::2], strict=True):
        here = (place >= first) & (place < last)
        inside = here & counted
        deep = float(np.quantile(depth[ghost[inside]], 0.9)) > 0.5 * top
        # Around a mirror there is wall; around a line drawn by chance there is not.
        edge = np.quantile(spot[here], [0.05, 0.95])
        bins = np.unique(np.floor(on_line[(on_line > edge[0]) & (on_line < edge[1])] / BIN))
        framed = len(bins) >= 0.6 * (edge[1] - edge[0]) / BIN
        if inside.sum() >= MIN_RAYS and deep and framed and match[inside].mean() >= 0.95:
            found[ghost[here]] = True
    return found


def reflections(points: Floats, cameras: Floats, sightings: Ints, top: float) -> Bools:
    """Which points seem to be in a mirror."""
    walls = points[(points[:, 2] > 0.05) & (points[:, 2] < top - 0.05)]
    found = np.zeros(len(points), dtype=np.bool_)
    for line, front in product(fitted_lines(walls), (1.0, -1.0)):
        ghosts = _reflected(line, front, points, cameras, sightings, top)
        if ghosts is not None:
            found |= ghosts
    return found


@dataclass(frozen=True)
class Doubts:
    outside: int
    """Photos taken outside the outline."""
    unused: float
    """The longest stretch of wall that was seen inside the outline and is not part of it."""
    gap: float
    """The longest stretch of the outline where no wall was seen."""
    far: float
    """From the part of the room where nobody went to the nearest photo."""

    def reasons(self, top: float) -> list[str]:
        """What is wrong with the outline. Lengths are compared with the height of the room."""
        found = []
        if self.outside:
            found.append("hay fotos sacadas fuera de él")
        if self.unused > 0.25 * top:
            found.append("quedó un muro sin usar")
        if self.gap > 0.3 * top:
            found.append("tiene un tramo donde no se vio muro")
        if self.far > 0.9 * top:
            found.append("incluye una parte a la que nadie se acercó, como si fuera un espejo")
        return found


def doubts(sides: list[Side], lines: list[Line], walls: Floats, cameras: Floats) -> Doubts:
    room = Polygon([s.start for s in sides])
    spots = cameras[:, :2]
    outside = ~shapely.contains_xy(room.buffer(2 * ON_WALL), spots[:, 0], spots[:, 1])

    unused = 0.0
    for line in lines:
        if line.seen:
            along = line.centre + np.arange(line.low, line.high, BIN / 2)[:, None] * line.along
            loose = shapely.distance(room.exterior, shapely.points(along)) > 3 * ON_WALL
            loose &= shapely.contains_xy(room, along[:, 0], along[:, 1])
            unused = max(unused, float(loose.sum()) * BIN / 2)

    gap = 0.0
    for side in sides:
        length = float(np.linalg.norm(side.end - side.start))
        beside = walls[np.abs(side.line.distance(walls)) < 1.5 * ON_WALL]
        t = (beside - side.start) @ (side.end - side.start) / length
        t = np.sort(np.concatenate([[0.0, length], t[(t > 0) & (t < length)]]))
        gap = max(gap, float(np.diff(t).max()))

    low_x, low_y, high_x, high_y = room.bounds
    x, y = np.meshgrid(np.arange(low_x, high_x, BIN), np.arange(low_y, high_y, BIN))
    inside = shapely.contains_xy(room, x, y)
    places = shapely.points(x[inside], y[inside])
    far = shapely.distance(places, shapely.multipoints(spots))
    return Doubts(int(outside.sum()), unused, gap, float(far.max()) if len(far) else 0.0)
