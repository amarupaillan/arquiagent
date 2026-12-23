"""The whole way, with the processor only and without the dense step; and the dense step in its
three places (AC-E3)."""

from __future__ import annotations

import io
import subprocess
import sys
import tempfile
import types
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from compare import longest_wall, match
from files import exif, fill, jpeg, program
from model_worker.contract import ScanGeometry
from model_worker.dense import MODAL_USD_PER_SECOND, Command, DenseError, Modal, add_surfaces
from model_worker.errors import ScanError
from model_worker.photos import PhotoFile, check_photos
from model_worker.pipeline import Pipeline
from model_worker.poses import Colmap
from model_worker.process import MIB, Caps
from model_worker.scene import Scene, rotation_matrix
from model_worker.workspace import ROOT
from models import fake_python
from rooms import L_KITCHEN, RECT, held, photograph, replace

CAPS = Caps(seconds=20, memory_bytes=600 * MIB)
BLANK = photograph(replace(RECT, blank_walls=(1,)))
FULL = photograph(RECT)


@dataclass
class Given:
    """Positions already known."""

    scene: Scene
    works: list[Path] = field(default_factory=list)

    def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
        self.works.append(work)
        (work / "leftover").write_bytes(b"x")
        return self.scene


def surfaces(cameras: list[dict[str, Any]], **changes: Any) -> bytes:
    """What a dense step would give for the rectangle: points of every wall, in its own frame."""
    full = {v.file: i for i, v in enumerate(FULL.views)}
    wanted = [full[c["file"]] for c in cameras]
    turn = rotation_matrix([0.3, -0.5, 0.7, 0.2])
    points, seen_by = [], []
    for place, view in enumerate(wanted):
        mine = FULL.sightings[FULL.sightings[:, 1] == view, 0]
        points.append(FULL.points[mine])
        seen_by.append(np.full(len(mine), place))
    arrays: dict[str, Any] = {
        "points": (np.vstack(points) @ turn.T * 4.2 + 9).astype(np.float32),
        "seen_by": np.concatenate(seen_by),
        "rotations": np.array([turn @ FULL.views[i].rotation for i in wanted]),
        "positions": np.array([turn @ FULL.views[i].position * 4.2 + 9 for i in wanted]),
    }
    output = io.BytesIO()
    for name, change in changes.items():
        arrays[name] = change(arrays[name]) if callable(change) else change
    np.savez_compressed(output, **arrays)
    return output.getvalue()


@dataclass
class Fake:
    changes: dict[str, Any] = field(default_factory=dict)
    calls: int = 0
    name: str = "fake"

    def run(self, photos: list[PhotoFile], cameras: list[dict[str, Any]], work: Path) -> bytes:
        self.calls += 1
        return surfaces(cameras, **self.changes)


def photos_of(scene: Scene, folder: Path) -> list[PhotoFile]:
    view = scene.views[0]
    fill(folder, [v.file for v in scene.views], jpeg(view.width_px, view.height_px))
    return check_photos(folder)


def codes(geometry: ScanGeometry) -> set[str]:
    return {w.code for w in geometry.warnings}


# ── Only the processor ───────────────────────────────────────


def test_photos_to_geometry_with_colmap_and_nothing_else(tmp_path: Path) -> None:
    scene = photograph(L_KITCHEN)
    python = fake_python(tmp_path / "fake", [scene])
    pipeline = Pipeline(Colmap(str(python), CAPS))
    geometry = pipeline.reconstruct(photos_of(scene, tmp_path / "photos"))
    assert match(geometry, L_KITCHEN).errors.max() < 0.01 * longest_wall(L_KITCHEN)
    assert geometry.engine.name == "pycolmap"
    again = ScanGeometry.model_validate_json(geometry.to_json())
    assert again == geometry


def test_photos_on_their_head_come_out_standing(tmp_path: Path) -> None:
    scene = held(photograph(L_KITCHEN), 3)
    python = fake_python(tmp_path / "fake", [scene])
    view = scene.views[0]
    data = jpeg(view.width_px, view.height_px, before=exif(3))
    photos = check_photos(fill(tmp_path / "photos", [v.file for v in scene.views], data))
    geometry = Pipeline(Colmap(str(python), CAPS)).reconstruct(photos)
    assert match(geometry, L_KITCHEN).errors.max() < 0.01 * longest_wall(L_KITCHEN)
    assert codes(geometry) == set()


