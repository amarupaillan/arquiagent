"""Writes the files COLMAP would leave, from an invented scene, and stands in for pycolmap."""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path

import numpy as np
from files import program
from model_worker.scene import Scene, quaternion


def write_model(folder: Path, scene: Scene) -> Path:
    """SIMPLE_RADIAL cameras, one per photo. The photos go in reverse, with ids that skip."""
    folder.mkdir(parents=True, exist_ok=True)
    count = len(scene.views)
    cameras = [struct.pack("<Q", count)]
    images = [struct.pack("<Q", count)]
    seen_by: list[list[int]] = [[] for _ in range(count)]
    tracks: list[list[int]] = [[] for _ in range(len(scene.points))]
    for point, view in scene.sightings.tolist():
        seen_by[view].append(point)
        tracks[point].append(view)
    for i in reversed(range(count)):
        view = scene.views[i]
        size = (view.width_px, view.height_px)
        cameras.append(struct.pack("<IiQQ4d", i + 7, 2, *size, view.focal_px, 1.0, 1.0, 0.0))
        turn = view.rotation.T
        pose = [*quaternion(turn), *(-turn @ view.position).tolist()]
        images.append(struct.pack("<I7dI", 3 * i + 1, *pose, i + 7))
        images.append(view.file.encode() + b"\0" + struct.pack("<Q", len(seen_by[i])))
        images.extend(struct.pack("<ddQ", 1.0, 2.0, p) for p in seen_by[i])
    points = [struct.pack("<Q", len(scene.points))]
    for p, track in enumerate(tracks):
        at = scene.points[p].tolist()
        points.append(struct.pack("<Q3d3BdQ", p + 1, *at, 1, 2, 3, 0.5, len(track)))
        points.extend(struct.pack("<II", 3 * v + 1, 0) for v in track)
    (folder / "cameras.bin").write_bytes(b"".join(cameras))
    (folder / "images.bin").write_bytes(b"".join(images))
    (folder / "points3D.bin").write_bytes(b"".join(points))
    return folder


FAKE = """
import json, runpy, shutil, sys, types
from pathlib import Path

HERE = Path(__file__).parent
log = []


def extract_features(database_path, image_path, image_names=[], camera_mode="AUTO",
                     reader_options={}, extraction_options={}, device="auto",
                     cancellation_token=None):
    assert set(reader_options) <= {"camera_model", "default_focal_length_factor"}
    assert set(extraction_options) <= {"num_threads", "max_image_size", "sift"}
    log.append(["extract", image_names, camera_mode, reader_options, extraction_options, device])


def match_image_pairs(database_path, matching_options={}, pairing_options={},
                      verification_options={}, device="auto", cancellation_token=None):
    assert set(matching_options) <= {"num_threads", "type"}
    listed = Path(pairing_options["match_list_path"]).read_text()
    log.append(["match", listed, matching_options, device])


def incremental_mapping(database_path, image_path, output_path, options={}, input_path=""):
    log.append(["map", options])
    (HERE / "log.json").write_text(json.dumps(log))
    BODY
    shutil.copytree(HERE / "made", output_path, dirs_exist_ok=True)


fake = types.ModuleType("pycolmap")
fake.__version__ = "VERSION"
fake.set_random_seed = lambda seed: log.append(["seed", seed])
fake.Device = types.SimpleNamespace(cpu="cpu")
fake.CameraMode = types.SimpleNamespace(AUTO="AUTO", SINGLE="SINGLE")
fake.extract_features = extract_features
fake.match_image_pairs = match_image_pairs
fake.incremental_mapping = incremental_mapping
sys.modules["pycolmap"] = fake
assert sys.argv[1] == "-I"
if sys.argv[2] == "-c":
    exec(sys.argv[3])
else:
    sys.argv = sys.argv[2:]
    runpy.run_path(sys.argv[0], run_name="__main__")
"""


def fake_python(
    folder: Path, scenes: list[Scene], *, body: str = "pass", version: str = "4.2.1"
) -> Path:
    """A Python whose pycolmap has the signatures of the real one and leaves these scenes. It
    writes what it was asked in `log.json`."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "made").mkdir()
    for i, scene in enumerate(scenes):
        write_model(folder / "made" / str(i), scene)
    code = FAKE.replace("BODY", body).replace("VERSION", version)
    return program(folder / "python", code)


def python_without_pycolmap() -> str:
    return sys.executable


def phone_json(scene: Scene, up: np.ndarray[tuple[int], np.dtype[np.float64]] | None = None) -> str:
    tracks: list[list[int]] = [[] for _ in range(len(scene.points))]
    for point, view in scene.sightings.tolist():
        tracks[point].append(view)
    return json.dumps(
        {
            "version": 1,
            "engine": "test",
            "up": None if up is None else up.tolist(),
            "photos": [
                {
                    "file": v.file,
                    "focal_px": v.focal_px,
                    "rotation": quaternion(v.rotation),
                    "position": v.position.tolist(),
                }
                for v in scene.views
            ],
            "points": [
                {"at": p, "photos": t} for p, t in zip(scene.points.tolist(), tracks, strict=True)
            ],
        }
    )
