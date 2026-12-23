"""Puts the steps together: size, vertical and floor, outline, ceiling, holes, boxes, photos."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
import shapely
from shapely.geometry import Polygon

from model_worker.contract import (
    Box,
    Ceiling,
    Corner,
    Engine,
    Opening,
    Photo,
    Point3,
    ScanGeometry,
    Wall,
    Warning_,
)
from model_worker.errors import ScanError
from model_worker.geometry.boxes import Bulk, find_boxes
from model_worker.geometry.doubts import doubts, reflections
from model_worker.geometry.key_photos import choose
from model_worker.geometry.openings import Hole, find_openings
from model_worker.geometry.outline import BIN, ON_WALL, Side, corner_sigma, trace
from model_worker.geometry.upright import FLOOR_BAND, guess_up, levels, stand_up, upside_down_signs
from model_worker.scene import Bools, Floats, Ints, Scene, quaternion

UNIT = 0.7
"""1 is this part of the median distance from a photo to what it saw: about 2 m in a kitchen. All
the lengths of this package are in that unit, so the size of the input does not matter."""
MIN_POINTS = 600
FEW_POINTS = 2500
MIN_VIEWS = 5
MAX_POINTS = 60_000
WEAK_WALL = 0.5
MIN_SHOWN = 5
"""A photo shows a thing if it saw this many of its points."""

FEW_POINTS_ERROR = "Se reconocieron muy pocos puntos en las fotos. Hay que escanear de nuevo."


def _without_strays(points: Floats) -> Bools:
    """Points with almost nobody around are mistakes of the matching."""
    size = 0.15
    cells = np.floor(points / size).astype(np.int64)
    cells -= cells.min(axis=0) - 1
    shape = cells.max(axis=0) + 2
    if float(np.prod(shape.astype(np.float64))) > 1e12:
        return np.zeros(len(points), dtype=np.bool_)
    weight = np.array([shape[1] * shape[2], shape[2], 1])
    keys, owner, counts = np.unique(cells @ weight, return_inverse=True, return_counts=True)
    around = np.zeros(len(keys), dtype=np.int64)
    for step in np.ndindex(3, 3, 3):
        other = keys + (np.array(step) - 1) @ weight
        at = np.minimum(np.searchsorted(keys, other), len(keys) - 1)
        around += np.where(keys[at] == other, counts[at], 0)
    mine = around[owner.ravel()]
    return np.asarray(mine >= max(4.0, 0.12 * float(np.median(mine))))


@dataclass(frozen=True)
class _Cloud:
    points: Floats
    sightings: Ints

    def keep(self, mask: Bools) -> _Cloud:
        renumber = np.cumsum(mask) - 1
        sightings = self.sightings[mask[self.sightings[:, 0]]]
        return _Cloud(
            self.points[mask], np.column_stack([renumber[sightings[:, 0]], sightings[:, 1]])
        )


def _clean(scene: Scene, seed: int) -> tuple[_Cloud, Floats]:
    """Points, cameras and size, in the unit of this package."""
    if len(scene.points) < MIN_POINTS or not len(scene.sightings):
        raise ScanError("FEW_POINTS", FEW_POINTS_ERROR)
    if len(scene.views) < MIN_VIEWS:
        raise ScanError("FEW_PHOTOS_PLACED", "Casi ninguna foto calzó con las demás.")
    cameras = np.array([v.position for v in scene.views])
    if not (np.isfinite(scene.points).all() and np.isfinite(cameras).all()):
        raise ScanError("BAD_MODEL", "La reconstrucción entregó números que no sirven.")
    cloud = _Cloud(scene.points, scene.sightings)
    if len(cloud.points) > MAX_POINTS:
        mask = np.zeros(len(cloud.points), dtype=np.bool_)
        chosen = np.random.default_rng(seed).choice(len(mask), MAX_POINTS, replace=False)
        mask[chosen] = True
        cloud = cloud.keep(mask)
    gap = cloud.points[cloud.sightings[:, 0]] - cameras[cloud.sightings[:, 1]]
    unit = UNIT * float(np.median(np.linalg.norm(gap, axis=1))) if len(gap) else 0.0
    if unit <= 0:
        raise ScanError("BAD_MODEL", "La reconstrucción entregó números que no sirven.")
    middle = np.median(cameras, axis=0)
    cloud = _Cloud((cloud.points - middle) / unit, cloud.sightings)
    cloud = cloud.keep(np.linalg.norm(cloud.points, axis=1) < 20)
    cloud = cloud.keep(_without_strays(cloud.points)) if len(cloud.points) else cloud
    if len(cloud.points) < MIN_POINTS:
        raise ScanError("FEW_POINTS", FEW_POINTS_ERROR)
    return cloud, (cameras - middle) / unit


def _ceiling(points: Floats, sides: list[Side], eye: float) -> tuple[float, float] | None:
    """The highest level above the photos that covers a good part of the room."""
    room = Polygon([s.start for s in sides]).buffer(-ON_WALL)
    inside = points[shapely.contains_xy(room, points[:, 0], points[:, 1])]
    high = inside[inside[:, 2] > eye + 0.1]
    if len(high) < 30:
        return None
    top = float(np.quantile(high[:, 2], 0.995))
    heights, areas = levels(high, eye + 0.1, top + FLOOR_BAND)
    if not len(areas):
        return None
    height = float(heights[int(np.argmax(areas))])
    flat = high[np.abs(high[:, 2] - height) < 1.5 * FLOOR_BAND]
    if not len(flat):
        return None
    height = float(np.median(flat[:, 2]))
    flat = high[np.abs(high[:, 2] - height) < 1.5 * FLOOR_BAND]
    # In big squares, so that a few points per square are enough.
    square = 0.25
    covered = len(np.unique(np.floor(flat[:, :2] / square), axis=0)) * square**2
    above = float((high[:, 2] > height + 0.08).mean())
    if covered < 0.3 * room.area or above > 0.03:
        return None  # a hood or a duct is flat too
    return float(flat[:, 2].mean()), float(flat[:, 2].std() / (covered / BIN**2) ** 0.5)


def _seen_corner(corner: Floats, a: Side, b: Side, plan: Floats) -> bool:
    """Both walls have points next to the corner."""
    near = plan[np.linalg.norm(plan - corner, axis=1) < 1.5 * BIN + ON_WALL]
    for side in (a, b):
        beside = near[np.abs(side.line.distance(near)) < 1.5 * ON_WALL]
        # Points of the other wall do not count: they have to spread along this one.
        along = side.line.reach(beside[np.abs(side.line.distance(beside)) < ON_WALL])
        if not side.line.seen or len(beside) < 3 or not len(along) or np.ptp(along) <= BIN / 2:
            return False
    return True


def _room_axes(sides: list[Side]) -> tuple[list[Side], Floats, Floats]:
    """The longest wall goes first, from the origin along +y. The rest follows clockwise."""
    lengths = [float(np.linalg.norm(s.end - s.start)) for s in sides]
    first = int(np.argmax(lengths))
    sides = sides[first:] + sides[:first]
    y = (sides[0].end - sides[0].start) / lengths[first]
    return sides, np.array([[y[1], -y[0]], y]), sides[0].start


def _names(ids: list[str]) -> str:
    return ", ".join(ids)


def _warnings(
    walls: list[Wall],
    corners: list[Corner],
    sides: list[Side],
    ceiling: Ceiling | None,
    points: int,
    left_out: int,
    reasons: list[str],
    upside_down: bool,
) -> list[Warning_]:
    found: list[Warning_] = []

    def warn(code: str, ids: list[str], message: str) -> None:
        found.append(Warning_.model_validate({"code": code, "ids": ids, "message": message}))

    weak = [w.id for w in walls if w.support < WEAK_WALL]
    if weak:
        warn("WALL_WEAK", weak, "Hay muros que casi no se vieron. Conviene medirlos con huincha.")
    unseen = [c.id for c in corners if not c.seen]
    if unseen:
        warn(
            "CORNER_NOT_SEEN",
            unseen,
            "Hay esquinas que no se vieron. Salen de alargar los muros vecinos.",
        )
    guessed = [w.id for w, s in zip(walls, sides, strict=True) if not s.line.seen]
    if guessed:
        warn(
            "ROOM_NOT_CLOSED",
            guessed,
            "El contorno no cerró con lo que se vio. Se cerró donde terminan los muros vecinos.",
        )
    if reasons:
        why = "; ".join(reasons)
        warn("ROOM_DOUBTFUL", [], f"Hay que comparar el contorno con la pieza: {why}.")
    if upside_down:
        warn(
            "ROOM_DOUBTFUL",
            [],
            "No se pudo confirmar que las fotos estén derechas. Si están de cabeza, la pieza sale "
            "al revés, con el cielo por piso.",
        )
    if ceiling is None:
        warn("CEILING_NOT_SEEN", [], "No se vio el cielo. Falta su altura.")
    if points < FEW_POINTS:
        warn("FEW_POINTS", [], "Se reconocieron pocos puntos. Las medidas pueden tener más error.")
    if left_out > 0:
        warn("PHOTOS_NOT_PLACED", [], f"{left_out} fotos no calzaron con las demás y no se usaron.")
    return found


def build_geometry(scene: Scene, *, seed: int = 0, photos_sent: int | None = None) -> ScanGeometry:
    """Raises `ScanError` when there is no room to be found. What was not seen becomes a
    warning."""
    cloud, cameras = _clean(scene, seed)
    basis, floor = stand_up(cloud.points, cameras, guess_up(scene))
    drop = np.array([0.0, 0.0, floor])
    points, cameras = cloud.points @ basis.T - drop, cameras @ basis.T - drop
    above = points[:, 2] > -0.1
    cloud = _Cloud(points, cloud.sightings).keep(np.asarray(above))
    points, sightings = cloud.points, cloud.sightings
    eye = float(np.median(cameras[:, 2]))

    reach = float(np.quantile(points[:, 2], 0.98))
    ghosts = reflections(points, cameras, sightings, reach)
    if ghosts.any():
        cloud = cloud.keep(~ghosts)
        points, sightings = cloud.points, cloud.sightings
    sides, lines = trace(points, cameras, sightings, reach)
    upright = points[(points[:, 2] > 0.05) & (points[:, 2] < reach - 0.05), :2]
    reasons = doubts(sides, lines, upright, cameras).reasons(reach)
    if ghosts.any():
        reasons.append(
            "parece haber un espejo; se descontó lo que se ve en él, y puede figurar como ventana"
        )
    flat = _ceiling(points, sides, eye)
    top = flat[0] if flat else reach

    sides, turn, origin = _room_axes(sides)
    holes = find_openings(sides, points, cameras, sightings, top, flat is not None)
    noise = float(np.median([s.line.spread for s in sides]))
    bulks = find_boxes(sides, points, flat[0] if flat else None, noise)

    def place(p: Floats) -> Point3:
        x, y = turn @ (p[:2] - origin)
        return Point3(x=float(x), y=float(y), z=float(p[2]))

    room = Polygon([s.start for s in sides])
    within = shapely.contains_xy(room, points[:, 0], points[:, 1])
    away = shapely.distance(room.exterior, shapely.points(points[within, :2]))
    signs = upside_down_signs(
        points[within],
        away,
        eye,
        top,
        sum(h.bottom < 0.05 * top and h.bottom + h.height < 0.92 * top for h in holes),
        sum(h.bottom > 0.08 * top and h.bottom + h.height > 0.95 * top for h in holes),
    )
    told = scene.up is not None or any(v.orientation for v in scene.views)
    upside_down = signs < 0 or (signs == 0 and not told)

    corners: list[Corner] = []
    for i, side in enumerate(sides):
        before = sides[i - 1]
        spot = place(np.append(side.start, 0.0))
        corners.append(
            Corner(
                id=f"c{i + 1}",
                x=spot.x,
                y=spot.y,
                sigma=corner_sigma(before.line, side.line, side.start),
                seen=_seen_corner(side.start, before, side, points[points[:, 2] > 0.05, :2]),
            )
        )
    walls = [
        Wall.model_validate(
            {
                "id": f"m{i + 1}",
                "from": f"c{i + 1}",
                "to": f"c{(i + 1) % len(sides) + 1}",
                "support": side.support,
                "sigma": side.line.offset_sigma,
            }
        )
        for i, side in enumerate(sides)
    ]
    ceiling = Ceiling(height=flat[0], sigma=flat[1]) if flat else None
    counts = _shown(sides, holes, bulks, points, sightings, len(cameras))
    level = _turn_up(turn) @ basis
    names = [w.id for w in walls]
    names += [f"v{i + 1}" for i in range(len(holes))] + [f"b{i + 1}" for i in range(len(bulks))]
    photos = _photos(scene, cameras, level, counts, names, place)
    angle_shift = float(np.degrees(np.arctan2(turn[1, 0], turn[0, 0])))
    geometry = ScanGeometry(
        version=1,
        units="scan",
        engine=Engine(name=scene.engine[0][:60], version=scene.engine[1][:60]),
        corners=corners,
        walls=walls,
        ceiling=ceiling,
        openings=[
            Opening(
                id=f"v{i + 1}",
                wall=f"m{h.side + 1}",
                offset=h.offset,
                width=h.width,
                bottom=h.bottom,
                height=h.height,
                sigma=h.sigma,
                hint=h.hint,
            )
            for i, h in enumerate(holes)
        ],
        boxes=[
            Box(
                id=f"b{i + 1}",
                center=place(b.centre),
                width=b.width,
                depth=b.depth,
                height=b.height,
                angle=round((b.angle + angle_shift) % 360, 3) % 360,
                sigma=b.sigma,
                photos=[p.id for p in photos if f"b{i + 1}" in p.sees][:200],
            )
            for i, b in enumerate(bulks)
        ],
        photos=photos,
        warnings=_warnings(
            walls,
            corners,
            sides,
            ceiling,
            len(points),
            (photos_sent or len(scene.views)) - len(scene.views),
            reasons,
            upside_down,
        ),
    )
    return geometry


def _turn_up(turn: Floats) -> Floats:
    """The turn of the plan, as a turn of the space."""
    full = np.eye(3)
    full[:2, :2] = turn
    return full


def _shown(
    sides: list[Side],
    holes: list[Hole],
    bulks: list[Bulk],
    points: Floats,
    sightings: Ints,
    views: int,
) -> Ints:
    """Photos × things: how many points of each wall, hole and box each photo saw."""
    columns: list[Ints] = []

    def count(members: Bools) -> Ints:
        return np.bincount(sightings[members[sightings[:, 0]], 1], minlength=views)

    for side in sides:
        length = float(np.linalg.norm(side.end - side.start))
        unit = (side.end - side.start) / length
        t = (points[:, :2] - side.start) @ unit
        close = np.abs(side.line.distance(points[:, :2])) < 1.5 * ON_WALL
        columns.append(count(np.asarray(close & (t > 0) & (t < length))))
    columns.extend(h.views for h in holes)
    for bulk in bulks:
        mask = np.zeros(len(points), dtype=np.bool_)
        mask[bulk.members] = True
        columns.append(count(mask))
    counts = np.column_stack(columns)
    # A thing that every photo saw badly is still in the one that saw it best.
    least = np.minimum(MIN_SHOWN, np.maximum(counts.max(axis=0), 1))
    return np.where(counts >= least, counts, 0)


def _photos(
    scene: Scene,
    cameras: Floats,
    level: Floats,
    counts: Ints,
    names: list[str],
    place: Callable[[Floats], Point3],
) -> list[Photo]:
    turns = [level @ v.rotation for v in scene.views]
    keys = set(choose(counts, cameras, np.array([t[:, 2] for t in turns])))
    return [
        Photo(
            id=f"f{i + 1}",
            file=view.file,
            width_px=view.width_px,
            height_px=view.height_px,
            position=place(cameras[i]),
            rotation=quaternion(turns[i]),
            focal_px=view.focal_px,
            key=i in keys,
            sees=[name for name, n in zip(names, counts[i], strict=True) if n][:200],
        )
        for i, view in enumerate(scene.views)
    ]
