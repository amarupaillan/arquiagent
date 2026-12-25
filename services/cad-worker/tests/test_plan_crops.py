"""Recortes numerados para la IA."""

from __future__ import annotations

import base64
import io
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
from cad_worker.plan_import.crops import LONG_SIDE, MAX_CROPS, crops
from cad_worker.plan_import.model import Refused
from PIL import Image

TRACE = {
    "paths": [[10, 10, 90, 10, 90, 40], [500, 500, 600, 600]],
    "texts": [{"text": "K23", "x": 50, "y": 25, "size": 3, "angle": 90}],
}


def ask(folder: Path, marks: list[dict[str, Any]], box: list[float], count: int = 1) -> Any:
    path = folder / "pedido.json"
    wanted = [{"id": f"z{i}", "box": box, "marks": marks} for i in range(count)]
    path.write_text(json.dumps({"trace": TRACE, "walls": [], "crops": wanted}))
    return crops(path)


def test_a_crop_shows_the_drawing_and_its_numbered_doubts(tmp_path: Path) -> None:
    ring = [[20, 20], [40, 20], [40, 30], [20, 30]]
    out = ask(tmp_path, [{"n": 1, "points": ring}, {"n": 2, "points": [[70, 30]]}], [0, 0, 100, 50])
    [crop] = out["crops"]
    image = Image.open(io.BytesIO(base64.b64decode(crop["png"]))).convert("RGB")
    assert image.size == (LONG_SIDE, LONG_SIDE // 2)
    zoom = LONG_SIDE / 100

    def pixels(x0: float, y0: float, x1: float, y1: float) -> list[tuple[int, ...]]:
        raw = image.crop((int(x0), int(y0), int(x1), int(y1))).tobytes()
        return list(zip(raw[0::3], raw[1::3], raw[2::3], strict=True))

    def reddest(x: float, y: float) -> bool:
        cx, cy = x * zoom, y * zoom
        return any(r > 180 and g < 60 for r, g, _ in pixels(cx - 4, cy - 4, cx + 4, cy + 4))

    assert reddest(30, 20) and reddest(20, 25)
    assert not reddest(30, 25)
    dark = pixels(48 * zoom, 18 * zoom, 52 * zoom, 32 * zoom)
    assert min(sum(p) for p in dark) < 200  # el texto girado está


def test_too_many_or_upside_down_zones_are_refused(tmp_path: Path) -> None:
    with pytest.raises(Refused):
        ask(tmp_path, [], [0, 0, 10, 10], MAX_CROPS + 1)
    with pytest.raises(Refused):
        ask(tmp_path, [], [10, 0, 0, 10])


def test_the_app_gets_one_image_per_zone_from_the_reader(tmp_path: Path) -> None:
    """El camino entero que usa la app: proceso aparte, con un muro ya leído pintado."""
    wall = [[10, 30], [90, 30], [90, 45], [10, 45]]
    zones = [{"id": f"z{n}", "box": [0, 0, 100, 50], "marks": []} for n in (1, 2)]
    path = tmp_path / "plano.crops"
    path.write_text(json.dumps({"trace": TRACE, "walls": [wall], "crops": zones}))
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.plan_import"],
        input=json.dumps({"path": str(path), "kind": "crops"}).encode(),
        capture_output=True,
        timeout=60,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    out = json.loads(done.stdout)
    assert (out["version"], out["kind"]) == (1, "crops")
    assert [crop["id"] for crop in out["crops"]] == ["z1", "z2"]
    image = Image.open(io.BytesIO(base64.b64decode(out["crops"][0]["png"]))).convert("RGB")
    inside_the_wall = image.getpixel((LONG_SIDE // 5, LONG_SIDE * 38 // 100))
    assert inside_the_wall == (0xCF, 0xD8, 0xE6)
