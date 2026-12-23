"""The optional step that fills blank walls and ceilings: more points, from the same photos.

Where it runs is a setting: nowhere (the default), a command of this machine, or a function in
Modal. Both get the photos with their positions and give back points in their own frame, which are
then fitted to the photos already placed."""

from __future__ import annotations

import contextlib
import io
import json
import logging
import shutil
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from model_worker.photos import PhotoFile
from model_worker.process import MIB, Caps, ProgramError, run
from model_worker.scene import Floats, Scene

log = logging.getLogger(__name__)

MAX_VIEWS = 40
"""Spread along the walk. More do not fit in a graphics card of 24 GB."""
MAX_POINTS = 2_000_000
MAX_RESULT_BYTES = 256 * MIB
_ARRAYS = ("points", "seen_by", "rotations", "positions")

MODAL_APP = "arquiagent-scan-dense"
MODAL_FUNCTION = "densify"
MODAL_USD_PER_SECOND = 0.000294
"""An L4 with 4 cores and 16 GiB, from modal.com/pricing on 2026-12-22."""


class DenseError(Exception):
    """The step gave nothing useful. The scan goes on without it."""


class Dense(Protocol):
    @property
    def name(self) -> str: ...

    def run(self, photos: list[PhotoFile], cameras: list[dict[str, Any]], work: Path) -> bytes:
        """Returns an .npz: `points` n×3, `seen_by` n (the photo of each point, by its place in
        `cameras`), and `rotations` k×3×3 and `positions` k×3 of the photos, in the same frame."""
        ...


def add_surfaces(scene: Scene, photos: list[PhotoFile], dense: Dense, work: Path) -> Scene:
    """Raises `DenseError`."""
    count = min(len(scene.views), MAX_VIEWS)
    chosen = np.unique(np.linspace(0, len(scene.views) - 1, count).round().astype(np.int64))
    views = [scene.views[i] for i in chosen]
    files = {p.name: p for p in photos}
    cameras = [
        {
            "file": v.file,
            "width_px": v.width_px,
            "height_px": v.height_px,
            "focal_px": v.focal_px,
            "rotation": v.rotation.tolist(),
            "position": v.position.tolist(),
        }
        for v in views
    ]
    data = dense.run([files[v.file] for v in views], cameras, work)
    points, seen_by, rotations, positions = _read(data, len(views))
    placed = _fit(
        points,
        rotations,
        positions,
        np.array([v.rotation for v in views]),
        np.array([v.position for v in views]),
    )
    return scene.with_points(placed, chosen[seen_by], dense.name)


def _read(data: bytes, views: int) -> tuple[Floats, Any, Floats, Floats]:
    bad = DenseError("the result does not have the agreed format")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as packed:
            # Before unpacking: a small file can hold a huge one.
            if sum(i.file_size for i in packed.infolist()) > MAX_RESULT_BYTES:
                raise bad
        with np.load(io.BytesIO(data), allow_pickle=False) as arrays:
            points, seen_by, rotations, positions = (np.asarray(arrays[k]) for k in _ARRAYS)
    except (ValueError, KeyError, OSError, EOFError, zipfile.BadZipFile) as error:
        raise bad from error
    if (
        points.ndim != 2
        or points.shape[1] != 3
        or not 0 < len(points) <= MAX_POINTS
        or seen_by.shape != (len(points),)
        or seen_by.dtype.kind not in "iu"
        or rotations.shape != (views, 3, 3)
        or positions.shape != (views, 3)
        or any(a.dtype.kind != "f" for a in (points, rotations, positions))
        or not all(np.isfinite(a).all() for a in (points, rotations, positions))
        or seen_by.min() < 0
        or seen_by.max() >= views
    ):
        raise bad
    return (
        points.astype(np.float64),
        seen_by.astype(np.int64),
        rotations.astype(np.float64),
        positions.astype(np.float64),
    )


