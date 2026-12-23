"""What every source of camera positions hands over: the photos in space, the points and which
photo saw which point. Any origin, any turn, any size."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Any

import numpy as np
from numpy.typing import NDArray

Floats = NDArray[np.float64]
Ints = NDArray[np.int64]
Bools = NDArray[np.bool_]


@dataclass(frozen=True)
class View:
    """A photo placed in space. `rotation` takes camera axes (x right, y down, z forward) to the
    world; `position` is the centre of the camera."""

    file: str
    width_px: int
    height_px: int
    focal_px: float
    rotation: Floats
    position: Floats
    orientation: int | None = None
    """EXIF orientation of the file, when it says it."""


@dataclass(frozen=True)
class Scene:
    views: list[View]
    points: Floats
    """n × 3."""
    sightings: Ints
    """m × 2: index of the point, index of the view that saw it."""
    engine: tuple[str, str]
    up: Floats | None = None
    """Only when the phone measured gravity."""

    def with_orientations(self, turns: Mapping[str, int | None]) -> Scene:
        return replace(self, views=[replace(v, orientation=turns.get(v.file)) for v in self.views])

    def with_points(self, points: Floats, seen_by: Ints, engine: str) -> Scene:
        """The same photos with more points, each one seen by one view."""
        first = len(self.points)
        extra = np.column_stack([np.arange(first, first + len(points)), seen_by])
        return Scene(
            views=self.views,
            points=np.vstack([self.points, points]),
            sightings=np.vstack([self.sightings, extra]),
            engine=(f"{self.engine[0]}+{engine}"[:60], self.engine[1]),
            up=self.up,
        )


def quaternion(rotation: Floats) -> list[float]:
    """Rotation matrix to a unit quaternion [w, x, y, z]."""
    m = rotation
    # The eigenvector of the largest eigenvalue: no special cases when the trace is small.
    k: Any = np.array(
        [
            [m[0, 0] + m[1, 1] + m[2, 2], m[2, 1] - m[1, 2], m[0, 2] - m[2, 0], m[1, 0] - m[0, 1]],
            [0, m[0, 0] - m[1, 1] - m[2, 2], m[1, 0] + m[0, 1], m[0, 2] + m[2, 0]],
            [0, 0, m[1, 1] - m[0, 0] - m[2, 2], m[2, 1] + m[1, 2]],
            [0, 0, 0, m[2, 2] - m[0, 0] - m[1, 1]],
        ]
    )
    _, vectors = np.linalg.eigh(k, UPLO="U")
    q = vectors[:, 3]
    return [float(v) for v in (q if q[0] >= 0 else -q)]


def rotation_matrix(q: Any) -> Floats:
    """Quaternion [w, x, y, z], of any length but zero, to a rotation matrix."""
    w, x, y, z = np.asarray(q, dtype=np.float64) / np.linalg.norm(q)
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
            [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
            [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )
