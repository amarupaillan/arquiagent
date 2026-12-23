"""Own reader of the model COLMAP leaves on disk: cameras.bin, images.bin and points3D.bin.

Format of COLMAP 4.2.1 (doc/format.rst and reconstruction_io_binary.cc), little endian. Every read
is checked against what is left of the file."""

from __future__ import annotations

import struct
from pathlib import Path
from typing import Any

import numpy as np

from model_worker.errors import ScanError
from model_worker.scene import Ints, Scene, View, rotation_matrix

MAX_FILE_BYTES = 1024 * 1024 * 1024
# Model id: how many parameters it has, and how many of the first ones are focal lengths.
_CAMERAS = {
    0: (3, 1),  # SIMPLE_PINHOLE
    1: (4, 2),  # PINHOLE
    2: (4, 1),  # SIMPLE_RADIAL
    3: (5, 1),  # RADIAL
    4: (8, 2),  # OPENCV
    5: (8, 2),  # OPENCV_FISHEYE
    6: (12, 2),  # FULL_OPENCV
}


def _bad(path: Path) -> ScanError:
    return ScanError("BAD_MODEL", f"COLMAP dejó un archivo que no se entiende: {path.name}.")


class _Reader:
    def __init__(self, path: Path) -> None:
        self.path = path
        if not path.is_file() or path.stat().st_size > MAX_FILE_BYTES:
            raise _bad(path)
        self.data = path.read_bytes()
        self.at = 0

    def take(self, layout: str) -> tuple[Any, ...]:
        size = struct.calcsize("<" + layout)
        if self.at + size > len(self.data):
            raise _bad(self.path)
        values = struct.unpack_from("<" + layout, self.data, self.at)
        self.at += size
        return values

    def skip(self, size: int) -> None:
        if self.at + size > len(self.data):
            raise _bad(self.path)
        self.at += size

    def text(self) -> str:
        end = self.data.find(b"\0", self.at, self.at + 256)
        if end < 0:
            raise _bad(self.path)
        found = self.data[self.at : end]
        self.at = end + 1
        return found.decode("utf-8", "replace")

    def done(self) -> None:
        if self.at != len(self.data):
            raise _bad(self.path)


def _cameras(path: Path) -> dict[int, tuple[int, int, float]]:
    file = _Reader(path)
    found = {}
    for _ in range(file.take("Q")[0]):
        camera, model, width, height = file.take("IiQQ")
        if model not in _CAMERAS:
            raise _bad(path)
        params, focals = _CAMERAS[model]
        values = file.take(f"{params}d")
        found[camera] = (width, height, sum(values[:focals]) / focals)
    file.done()
    return found


def _views(path: Path, cameras: dict[int, tuple[int, int, float]]) -> dict[int, View]:
    file = _Reader(path)
    found = {}
    for _ in range(file.take("Q")[0]):
        image, *pose, camera = file.take("I7dI")
        name = file.text()
        file.skip(24 * file.take("Q")[0])  # the points come from points3D.bin
        turn, move = np.array(pose[:4]), np.array(pose[4:])
        if camera not in cameras or not np.isfinite(pose).all() or not turn.any():
            raise _bad(path)
        width, height, focal = cameras[camera]
        # The file says how to go from the world to the camera. The scene wants the way back.
        rotation = rotation_matrix(turn).T
        found[image] = View(name, width, height, focal, rotation, -rotation @ move)
    file.done()
    return found


def read_model(folder: Path, engine: tuple[str, str]) -> Scene:
    views = _views(folder / "images.bin", _cameras(folder / "cameras.bin"))
    order = sorted(views, key=lambda image: views[image].file)
    index = {image: i for i, image in enumerate(order)}
    path = folder / "points3D.bin"
    file = _Reader(path)
    points: list[tuple[float, ...]] = []
    sightings: set[tuple[int, int]] = set()
    for _ in range(file.take("Q")[0]):
        _, x, y, z, *_, length = file.take("Q3d3BdQ")
        if length > len(file.data):
            raise _bad(path)
        track = file.take(f"{2 * length}I")
        for image in track[::2]:
            if image not in index:
                raise _bad(path)
            sightings.add((len(points), index[image]))
        points.append((x, y, z))
    file.done()
    pairs: Ints = np.array(sorted(sightings), dtype=np.int64).reshape(-1, 2)
    return Scene(
        views=[views[image] for image in order],
        points=np.array(points, dtype=np.float64).reshape(-1, 3),
        sightings=pairs,
        engine=engine,
    )


def biggest_model(folder: Path) -> Path | None:
    """COLMAP leaves one folder per group of photos that fit together."""
    models = [p for p in sorted(folder.iterdir()) if (p / "images.bin").is_file()]
    if not models:
        return None
    return max(models, key=lambda p: int(_Reader(p / "images.bin").take("Q")[0]))
