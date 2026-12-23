"""Where the position of each photo comes from. Two ways: COLMAP works them out from the photos, or
the phone already measured them."""

from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Literal, Protocol

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from model_worker.colmap_child import WRONG_VERSION
from model_worker.colmap_model import biggest_model, read_model
from model_worker.errors import ScanError
from model_worker.photos import PhotoFile
from model_worker.process import MIB, Caps, ProgramError, run
from model_worker.scene import Scene, View, rotation_matrix

PYCOLMAP = "4.2.1"
NEIGHBOURS = 10
MAX_IMAGE_SIZE = 1600
MAX_FEATURES = 4096
FOCAL_GUESS = 0.72
"""Focal length over the long side, for photos without EXIF: the main camera of a phone, about
25 mm. COLMAP's own guess is 1.2. It is only where the calculation starts."""
PACKAGE = Path(__file__).resolve().parents[2]


class PoseSource(Protocol):
    def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
        """`photos` are checked and in the order they were taken, all in one folder. `work` is an
        empty folder that somebody else deletes."""
        ...


def pairs(count: int, neighbours: int = NEIGHBOURS) -> list[tuple[int, int]]:
    """Each photo with the ones that follow. The last ones go on with the first ones, because who
    walks around a room ends where they began."""
    found = {
        (min(i, j), max(i, j))
        for i in range(count)
        for step in range(1, neighbours + 1)
        if (j := (i + step) % count) != i
    }
    return sorted(found)


def find_python(configured: str | None) -> str:
    """The Python that has pycolmap: the configured one, the folder's own, or the worker's."""
    own = PACKAGE / ".venv" / "bin" / "python"
    return configured or (str(own) if own.exists() else sys.executable)


INSTALL = (
    f"uv venv {PACKAGE / '.venv'} --python 3.12\n"
    f"uv pip install --python {PACKAGE / '.venv'} pycolmap=={PYCOLMAP}"
)
_FAILURES = {
    "time": ("TOO_SLOW", "Armar la pieza tomó más del tiempo permitido."),
    "memory": ("OUT_OF_MEMORY", "Armar la pieza pidió más memoria de la permitida."),
}


@dataclass(frozen=True)
class Colmap:
    """COLMAP through pycolmap, only with the processor. It does not need a graphics card."""

    python: str
    caps: Caps

    def version(self, work: Path) -> str | None:
        """The version of pycolmap, or None if it is not there."""
        code = "import pycolmap; print(pycolmap.__version__)"
        caps = Caps(seconds=60, memory_bytes=1024 * MIB)
        try:
            return run([self.python, "-I", "-c", code], work, caps).strip().splitlines()[-1]
        except (ProgramError, IndexError):
            return None

    def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
        output = work / "models"
        output.mkdir()
        names = [p.name for p in photos]
        listed = "".join(f"{names[a]} {names[b]}\n" for a, b in pairs(len(names)))
        (work / "pairs.txt").write_text(listed, encoding="utf-8")
        same_size = len({(p.width_px, p.height_px) for p in photos}) == 1
        job = {
            "version": PYCOLMAP,
            "photos": str(photos[0].path.parent),
            "names": names,
            "database": str(work / "database.db"),
            "pairs": str(work / "pairs.txt"),
            "output": str(output),
            # Photos of one size come from one camera: a single lens to find out is steadier.
            "camera_mode": "SINGLE" if same_size else "AUTO",
            "focal_guess": FOCAL_GUESS,
            "threads": self.caps.threads,
            "max_image_size": MAX_IMAGE_SIZE,
            "max_features": MAX_FEATURES,
        }
        (work / "job.json").write_text(json.dumps(job), encoding="utf-8")
        script = str(Path(__file__).with_name("colmap_child.py"))
        try:
            run([self.python, "-I", script, str(work / "job.json")], work, self.caps)
        except ProgramError as error:
            raise _explain(error) from error
        best = biggest_model(output)
        if best is None:
            raise ScanError("FEW_PHOTOS_PLACED", "Las fotos no calzaron entre sí.")
        return read_model(best, ("pycolmap", PYCOLMAP))


