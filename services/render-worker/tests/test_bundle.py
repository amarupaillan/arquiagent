import copy
import json
import struct

import pytest

from render_worker.bundle import BadBundle, read_bundle, unpack

RECT = {"center": [0, 2.4, 0], "u": [0.6, 0, 0], "v": [0, 0, 0.6]}
SETTINGS = {
    "version": 1,
    "width": 1920,
    "height": 1280,
    "samples": 256,
    "camera": {"position": [0, 1.5, 0], "target": [1, 1.5, 0], "lens": 24},
    "lamps": [{**RECT, "round": False, "spread_deg": 170, "radiance": [10, 10, 9]}],
    "portals": [{**RECT, "out": [1, 0, 0]}],
    "materials": {"steel": {"kind": "surface", "color": [1, 1, 1], "metalness": 1, "roughness": 0}},
    "models": [],
}


def pack(settings=SETTINGS, files=(("scene.glb", b"glTF"),), sizes=None, tail=b"") -> bytes:
    listed = [{"name": n, "size": len(d)} for n, d in files]
    for item, size in zip(listed, sizes or [], strict=False):
        item["size"] = size
    heading = json.dumps({"settings": settings, "files": listed}).encode()
    return struct.pack(">I", len(heading)) + heading + b"".join(d for _, d in files) + tail


def changed(**more):
    return {**copy.deepcopy(SETTINGS), **more}


def test_reads_what_the_exporter_sends(tmp_path):
    bundle = read_bundle(pack())
    assert bundle.files == {"scene.glb": b"glTF"}
    unpack(bundle, tmp_path)
    assert (tmp_path / "scene.glb").read_bytes() == b"glTF"


@pytest.mark.parametrize(
    "name", ["../x.png", "/etc/x.png", "a/b.png", "..png", ".x.png", "x.py", "x.png\n", ""]
)
def test_a_file_never_leaves_its_folder(name):
    with pytest.raises(BadBundle):
        read_bundle(pack(files=(("scene.glb", b"x"), (name, b"y"))))


@pytest.mark.parametrize(
    "block",
    [
        b"",
        b"\x00\x00",
        struct.pack(">I", 99) + b"{}",
        struct.pack(">I", 2) + b"{}",
        struct.pack(">I", 2) + b"[]",
        pack(tail=b"more"),
        pack(sizes=[99]),
        pack(sizes=[-1]),
        pack(files=(("scene.glb", b"x"), ("scene.glb", b"y"))),
        pack(files=()),
    ],
)
def test_a_broken_block_is_turned_down(block):
    with pytest.raises(BadBundle):
        read_bundle(block)


@pytest.mark.parametrize(
    "settings",
    [
        changed(version=2),
        changed(width=100_000),
        changed(width=3840, height=3840),
        changed(width=True),
        changed(width=640.5),
        changed(samples=1_000_000),
        changed(samples=0),
        changed(camera={"position": [0, 1], "target": [0, 0, 0], "lens": 24}),
        changed(camera={"position": [0, 1, float("nan")], "target": [0, 0, 0], "lens": 24}),
        changed(lamps=[{}]),
        changed(lamps=SETTINGS["lamps"] * 201),
        changed(models=[{"file": "model-0.glb", "matrix": [0] * 16}]),
        changed(materials={"x": {"color": [1, 1, 1], "metalness": 0}}),
        [],
    ],
)
def test_settings_that_make_no_sense_or_cost_too_much(settings):
    with pytest.raises(BadBundle):
        read_bundle(pack(settings))
