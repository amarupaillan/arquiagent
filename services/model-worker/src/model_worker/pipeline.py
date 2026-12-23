"""From the photos to the geometry, wherever it runs."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from model_worker.contract import ScanGeometry
from model_worker.dense import Dense, DenseError, add_surfaces
from model_worker.errors import ScanError
from model_worker.geometry import build_geometry
from model_worker.photos import PhotoFile
from model_worker.poses import PoseSource
from model_worker.workspace import workspace

log = logging.getLogger(__name__)

_MISSING = {"WALL_WEAK", "ROOM_NOT_CLOSED", "CEILING_NOT_SEEN", "FEW_POINTS", "FLOOR_NOT_SEEN"}
"""Surfaces that are not there, as a warning or as an error. The dense step only runs for these."""


@dataclass(frozen=True)
class Pipeline:
    poses: PoseSource
    dense: Dense | None = None
    seed: int = 0

    def reconstruct(self, photos: list[PhotoFile]) -> ScanGeometry:
        """`photos` come from `check_photos`. Raises `ScanError`."""
        with workspace() as work:
            turns = {p.name: p.orientation for p in photos}
            scene = self.poses.locate(photos, work).with_orientations(turns)
            geometry: ScanGeometry | None = None
            problem: ScanError | None = None
            missing: set[str]
            try:
                geometry = build_geometry(scene, seed=self.seed, photos_sent=len(photos))
                missing = {w.code for w in geometry.warnings}
            except ScanError as error:
                problem, missing = error, {error.code}
            if self.dense is not None and missing & _MISSING:
                try:
                    fuller = add_surfaces(scene, photos, self.dense, work)
                    return build_geometry(fuller, seed=self.seed, photos_sent=len(photos))
                except (DenseError, ScanError) as error:
                    log.warning("dense step (%s) not used: %s", self.dense.name, error)
            if geometry is None:
                assert problem is not None
                raise problem
            return geometry