def test_its_folder_is_deleted_whether_it_works_or_not(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "tmp").mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path / "tmp"))
    photos = photos_of(FULL, tmp_path / "photos")
    good = Given(FULL)
    Pipeline(good).reconstruct(photos)
    empty = Given(Scene(FULL.views, FULL.points[:0], FULL.sightings[:0], FULL.engine))
    with pytest.raises(ScanError) as caught:
        Pipeline(empty).reconstruct(photos)
    assert caught.value.code == "FEW_POINTS"
    assert good.works and empty.works
    assert list((tmp_path / "tmp" / ROOT).iterdir()) == []


def test_photos_left_out_are_said(tmp_path: Path) -> None:
    photos = photos_of(FULL, tmp_path)
    (tmp_path / "zz.jpg").write_bytes(jpeg())
    geometry = Pipeline(Given(FULL)).reconstruct([*photos, *check_photos(tmp_path)[-1:]])
    assert codes(geometry) == {"PHOTOS_NOT_PLACED"}


# ── The dense step ───────────────────────────────────────────


def test_it_only_runs_when_surfaces_are_missing(tmp_path: Path) -> None:
    photos = photos_of(FULL, tmp_path)
    dense = Fake()
    Pipeline(Given(FULL), dense).reconstruct(photos)
    assert dense.calls == 0
    assert "WALL_WEAK" in codes(Pipeline(Given(BLANK)).reconstruct(photos))
    geometry = Pipeline(Given(BLANK), dense).reconstruct(photos)
    assert dense.calls == 1
    assert codes(geometry) == set()
    assert match(geometry, RECT).errors.max() < 0.01 * longest_wall(RECT)
    assert geometry.engine.name == "synthetic+fake"


def test_it_can_save_a_scan_with_too_few_points(tmp_path: Path) -> None:
    photos = photos_of(FULL, tmp_path)
    few = Scene(FULL.views, FULL.points[:50], FULL.sightings[:0], FULL.engine)
    geometry = Pipeline(Given(few), Fake()).reconstruct(photos)
    assert match(geometry, RECT).errors.max() < 0.01 * longest_wall(RECT)


VIEWS = 40
TILT = [rotation_matrix([0.98, 0, 0, side]) for side in (0.17, -0.17)]
BAD: list[dict[str, Any]] = [
    {"points": np.zeros((5, 2))},
    {"points": np.zeros((0, 3))},
    {"points": np.full((5, 3), np.nan), "seen_by": np.zeros(5, dtype=int)},
    {"seen_by": np.zeros(3, dtype=int)},
    {"positions": np.zeros((VIEWS, 3))},
    {"positions": np.random.default_rng(1).normal(size=(VIEWS, 3))},
    {
        "rotations": np.array(
            [rotation_matrix(q) for q in np.random.default_rng(1).normal(size=(VIEWS, 4))]
        )
    },
    {"rotations": np.zeros((3, 3, 3))},
    # Almost right: only the size of the mistake gives them away.
    {"positions": lambda p: p + np.random.default_rng(1).normal(0, 0.3 * p.std(), p.shape)},
    {"rotations": lambda r: np.array([one @ TILT[i % 2] for i, one in enumerate(r)])},
    {"points": np.array([{"a": 1}], dtype=object)},
]


@pytest.mark.parametrize("changes", BAD)
def test_a_bad_result_is_not_used(tmp_path: Path, changes: dict[str, Any]) -> None:
    photos = photos_of(BLANK, tmp_path)
    with pytest.raises(DenseError):
        add_surfaces(BLANK, photos, Fake(changes), tmp_path)


def test_a_bad_dense_step_leaves_the_plain_result(tmp_path: Path) -> None:
    photos = photos_of(BLANK, tmp_path)
    plain = Pipeline(Given(BLANK)).reconstruct(photos)
    assert Pipeline(Given(BLANK), Fake(BAD[0])).reconstruct(photos) == plain
    few = Scene(FULL.views, FULL.points[:50], FULL.sightings[:0], FULL.engine)
    with pytest.raises(ScanError) as caught:
        Pipeline(Given(few), Fake(BAD[0])).reconstruct(photos)
    assert caught.value.code == "FEW_POINTS"


# ── A command of this machine ────────────────────────────────


