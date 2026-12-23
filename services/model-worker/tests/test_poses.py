"""Positions from COLMAP, without COLMAP, and from the phone (AC-E1, E2, E3)."""

from __future__ import annotations

import json
import struct
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from files import fill, jpeg
from model_worker.colmap_model import read_model
from model_worker.errors import ScanError
from model_worker.photos import PhotoFile, check_photos
from model_worker.poses import Colmap, Phone, pairs
from model_worker.process import MIB, Caps
from model_worker.scene import Scene
from models import fake_python, phone_json, python_without_pycolmap, write_model
from rooms import RECT, photograph

CAPS = Caps(seconds=20, memory_bytes=600 * MIB)
SCENE = photograph(RECT)


def photos_of(scene: Scene, folder: Path) -> list[PhotoFile]:
    view = scene.views[0]
    fill(folder, [v.file for v in scene.views], jpeg(view.width_px, view.height_px))
    return check_photos(folder)


def same(a: Scene, b: Scene) -> None:
    assert [v.file for v in a.views] == [v.file for v in b.views]
    for one, two in zip(a.views, b.views, strict=True):
        assert (one.width_px, one.height_px) == (two.width_px, two.height_px)
        assert one.focal_px == pytest.approx(two.focal_px)
        np.testing.assert_allclose(one.rotation, two.rotation, atol=1e-9)
        np.testing.assert_allclose(one.position, two.position, atol=1e-9)
    np.testing.assert_allclose(a.points, b.points)
    assert {tuple(s) for s in a.sightings.tolist()} == {tuple(s) for s in b.sightings.tolist()}


# ── The reader ───────────────────────────────────────────────


def test_the_reader_gives_back_the_scene(tmp_path: Path) -> None:
    same(read_model(write_model(tmp_path, SCENE), ("x", "1")), SCENE)


