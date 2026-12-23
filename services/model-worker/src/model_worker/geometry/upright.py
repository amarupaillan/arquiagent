"""Which way is up, and where the floor is.

A flat surface seen from its side is a line: when the cloud is measured along the true vertical,
floor, ceiling and counters pile up in a few heights. So the vertical is the direction that piles
the points up the most, near the one the photos suggest."""

from __future__ import annotations

import numpy as np

from model_worker.errors import ScanError
from model_worker.scene import Floats, Scene

FLOOR_BAND = 0.02
CELL = 0.1
MIN_LEVEL_CELLS = 15


# Which way is down in the stored pixels (x right, y down), for each EXIF orientation. COLMAP
# reads the pixels as they are, without turning them.
_DOWN = {1: (0.0, 1.0, 0.0), 3: (0.0, -1.0, 0.0), 6: (1.0, 0.0, 0.0), 8: (-1.0, 0.0, 0.0)}


def guess_up(scene: Scene) -> Floats:
    """People hold the phone level: over many photos turned every way, only the axis that points
    up or down stays put. EXIF says which axis; without it the photo is taken as standing."""
    if scene.up is not None:
        return scene.up / np.linalg.norm(scene.up)
    known = [v.rotation @ np.array(_DOWN[v.orientation]) for v in scene.views if v.orientation]
    if len(known) >= 0.5 * len(scene.views):
        down = np.mean(known, axis=0)
    else:
        turns = np.array([v.rotation for v in scene.views])
        x, y = turns[:, :, 0].mean(axis=0), turns[:, :, 1].mean(axis=0)
        # Pixels stored on their side, the usual way for a phone in portrait, have down along x.
        down = y if np.linalg.norm(y) >= np.linalg.norm(x) else x
    size = float(np.linalg.norm(down))
    if size < 0.2:
        raise ScanError("FLOOR_NOT_SEEN", "No se pudo saber hacia dónde es arriba en las fotos.")
    return np.asarray(-down / size)


def upside_down_signs(
    points: Floats, sides_away: Floats, eye: float, top: float, doors: int, hanging: int
) -> int:
    """More than zero: the room stands. Less: it seems to be on its head. Zero: nobody knows.

    People hold the phone above the middle of the room, furniture stands on the floor, and doors
    start there too."""
    middle = points[(sides_away > 0.15) & (points[:, 2] > 0.1 * top) & (points[:, 2] < 0.9 * top)]
    signs = int(eye > 0.53 * top) - int(eye < 0.47 * top)
    if len(middle) >= 100:
        low = float((middle[:, 2] < 0.5 * top).mean())
        signs += int(low > 0.6) - int(low < 0.4)
    return signs + int(doors > hanging) - int(hanging > doors)


def _basis(up: Floats) -> Floats:
    """Rotation that takes `up` to +z. Rows are the new axes."""
    helper = np.eye(3)[int(np.argmin(np.abs(up)))]
    x = np.cross(helper, up)
    x /= np.linalg.norm(x)
    return np.array([x, np.cross(up, x), up])


def _pile(points: Floats, ups: Floats, bin_size: float) -> Floats:
    heights = points @ ups.T
    bins = np.floor((heights - heights.min()) / bin_size).astype(np.int64)
    wide = int(bins.max()) + 1
    flat = bins + np.arange(len(ups)) * wide
    counts = np.bincount(flat.ravel(), minlength=wide * len(ups)).reshape(len(ups), wide)
    return np.asarray((counts.astype(np.float64) ** 2).sum(axis=1))


def refine_up(points: Floats, up: Floats) -> Floats:
    for reach, step, bin_size in ((24.0, 3.0, 0.05), (3.0, 0.5, 0.02), (0.5, 0.1, 0.01)):
        tilt = np.tan(np.radians(np.arange(-reach, reach + step / 2, step)))
        a, b = (grid.ravel() for grid in np.meshgrid(tilt, tilt))
        basis = _basis(up)
        ups = up + a[:, None] * basis[0] + b[:, None] * basis[1]
        ups /= np.linalg.norm(ups, axis=1)[:, None]
        up = ups[int(np.argmax(_pile(points, ups, bin_size)))]
    return up


def level_area(points: Floats, height: float) -> int:
    """How many squares of floor plan have a point at this height."""
    near = points[np.abs(points[:, 2] - height) < FLOOR_BAND, :2]
    return len(np.unique(np.floor(near / CELL).astype(np.int64), axis=0))


def levels(points: Floats, low: float, high: float) -> tuple[Floats, Floats]:
    """Heights from `low` to `high` and the area at each one, without what the walls add."""
    heights = np.arange(low, high, FLOOR_BAND / 2)
    areas = np.array([level_area(points, h) for h in heights], dtype=np.float64)
    return heights, areas - (np.median(areas) if len(areas) else 0.0)


def _fit_floor(points: Floats, height: float) -> tuple[Floats, float]:
    """Least squares over the points of the floor: its normal and its height at the origin."""
    normal, offset = np.array([0.0, 0.0, 1.0]), height
    for _ in range(3):
        near = points[np.abs(points @ normal - offset) < FLOOR_BAND]
        centre = near.mean(axis=0)
        normal = np.linalg.svd(near - centre, full_matrices=False)[2][2]
        normal = normal if normal[2] > 0 else -normal
        offset = float(centre @ normal)
    return normal, offset


def stand_up(points: Floats, cameras: Floats, up: Floats) -> tuple[Floats, float]:
    """Rotation to a level room, and the height of its floor in it."""
    basis = _basis(refine_up(points, up))
    level = points @ basis.T
    eye = float(np.median((cameras @ basis.T)[:, 2]))
    heights, areas = levels(level, float(np.quantile(level[:, 2], 0.001)) - 0.05, eye - 0.2)
    if not len(areas) or areas.max() < MIN_LEVEL_CELLS:
        raise ScanError("FLOOR_NOT_SEEN", "No se vio el piso. Falta sacar fotos hacia abajo.")
    # The lowest of the big ones: a counter can be better seen than the floor.
    first = int(np.argmax(areas >= 0.35 * areas.max()))
    first += int(np.argmax(areas[first : first + 5]))
    normal, _ = _fit_floor(level, float(heights[first]))
    basis = _basis(normal) @ basis
    level = points @ basis.T
    floor = float(np.median(level[np.abs(level[:, 2] - heights[first]) < 3 * FLOOR_BAND, 2]))
    band = level[np.abs(level[:, 2] - floor) < FLOOR_BAND, 2]
    return basis, float(band.mean()) if len(band) else floor