def _explain(error: ProgramError) -> ScanError:
    missing = error.reason == "not_found" or "No module named 'pycolmap'" in error.tail
    if missing:
        # Whoever looks after the worker fixes this, not whoever took the photos.
        return ScanError(
            "COLMAP_MISSING",
            "Falta pycolmap. Para ver cómo instalarlo: `uv run python -m model_worker doctor`",
            retryable=True,
        )
    if error.reason == "exit" and error.status == WRONG_VERSION:
        return ScanError(
            "COLMAP_WRONG_VERSION",
            f"Hace falta pycolmap {PYCOLMAP} y está la {error.tail.strip()[:40]}.",
            retryable=True,
        )
    if error.reason in _FAILURES:
        return ScanError(*_FAILURES[error.reason])
    return ScanError(
        "COLMAP_FAILED",
        f"COLMAP no pudo terminar con estas fotos. Lo último que dijo: {_last(error)}",
    )


def _last(error: ProgramError) -> str:
    """The last line it wrote, without folders nor names of photos: this ends up in the database
    and in the logs."""
    lines = [line.strip() for line in error.tail.splitlines() if line.strip()]
    if not lines:
        return "nada."
    clean = re.sub(
        r"\S*/.*?(?=[\s'\",;:)]|$)|\S+\.(?:jpe?g|png)\b", "…", lines[-1], flags=re.IGNORECASE
    )
    return "".join(c for c in clean if c.isprintable())[:200]


# ── The phone's own positions ────────────────────────────────

Number = Annotated[float, Field(ge=-1e6, le=1e6)]
Vector = tuple[Number, Number, Number]
MAX_POSES_BYTES = 64 * MIB


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class _PhonePhoto(_Strict):
    file: Annotated[str, Field(max_length=100)]
    focal_px: Annotated[float, Field(gt=0, le=1e5)]
    rotation: tuple[Number, Number, Number, Number]
    position: Vector


class _PhonePoint(_Strict):
    at: Vector
    photos: Annotated[list[Annotated[int, Field(ge=0)]], Field(min_length=1, max_length=400)]


class _PhonePoses(_Strict):
    version: Literal[1]
    engine: Annotated[str, Field(min_length=1, max_length=60)]
    up: Vector | None = None
    photos: Annotated[list[_PhonePhoto], Field(max_length=400)]
    points: Annotated[list[_PhonePoint], Field(max_length=500_000)]


@dataclass(frozen=True)
class Phone:
    """Reads `poses.json`, which comes next to the photos. The README has its format."""

    def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
        path = photos[0].path.parent / "poses.json"
        if not path.is_file() or path.is_symlink():
            raise ScanError("NO_PHONE_POSES", "Las fotos no traen su posición (poses.json).")
        bad = ScanError("BAD_PHONE_POSES", "El archivo poses.json no tiene el formato que se pide.")
        if path.stat().st_size > MAX_POSES_BYTES:
            raise bad
        try:
            # JSON has no tuples: this is the strict mode for JSON.
            poses = _PhonePoses.model_validate_json(path.read_bytes())
        except ValidationError as error:
            raise bad from error
        sizes = {p.name: p for p in photos}
        names = [p.file for p in poses.photos]
        seen = [(i, v) for i, p in enumerate(poses.points) for v in sorted(set(p.photos))]
        if (
            len(set(names)) != len(names)
            or not set(names) <= set(sizes)
            or any(v >= len(names) for _, v in seen)
            or not all(any(p.rotation) for p in poses.photos)
            or (poses.up is not None and not any(poses.up))
        ):
            raise bad
        return Scene(
            views=[
                View(
                    p.file,
                    sizes[p.file].width_px,
                    sizes[p.file].height_px,
                    p.focal_px,
                    rotation_matrix(p.rotation),
                    np.array(p.position, dtype=np.float64),
                )
                for p in poses.photos
            ],
            points=np.array([p.at for p in poses.points], dtype=np.float64).reshape(-1, 3),
            sightings=np.array(seen, dtype=np.int64).reshape(-1, 2),
            engine=("phone", poses.engine),
            up=None if poses.up is None else np.array(poses.up, dtype=np.float64),
        )