@pytest.mark.parametrize("name", ["cameras.bin", "images.bin", "points3D.bin"])
def test_a_broken_model_is_not_read(tmp_path: Path, name: str) -> None:
    write_model(tmp_path, SCENE)
    path = tmp_path / name
    good = path.read_bytes()
    huge = struct.pack("<Q", 2**63) + good[8:]
    for bad in (b"", good[:-3], good + b"\0", good[: len(good) // 2], huge):
        path.write_bytes(bad)
        with pytest.raises(ScanError) as caught:
            read_model(tmp_path, ("x", "1"))
        assert caught.value.code == "BAD_MODEL"
    path.unlink()
    with pytest.raises(ScanError):
        read_model(tmp_path, ("x", "1"))


def test_two_focal_lengths_are_averaged_and_an_unknown_camera_is_refused(tmp_path: Path) -> None:
    empty = struct.pack("<Q", 0)
    image = struct.pack("<QI7dI", 1, 1, 1, 0, 0, 0, 0, 0, 0, 1) + b"a.jpg\0" + empty
    (tmp_path / "images.bin").write_bytes(image)
    (tmp_path / "points3D.bin").write_bytes(empty)
    camera = struct.pack("<QIiQQ4d", 1, 1, 1, 800, 600, 500.0, 520.0, 400.0, 300.0)
    (tmp_path / "cameras.bin").write_bytes(camera)
    assert read_model(tmp_path, ("x", "1")).views[0].focal_px == 510
    camera = struct.pack("<QIiQQ4d", 1, 1, 99, 800, 600, 500.0, 520.0, 400.0, 300.0)
    (tmp_path / "cameras.bin").write_bytes(camera)
    with pytest.raises(ScanError):
        read_model(tmp_path, ("x", "1"))


# ── The steps ────────────────────────────────────────────────


def test_pairs_are_neighbours_and_close_the_loop() -> None:
    found = pairs(50, 3)
    assert len(found) == len(set(found)) == 150
    assert (0, 1) in found and (0, 3) in found and (0, 4) not in found
    assert (0, 49) in found and (1, 48) in found
    assert all(a < b for a, b in found)
    assert pairs(5, 10) == [(a, b) for a in range(5) for b in range(a + 1, 5)]


def test_the_steps_ask_for_what_was_decided(tmp_path: Path) -> None:
    python = fake_python(tmp_path / "fake", [SCENE])
    photos = photos_of(SCENE, tmp_path / "photos")
    (tmp_path / "work").mkdir()
    found = Colmap(str(python), CAPS).locate(photos, tmp_path / "work")
    same(found, SCENE)
    assert found.engine == ("pycolmap", "4.2.1")
    seed, extract, match, mapping = json.loads((tmp_path / "fake" / "log.json").read_text())
    assert seed == ["seed", 0]
    assert extract[1] == [p.name for p in photos]
    assert extract[2] == "SINGLE"
    assert extract[4] == {
        "num_threads": 2,
        "max_image_size": 1600,
        "sift": {"max_num_features": 4096},
    }
    assert extract[5] == match[3] == "cpu"
    assert match[1].splitlines()[0] == f"{photos[0].name} {photos[1].name}"
    assert len(match[1].splitlines()) == len(pairs(len(photos)))
    assert mapping[1]["random_seed"] == 0


def test_photos_of_two_sizes_are_two_cameras(tmp_path: Path) -> None:
    python = fake_python(tmp_path / "fake", [SCENE])
    photos = photos_of(SCENE, tmp_path / "photos")
    photos[0] = replace(photos[0], width_px=900)
    (tmp_path / "work").mkdir()
    Colmap(str(python), CAPS).locate(photos, tmp_path / "work")
    assert json.loads((tmp_path / "fake" / "log.json").read_text())[1][2] == "AUTO"


def test_the_group_with_most_photos_wins(tmp_path: Path) -> None:
    small = Scene(SCENE.views[:5], SCENE.points[:0], SCENE.sightings[:0], SCENE.engine)
    python = fake_python(tmp_path / "fake", [small, SCENE, small])
    (tmp_path / "work").mkdir()
    photos = photos_of(SCENE, tmp_path / "photos")
    found = Colmap(str(python), CAPS).locate(photos, tmp_path / "work")
    assert len(found.views) == len(SCENE.views)


def test_no_group_at_all(tmp_path: Path) -> None:
    assert failure(tmp_path, scenes=[]).code == "FEW_PHOTOS_PLACED"


def failure(tmp_path: Path, caps: Caps = CAPS, **fake: Any) -> ScanError:
    python = fake_python(tmp_path / "fake", **{"scenes": [SCENE], **fake})
    (tmp_path / "work").mkdir()
    with pytest.raises(ScanError) as caught:
        Colmap(str(python), caps).locate(photos_of(SCENE, tmp_path / "photos"), tmp_path / "work")
    return caught.value


def test_each_way_of_failing_has_its_code(tmp_path: Path) -> None:
    slow = failure(tmp_path / "a", replace(CAPS, seconds=1), body="import time; time.sleep(30)")
    fat = failure(
        tmp_path / "b",
        replace(CAPS, memory_bytes=200 * MIB),
        body="import time; x = b'x' * 400_000_000; time.sleep(30)",
    )
    crash = failure(tmp_path / "c", body="raise ValueError('boom')")
    other = failure(tmp_path / "d", version="4.0.0")
    assert [e.code for e in (slow, fat, crash, other)] == [
        "TOO_SLOW",
        "OUT_OF_MEMORY",
        "COLMAP_FAILED",
        "COLMAP_WRONG_VERSION",
    ]
    assert [e.retryable for e in (slow, fat, crash, other)] == [False, False, False, True]
    assert "4.0.0" in other.message


def test_the_last_words_of_colmap_without_the_names_of_the_client(tmp_path: Path) -> None:
    body = f"raise RuntimeError('Check failed: {tmp_path}/casa-perez.jpg and foto_001.jpg at 12')"
    message = failure(tmp_path, body=body).message
    assert "RuntimeError: Check failed:" in message and "at 12" in message
    assert "perez" not in message and "foto_001" not in message and tmp_path.name not in message
    assert failure(tmp_path / "b", body="raise SystemExit(1)").message.endswith("nada.")
    assert len(failure(tmp_path / "c", body="raise ValueError('y ' * 9000)").message) < 300


@pytest.mark.parametrize("python", [python_without_pycolmap(), "/nowhere/python"])
def test_without_pycolmap_it_says_so(tmp_path: Path, python: str) -> None:
    colmap = Colmap(python, CAPS)
    (tmp_path / "work").mkdir()
    assert colmap.version(tmp_path) is None
    with pytest.raises(ScanError) as caught:
        colmap.locate(photos_of(SCENE, tmp_path / "photos"), tmp_path / "work")
    assert caught.value.code == "COLMAP_MISSING"
    assert "uv run python -m model_worker doctor" in caught.value.message
    assert caught.value.retryable


# ── The phone ────────────────────────────────────────────────


def test_the_phone_brings_its_own_positions(tmp_path: Path) -> None:
    photos = photos_of(SCENE, tmp_path)
    up = np.array([0.0, 0.6, 0.8])
    (tmp_path / "poses.json").write_text(phone_json(SCENE, up))
    found = Phone().locate(photos, tmp_path)
    same(found, SCENE)
    assert found.engine[0] == "phone"
    assert found.up is not None
    np.testing.assert_allclose(found.up, up)


def test_without_poses_the_phone_way_fails(tmp_path: Path) -> None:
    with pytest.raises(ScanError) as caught:
        Phone().locate(photos_of(SCENE, tmp_path), tmp_path)
    assert caught.value.code == "NO_PHONE_POSES"


def _set(path: list[str | int], value: object) -> Any:
    def change(poses: Any) -> None:
        for key in path[:-1]:
            poses = poses[key]
        poses[path[-1]] = value

    return change


@pytest.mark.parametrize(
    "change",
    [
        _set(["version"], 2),
        _set(["extra"], 1),
        _set(["photos", 0, "file"], "../other.jpg"),
        _set(["photos", 0, "file"], SCENE.views[1].file),
        _set(["photos", 0, "rotation"], [0, 0, 0, 0]),
        _set(["photos", 0, "position"], [0, 0, float("nan")]),
        _set(["photos", 0, "focal_px"], 0),
        _set(["points", 0, "photos"], [999]),
        _set(["points", 0, "photos"], [-1]),
        _set(["up"], [0, 0, 0]),
    ],
)
def test_bad_poses_are_refused(tmp_path: Path, change: Any) -> None:
    small = Scene(SCENE.views, SCENE.points[:3], SCENE.sightings[:0], SCENE.engine)
    poses = json.loads(phone_json(small))
    for point in poses["points"]:
        point["photos"] = [0, 1]
    photos = photos_of(SCENE, tmp_path)
    (tmp_path / "poses.json").write_text(json.dumps(poses))
    assert len(Phone().locate(photos, tmp_path).points) == 3
    change(poses)
    (tmp_path / "poses.json").write_text(json.dumps(poses))
    with pytest.raises(ScanError) as caught:
        Phone().locate(photos, tmp_path)
    assert caught.value.code == "BAD_PHONE_POSES"
