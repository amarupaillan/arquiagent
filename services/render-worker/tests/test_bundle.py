import copy
import json
import struct
from pathlib import Path
from typing import Any

import pytest

from render_worker.bundle import BadBundle, read_bundle, unpack


def glb(gltf: Any, body: bytes = b"") -> bytes:
    text = json.dumps(gltf).encode()
    size = 28 + len(text) + len(body)
    head = b"glTF" + struct.pack("<III", 2, size, len(text)) + b"JSON"
    return head + text + struct.pack("<I", len(body)) + b"BIN\0" + body


GLB = glb({})
RECT = {"center": [0, 2.4, 0], "u": [0.6, 0, 0], "v": [0, 0, 0.6]}
SETTINGS: dict[str, Any] = {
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


def pack(
    settings: Any = SETTINGS,
    files: Any = (("scene.glb", GLB),),
    sizes: Any = None,
    tail: bytes = b"",
) -> bytes:
    listed = [{"name": n, "size": len(d)} for n, d in files]
    for item, size in zip(listed, sizes or [], strict=False):
        item["size"] = size
    heading = json.dumps({"settings": settings, "files": listed}).encode()
    return struct.pack(">I", len(heading)) + heading + b"".join(d for _, d in files) + tail


def changed(**more: Any) -> dict[str, Any]:
    return {**copy.deepcopy(SETTINGS), **more}


def test_reads_what_the_exporter_sends(tmp_path: Path) -> None:
    bundle = read_bundle(pack())
    assert bundle.files == {"scene.glb": GLB}
    unpack(bundle, tmp_path)
    assert (tmp_path / "scene.glb").read_bytes() == GLB


@pytest.mark.parametrize(
    "name", ["../x.png", "/etc/x.png", "a/b.png", "..png", ".x.png", "x.py", "x.png\n", ""]
)
def test_a_file_never_leaves_its_folder(name: str) -> None:
    with pytest.raises(BadBundle):
        read_bundle(pack(files=(("scene.glb", GLB), (name, GLB))))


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
        pack(files=(("scene.glb", GLB), ("scene.glb", GLB))),
        pack(files=()),
    ],
)
def test_a_broken_block_is_turned_down(block: bytes) -> None:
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
def test_settings_that_make_no_sense_or_cost_too_much(settings: Any) -> None:
    with pytest.raises(BadBundle):
        read_bundle(pack(settings))


def png(width: int, height: int) -> bytes:
    return (
        b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", width, height)
    )


def jpeg(width: int, height: int) -> bytes:
    app = b"\xff\xe0" + struct.pack(">H", 4) + b"JF"
    return b"\xff\xd8" + app + b"\xff\xc2" + struct.pack(">HBHH", 11, 8, height, width) + b"\0" * 4


def webp(width: int, height: int) -> bytes:
    size = (width - 1).to_bytes(3, "little") + (height - 1).to_bytes(3, "little")
    return b"RIFF" + b"\0" * 4 + b"WEBPVP8X" + struct.pack("<I", 10) + b"\0" * 4 + size


def with_picture(data: bytes, **view: Any) -> bytes:
    views = [{"buffer": 0, "byteLength": len(data), **view}]
    return glb({"images": [{"bufferView": 0}], "bufferViews": views}, data)


@pytest.mark.parametrize("picture", [png(4096, 4096), jpeg(4096, 2048), webp(4096, 4096)])
def test_a_product_of_the_library_comes_in(picture: bytes) -> None:
    read_bundle(pack(files=(("scene.glb", GLB), ("model-0.glb", with_picture(picture)))))


@pytest.mark.parametrize(
    "model",
    [
        # It would open a file of the computer, or of the network.
        glb({"buffers": [{"uri": "/etc/passwd", "byteLength": 9}]}),
        glb({"images": [{"uri": "/Users/someone/secret.png"}]}),
        glb({"images": [{"uri": ""}]}),
        glb({"extensions": {"X": {"lights": [{"uri": "../x.ies"}]}}}),
        b'{"asset": {"version": "2.0"}, "images": [{"uri": "/etc/passwd"}]}',
        # It would leave no memory.
        glb({"accessors": [{"count": 10**9}]}),
        glb({"accessors": [{"count": 30_000_000}] * 2}),
        glb({"accessors": [{"count": -5}, {"count": "9"}]}),
        glb({"nodes": [{}] * 20_001}),
        with_picture(png(60_000, 60_000)),
        with_picture(jpeg(60_000, 60_000)),
        with_picture(webp(16_000_000, 16_000_000)),
        with_picture(b"GIF89a" + b"\0" * 40),
        with_picture(png(10, 10), byteOffset=999),
        # Broken.
        b"glTF",
        glb([]),
        glb({"images": [{"bufferView": 7}]}),
        GLB[:16] + b"JUNK" + GLB[20:],
        glb({})[:12] + struct.pack("<I", 200_000) + b"JSON" + b"[" * 200_000,
    ],
)
def test_a_3d_file_that_asks_for_too_much_is_turned_down(model: bytes) -> None:
    with pytest.raises(BadBundle):
        read_bundle(pack(files=(("scene.glb", GLB), ("model-0.glb", model))))