def test_a_local_command(tmp_path: Path) -> None:
    photos = photos_of(BLANK, tmp_path / "photos")
    (tmp_path / "ready.npz").write_bytes(
        surfaces(
            [{"file": BLANK.views[i].file} for i in np.linspace(0, 59, 40).round().astype(int)]
        )
    )
    script = program(
        tmp_path / "dense",
        "import json, shutil, sys\nfrom pathlib import Path\n"
        "folder, output = Path(sys.argv[-2]), sys.argv[-1]\n"
        "cameras = json.loads((folder / 'cameras.json').read_text())\n"
        "assert sys.argv[1] == '--fast' and len(cameras) == 40\n"
        "assert all((folder / 'photos' / c['file']).is_file() for c in cameras)\n"
        f"shutil.copy({str(tmp_path / 'ready.npz')!r}, output)\n",
    )
    geometry = Pipeline(Given(BLANK), Command((str(script), "--fast"), CAPS)).reconstruct(photos)
    assert codes(geometry) == set()


@pytest.mark.parametrize("body", ["raise SystemExit(3)", "pass", "import time; time.sleep(30)"])
def test_a_command_that_fails(tmp_path: Path, body: str) -> None:
    command = Command((str(program(tmp_path / "fails", body)),), Caps(1, 600 * MIB))
    with pytest.raises(DenseError):
        command.run([], [], tmp_path)


# ── Modal, without Modal ─────────────────────────────────────


@pytest.mark.parametrize(("minutes", "usd"), [(0, 0), (5, 0), (0, 1), (-1, 1), (float("nan"), 1)])
def test_modal_does_not_exist_without_both_limits(minutes: float, usd: float) -> None:
    with pytest.raises(ValueError):
        Modal(minutes, usd)


def test_the_tightest_limit_rules() -> None:
    assert Modal(5, 100).seconds == 300
    assert Modal(60, 0.05).seconds * MODAL_USD_PER_SECOND <= 0.05


class FakeModal(types.ModuleType):
    def __init__(self, answer: Any) -> None:
        super().__init__("modal")
        self.answer, self.log = answer, list[Any]()
        self.Function = self

    def from_name(self, app: str, name: str) -> FakeModal:
        self.log.append((app, name))
        return self

    def spawn(self, photos: list[bytes], cameras: list[Any]) -> FakeModal:
        self.log.append(len(photos))
        return self

    def get(self, timeout: int) -> Any:
        self.log.append(timeout)
        if isinstance(self.answer, BaseException):
            raise self.answer
        return self.answer

    def cancel(self, terminate_containers: bool) -> None:
        self.log.append(("cancel", terminate_containers))


def test_modal_gets_the_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeModal(b"npz")
    monkeypatch.setitem(sys.modules, "modal", fake)
    photos = photos_of(BLANK, tmp_path)
    assert Modal(2, 5).run(photos, [], tmp_path) == b"npz"
    assert fake.log == [("arquiagent-scan-dense", "densify"), 60, 120]


@pytest.mark.parametrize("error", [TimeoutError(), KeyboardInterrupt()])
def test_modal_is_stopped_when_something_goes_wrong(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, error: BaseException
) -> None:
    fake = FakeModal(error)
    monkeypatch.setitem(sys.modules, "modal", fake)
    with pytest.raises(DenseError if isinstance(error, Exception) else KeyboardInterrupt):
        Modal(2, 5).run([], [], tmp_path)
    assert fake.log[-1] == ("cancel", True)


def test_modal_with_a_limit_too_small_does_not_start(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = FakeModal(b"")
    monkeypatch.setitem(sys.modules, "modal", fake)
    with pytest.raises(DenseError):
        Modal(5, 0.001).run([], [], tmp_path)
    assert fake.log == []


def test_modal_that_is_not_installed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, "modal", None)
    with pytest.raises(DenseError, match="not installed"):
        Modal(5, 1).run([], [], tmp_path)


def test_the_function_of_modal_is_not_deployed_without_a_limit() -> None:
    """The file is only read up to its limit, with a modal that does nothing."""
    deploy = Path(__file__).parents[1] / "deploy" / "modal_dense.py"
    code = (
        "import runpy, sys, types; m = types.ModuleType('modal'); m.is_local = lambda: True; "
        f"sys.modules['modal'] = m; runpy.run_path({str(deploy)!r})"
    )
    for env in ({}, {"SCAN_DENSE_MAX_MINUTES": "0"}, {"SCAN_DENSE_MAX_MINUTES": "nan"}):
        done = subprocess.run([sys.executable, "-c", code], capture_output=True, env=env)
        assert done.returncode == 1
        assert b"Sin tope no se despliega" in done.stderr
