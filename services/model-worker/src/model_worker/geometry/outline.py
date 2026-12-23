"""The walls and the outline of the room, seen from above.

1. Lines: a wall seen from above is a straight line of points. Each one is found by voting over
   all directions, so walls do not have to be square to each other.
2. Cells: the lines cut the plan into pieces. A piece belongs to the room if the photos saw
   through it, and its border should run along walls that were seen.
3. Corners: where two neighbouring walls cross. Nobody marks a corner by hand.

A side that nobody saw is closed where the neighbouring walls end, and is marked as such."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon

from model_worker.errors import ScanError
from model_worker.scene import Bools, Floats, Ints

ON_WALL = 0.03
"""Half the thickness of a wall seen from above, noise included."""
BIN = 0.1
VOXEL = 0.05
MAX_LINES = 16
ABOVE_FURNITURE = 0.88
"""What reaches this part of the height is a wall. A cupboard up to the ceiling is one too."""


@dataclass(frozen=True)
class Line:
    centre: Floats
    along: Floats
    spread: float
    """How far the points fall from the line, one standard deviation."""
    low: float
    high: float
    """Where its points begin and end, along it."""
    seen: bool = True

    @property
    def normal(self) -> Floats:
        return np.array([-self.along[1], self.along[0]])

    def distance(self, points: Floats) -> Floats:
        return np.asarray((points - self.centre) @ self.normal)

    def reach(self, points: Floats) -> Floats:
        return np.asarray((points - self.centre) @ self.along)

    def at(self, t: float) -> Floats:
        return np.asarray(self.centre + self.along * t)

    @property
    def offset_sigma(self) -> float:
        """Points of the same patch share their error, so each stretch counts once."""
        return float(self.spread / max((self.high - self.low) / BIN, 1.0) ** 0.5)

    def sigma_at(self, point: Floats) -> float:
        length = max(self.high - self.low, BIN)
        turn = self.offset_sigma / (length / 12**0.5)
        return float(np.hypot(self.offset_sigma, turn * self.reach(point)))


@dataclass(frozen=True)
class Side:
    line: Line
    start: Floats
    end: Floats
    support: float


def _voxels(points: Floats, size: float) -> Floats:
    """One point per little cube, so that a wall counts for its area and not for its texture."""
    keys = np.floor(points / size).astype(np.int64)
    _, first = np.unique(keys, axis=0, return_index=True)
    return points[np.sort(first)]


def _strongest(plan: Floats) -> tuple[Floats, Floats] | None:
    """Vote: for each direction, how many points share the same distance."""
    angles = np.radians(np.arange(0.0, 180.0, 1.0))
    normals = np.column_stack([-np.sin(angles), np.cos(angles)])
    rho = plan @ normals.T
    bins = np.floor((rho - rho.min()) / 0.02).astype(np.int64)
    wide = int(bins.max()) + 3
    votes = np.bincount(
        (bins + 1 + np.arange(len(angles)) * wide).ravel(), minlength=wide * len(angles)
    ).reshape(len(angles), wide)
    votes[:, 1:-1] = votes[:, 1:-1] + votes[:, :-2] + votes[:, 2:]
    row, column = np.unravel_index(int(np.argmax(votes[:, 1:-1])), votes[:, 1:-1].shape)
    offset = float(rho.min()) + (float(column) + 0.5) * 0.02
    normal = normals[int(row)]
    return normal * offset, np.array([normal[1], -normal[0]])


def _fit(plan: Floats, centre: Floats, along: Floats) -> tuple[Line, Bools] | None:
    line = Line(centre, along, ON_WALL / 2, 0.0, 0.0)
    width = 2 * ON_WALL
    near = np.abs(line.distance(plan)) < width
    for _ in range(6):
        if near.sum() < 10:
            return None
        chosen = plan[near]
        middle = chosen.mean(axis=0)
        direction = np.linalg.svd(chosen - middle, full_matrices=False)[2][0]
        direction = direction if direction @ along > 0 else -direction
        # The median, so that a counter that touches the wall does not turn the line.
        away = np.abs((chosen - middle) @ _side(direction))
        line = Line(middle, direction, 1.4826 * float(np.median(away)), 0.0, 0.0)
        width = float(np.clip(3 * line.spread, ON_WALL / 2, 1.5 * ON_WALL))
        near = np.abs(line.distance(plan)) < width
    t = line.reach(plan[near])
    low, high = (float(v) for v in np.quantile(t, [0.005, 0.995]))
    return Line(line.centre, line.along, line.spread, low, high), near


def _side(along: Floats) -> Floats:
    return np.array([-along[1], along[0]])


def _seen_through(line: Line, start: Floats, end: Floats) -> Floats:
    """Where the sight lines cross the upright plane of a line: along it, and at what height."""
    a, b = line.distance(start[:, :2]), line.distance(end[:, :2])
    cross = (a * b < 0) & (np.minimum(np.abs(a), np.abs(b)) > 2 * ON_WALL)
    spot = start[cross] + (end - start)[cross] * (a / np.where(cross, a - b, 1.0))[cross, None]
    return np.column_stack([line.reach(spot[:, :2]), spot[:, 2]])


def _wall_stretch(
    line: Line, points: Floats, through: Floats, top: float
) -> tuple[float, float] | None:
    """From where to where the line is a wall: at least three columns together filled with points
    from floor to ceiling, or in their upper half if the rest is hidden. If the photos saw
    through it, it is not hidden: it is the front of a hood, a cupboard or an oven."""
    columns = max(round((line.high - line.low) / BIN), 1)

    def grid(along: Floats, height: Floats) -> Ints:
        t = np.floor((along - line.low) / BIN).astype(np.int64)
        row = np.floor(height / top * 10).astype(np.int64)
        good = (t >= 0) & (t < columns) & (row >= 0) & (row < 10)
        counts = np.bincount((t[good] + 1) * 10 + row[good], minlength=(columns + 2) * 10)
        return counts.reshape(columns + 2, 10)

    filled = grid(line.reach(points[:, :2]), points[:, 2]) > 0
    open_ = (grid(through[:, 0], through[:, 1]) >= 8) & ~filled
    solid = np.maximum(filled.mean(axis=1), filled[:, 5:].mean(axis=1)) > 0.35
    solid &= (filled.sum(axis=1) >= 3) & (open_.sum(axis=1) < 2)
    steps = np.flatnonzero(np.diff(solid.astype(np.int64)))
    runs = [(a, b) for a, b in zip(steps[::2], steps[1::2], strict=True) if b - a >= 3]
    if not runs:
        return None
    return line.low + float(runs[0][0]) * BIN, line.low + float(runs[-1][1]) * BIN


def fitted_lines(points: Floats) -> list[Line]:
    """Every straight stretch of points seen from above, wall or not, the strongest first."""
    left, lines = _voxels(points, VOXEL), []
    for _ in range(MAX_LINES):
        guess = _strongest(left[:, :2]) if len(left) >= 30 else None
        found = _fit(left[:, :2], *guess) if guess else None
        if found is None:
            break
        lines.append(found[0])
        left = left[~(np.abs(found[0].distance(left[:, :2])) < 1.2 * ON_WALL)]
    return lines


def find_lines(points: Floats, start: Floats, end: Floats, top: float) -> list[Line]:
    """The walls as lines, the strongest first. `start` and `end` are the sight lines."""
    left = _voxels(points, VOXEL)
    lines: list[Line] = []
    least = 0.0
    for _ in range(3 * MAX_LINES):
        if len(left) < 30 or len(lines) == MAX_LINES:
            break
        guess = _strongest(left[:, :2])
        found = _fit(left[:, :2], *guess) if guess else None
        if found is None:
            break
        line, near = found
        votes = int(near.sum())
        least = least or max(25.0, 0.04 * votes)
        if votes < least:
            break
        twin = any(
            abs(float(line.along @ other.along)) > 0.985
            and abs(float(other.distance(line.centre))) < 2 * ON_WALL
            for other in lines
        )
        stretch = (
            None if twin else _wall_stretch(line, left[near], _seen_through(line, start, end), top)
        )
        if stretch:
            t = line.reach(left[:, :2])
            mine = left[(t >= stretch[0]) & (t <= stretch[1]), :2]
            again = _fit(mine, line.centre, line.along)
            if again:
                lines.append(again[0])
        left = left[~(np.abs(line.distance(left[:, :2])) < 1.2 * ON_WALL)]
    return lines


def _cross(a: Line, b: Line) -> Floats | None:
    system = np.array([a.normal, b.normal])
    if abs(float(np.linalg.det(system))) < 0.17:  # less than 10 degrees apart
        return None
    return np.asarray(np.linalg.solve(system, [a.normal @ a.centre, b.normal @ b.centre]))


def close_ends(lines: list[Line], size: float) -> list[Line]:
    """Where a wall ends and no other comes near, somebody missed a wall: close it there."""
    added: list[Line] = []
    for line in lines:
        for end, way in ((line.low, -1.0), (line.high, 1.0)):
            gaps = []
            for other in [*lines, *added]:
                crossing = _cross(line, other)
                if other is not line and crossing is not None:
                    gaps.append((float(line.reach(crossing)) - end) * way)
            if not any(-2 * BIN < gap < 0.2 * size for gap in gaps):
                # Its points give it a place but no evidence; the error is a guess, and a big one.
                added.append(
                    Line(line.at(end), _side(line.along), BIN, -size / 4, size / 4, seen=False)
                )
    return added


class Carving:
    """Which squares of the plan the photos saw through: between a photo and what it saw there
    was nothing."""

    def __init__(self, start: Floats, end: Floats, box: Floats) -> None:
        self.low = box[0]
        shape = np.ceil((box[1] - box[0]) / VOXEL).astype(int) + 1
        counts = np.zeros(int(shape[0] * shape[1]), dtype=np.int64)
        for t in np.linspace(0.0, 0.985, 150):
            cell = np.floor((start + (end - start) * t - self.low) / VOXEL).astype(np.int64)
            good = np.all((cell >= 0) & (cell < shape), axis=1)
            flat = cell[good, 0] * shape[1] + cell[good, 1]
            counts += np.bincount(flat, minlength=len(counts))
        crossed = counts[counts > 0]
        enough = max(4.0, 0.03 * float(np.median(crossed))) if len(crossed) else 1.0
        self.free = (counts >= enough).reshape(shape)
        x, y = np.meshgrid(*(np.arange(n) for n in shape), indexing="ij")
        self.x = self.low[0] + (x + 0.5) * VOXEL
        self.y = self.low[1] + (y + 0.5) * VOXEL

    def share(self, cell: Polygon) -> float:
        inside = shapely.contains_xy(cell, self.x, self.y)
        if inside.any():
            return float(self.free[inside].mean())
        spot = cell.representative_point()
        at = np.floor((np.array([spot.x, spot.y]) - self.low) / VOXEL).astype(int)
        return float(self.free[tuple(np.clip(at, 0, np.array(self.free.shape) - 1))])


def _up_to_the_wall(lines: list[Line], start: Floats, end: Floats, upper: Floats) -> Floats:
    """Where each sight line leaves the room: what is seen through a window or a door is not the
    room, and there is wall above them."""
    nearest = np.ones(len(start))
    for line in lines:
        t = np.floor(line.reach(upper[np.abs(line.distance(upper)) < 1.5 * ON_WALL]) / BIN)
        # One empty square between two of wall is wall too.
        wall = np.unique(np.concatenate([t, np.intersect1d(t + 1, t - 1)]))
        a, b = line.distance(start), line.distance(end)
        cross = (a * b < 0) & (np.minimum(np.abs(a), np.abs(b)) > 2 * ON_WALL)
        share = np.where(cross, a / np.where(cross, a - b, 1.0), 1.0)
        spot = np.floor(line.reach(start + (end - start) * share[:, None]) / BIN)
        nearest = np.where(cross & np.isin(spot, wall), np.minimum(nearest, share), nearest)
    return np.asarray(start + (end - start) * nearest[:, None])


def _support(line: Line, a: Floats, b: Floats, plan: Floats, least: int = 2) -> float:
    """Part of the stretch a-b with points on it."""
    length = float(np.linalg.norm(b - a))
    bins = max(round(length / BIN), 1)
    unit = (b - a) / max(length, 1e-9)
    t = (plan[np.abs(line.distance(plan)) < 1.5 * ON_WALL] - a) @ unit / length * bins
    counts = np.bincount(np.floor(t[(t >= 0) & (t < bins)]).astype(np.int64), minlength=bins)
    return float((counts >= least).mean())


def _line_of(lines: list[Line], a: Floats, b: Floats) -> int:
    return int(np.argmin([abs(ln.distance(a)) + abs(ln.distance(b)) for ln in lines]))


def _choose_cells(
    cells: list[Polygon], shares: list[float], lines: list[Line], upper: Floats, cameras: Floats
) -> list[int]:
    """Start where the person stood and spread through what the photos saw through, without
    crossing a wall: what is seen through a door is not this room. Then move the border to walls
    that were seen: the space behind a tall oven is still room."""
    borders: dict[tuple[int, int], tuple[float, float]] = {}
    outer = [0.0] * len(cells)
    for i, cell in enumerate(cells):
        whole = cell.length
        for j, other in enumerate(cells):
            if i == j or not cell.intersects(other):
                continue
            shared = cell.intersection(other)
            if shared.length < 1e-6:
                continue
            whole -= shared.length
            if i < j:
                ends = np.array(shapely.get_coordinates(shapely.line_merge(shared)))
                a, b = ends[0], ends[-1]
                support = _support(lines[_line_of(lines, a, b)], a, b, upper, least=1)
                borders[(i, j)] = (float(shared.length), support)
        outer[i] = max(whole, 0.0)
    inside = [bool(shapely.contains_xy(cell, cameras[:, 0], cameras[:, 1]).any()) for cell in cells]
    pending = [i for i, value in enumerate(inside) if value]
    while pending:
        here = pending.pop()
        for pair, (_, support) in borders.items():
            if here in pair and support < 0.5:
                other = pair[0] if pair[1] == here else pair[1]
                if not inside[other] and shares[other] >= 0.5:
                    inside[other] = True
                    pending.append(other)

    def cost(i: int, value: bool) -> float:
        area = float(cells[i].area)
        total = area * (1 - shares[i]) + outer[i] if value else area * shares[i]
        for (a, b), (length, support) in borders.items():
            other = b if a == i else a if b == i else None
            if other is not None and inside[other] != value:
                total += length * (1 - support)
        return total

    for _ in range(4 * len(cells)):
        gains = [cost(i, inside[i]) - cost(i, not inside[i]) for i in range(len(cells))]
        best = int(np.argmax(gains))
        if gains[best] <= 1e-9:
            break
        inside[best] = not inside[best]
    return [i for i, value in enumerate(inside) if value]


def trace(
    points: Floats, cameras: Floats, sightings: Ints, top: float
) -> tuple[list[Side], list[Line]]:
    """The sides of the room, clockwise seen from above, and all the walls that were found."""
    walls = points[(points[:, 2] > 0.05) & (points[:, 2] < top - 0.05)]
    lines = find_lines(walls, cameras[sightings[:, 1]], points[sightings[:, 0]], top)
    failure = ScanError(
        "ROOM_NOT_CLOSED", "No se alcanzó a ver el contorno de la pieza. Faltan fotos de los muros."
    )
    if len(lines) < 2:
        raise failure
    ends = np.array([ln.at(t) for ln in lines for t in (ln.low, ln.high)])
    size = float(np.linalg.norm(ends.max(axis=0) - ends.min(axis=0)))
    lines += close_ends(lines, size)
    box = np.array([ends.min(axis=0) - 0.3, ends.max(axis=0) + 0.3])
    frame = shapely.box(*box[0], *box[1])
    cuts = [LineString([ln.at(-3 * size), ln.at(3 * size)]).intersection(frame) for ln in lines]
    net = shapely.unary_union([frame.exterior, *cuts])
    cells = [cell for cell in shapely.polygonize([net]).geoms if cell.area > 1e-6]
    upper = walls[walls[:, 2] > ABOVE_FURNITURE * top, :2]
    start, end = cameras[sightings[:, 1], :2], points[sightings[:, 0], :2]
    seen = [line for line in lines if line.seen]
    carving = Carving(start, _up_to_the_wall(seen, start, end, upper), box)
    chosen = _choose_cells(cells, [carving.share(c) for c in cells], lines, upper, cameras)
    room = shapely.unary_union([cells[i] for i in chosen]) if chosen else Polygon()
    if room.geom_type == "MultiPolygon":
        middle = Point(*np.median(cameras[:, :2], axis=0))
        room = max(room.geoms, key=lambda part: (part.contains(middle), part.area))
    if room.geom_type != "Polygon" or room.is_empty:
        raise failure
    ring = shapely.get_coordinates(shapely.orient_polygons(room, exterior_cw=True).exterior)
    order: list[int] = []
    for a, b in zip(ring[:-1], ring[1:], strict=True):
        index = _line_of(lines, a, b)
        if not order or order[-1] != index:
            order.append(index)
    if len(order) > 1 and order[0] == order[-1]:
        order.pop()
    corners = [
        _cross(lines[a], lines[b]) for a, b in zip(order, order[1:] + order[:1], strict=True)
    ]
    if len(order) < 3 or any(c is None for c in corners):
        raise failure
    found = [c for c in corners if c is not None]
    plan = walls[:, :2]
    sides = [
        Side(lines[i], start, end, _support(lines[i], start, end, plan) if lines[i].seen else 0.0)
        for i, start, end in zip(order, found[-1:] + found[:-1], found, strict=True)
    ]
    return sides, lines


def corner_sigma(a: Line, b: Line, point: Floats) -> float:
    """Both walls can be off; where they cross, the errors add up, more so if they are nearly
    parallel."""
    inverse = np.linalg.inv(np.array([a.normal, b.normal]))
    spread = inverse @ np.diag([a.sigma_at(point) ** 2, b.sigma_at(point) ** 2]) @ inverse.T
    return float(np.linalg.eigvalsh(spread)[-1] ** 0.5)