def _fit(
    points: Floats, rotations: Floats, positions: Floats, true_turns: Floats, true_spots: Floats
) -> Floats:
    """Moves, turns and sizes the points so that their photos fall on the ones already placed."""
    u, _, vt = np.linalg.svd(np.einsum("nij,nkj->ik", true_turns, rotations))
    turn = u @ np.diag([1, 1, np.linalg.det(u @ vt)]) @ vt
    middle, true_middle = positions.mean(axis=0), true_spots.mean(axis=0)
    turned = (positions - middle) @ turn.T
    spread = float((turned**2).sum())
    size = float((turned * (true_spots - true_middle)).sum()) / spread if spread > 0 else 0.0
    if size <= 0:
        raise DenseError("the photos of the result do not fit the ones already placed")
    room = float(np.sqrt(((true_spots - true_middle) ** 2).sum(axis=1).mean()))
    off = np.linalg.norm(turned * size + true_middle - true_spots, axis=1)
    cosines = (np.einsum("nij,nij->n", turn @ rotations, true_turns) - 1) / 2
    if float(np.median(off)) > 0.05 * room or float(np.median(cosines)) < np.cos(np.radians(5)):
        raise DenseError("the photos of the result do not fit the ones already placed")
    return np.asarray((points - middle) @ turn.T * size + true_middle)


@dataclass(frozen=True)
class Command:
    """`<command…> <folder> <output.npz>`. The folder has `cameras.json` and `photos/`."""

    argv: tuple[str, ...]
    caps: Caps
    name: str = "command"

    def run(self, photos: list[PhotoFile], cameras: list[dict[str, Any]], work: Path) -> bytes:
        folder, output = work / "dense", work / "dense.npz"
        (folder / "photos").mkdir(parents=True)
        for photo in photos:
            shutil.copyfile(photo.path, folder / "photos" / photo.name)
        (folder / "cameras.json").write_text(json.dumps(cameras), encoding="utf-8")
        try:
            run([*self.argv, str(folder), str(output)], work, self.caps)
        except ProgramError as error:
            raise DenseError(str(error)) from error
        if output.is_symlink() or not output.is_file():
            raise DenseError("the command left no result")
        if output.stat().st_size > MAX_RESULT_BYTES:
            raise DenseError("the result is too big")
        return output.read_bytes()


@dataclass(frozen=True)
class Modal:
    """MapAnything in a rented graphics card. Written and never run: see the README. It costs money
    by the second, so it does not exist without both limits."""

    max_minutes: float
    max_usd: float
    name: str = "map-anything"

    def __post_init__(self) -> None:
        if not (self.max_minutes > 0 and self.max_usd > 0):
            raise ValueError("Modal needs a limit of minutes and of money")

    @property
    def seconds(self) -> int:
        return int(min(self.max_minutes * 60, self.max_usd / MODAL_USD_PER_SECOND))

    def run(self, photos: list[PhotoFile], cameras: list[dict[str, Any]], work: Path) -> bytes:
        if self.seconds < 60:
            raise DenseError("the limit does not cover one minute")
        try:
            import modal  # type: ignore[import-not-found]  # optional: see doctor
        except ImportError as error:
            raise DenseError("modal is not installed") from error
        call = None
        try:
            function = modal.Function.from_name(MODAL_APP, MODAL_FUNCTION)
            call = function.spawn([p.path.read_bytes() for p in photos], cameras)
            log.info("modal: started, at most %d s", self.seconds)
            data = call.get(timeout=self.seconds)
        except BaseException as error:
            # Whatever happened here, the card must not go on by itself.
            if call is not None:
                with contextlib.suppress(Exception):
                    call.cancel(terminate_containers=True)
            if isinstance(error, Exception):
                raise DenseError(f"modal: {type(error).__name__}") from error
            raise
        if not isinstance(data, bytes) or len(data) > MAX_RESULT_BYTES:
            raise DenseError("the result does not have the agreed format")
        return data
