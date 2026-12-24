"""Zonas y recortes para leer un plano por partes."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium
import pytest
from cad_worker.plan_import.read import answer
from cad_worker.plan_import.zones import MAX_ZONES, SIDE_PX, split, write_zones
from PIL import Image

from tests.cad_samples import SAMPLES

MM = 100.0  # 1 unidad del trazo = 100 mm: 10 m son 100 unidades


def reading(paths: list[list[float]], kind: str = "dxf", **extra: Any) -> dict[str, Any]:
    trace = {"width": 300.0, "height": 200.0, "paths": paths, "texts": []}
    return {
        "status": "ready",
        "kind": kind,
        "page": 0,
        "scale": {"mm_per_unit": MM},
        "trace": trace,
        "ops": [],
        **extra,
    }


def test_cores_tile_the_plan_and_crops_share_an_edge() -> None:
    zones = split((0, 0, 250, 120), MM, (300, 200))
    assert len(zones) == 6  # 3 columnas de 8,3 m y 2 filas de 6 m
    assert sum((c[2] - c[0]) * (c[3] - c[1]) for c in (z["core"] for z in zones)) == (
        pytest.approx(250 * 120, abs=0.1)
    )
    first, second = zones[0], zones[1]
    assert first["core"][2] == second["core"][0]
    assert first["box"][2] - second["box"][0] == pytest.approx(20, abs=0.01)  # 1 m de cada lado
    assert first["box"][:2] == [0, 0]  # no se sale de la hoja


def test_a_huge_plan_gets_bigger_zones_not_more_of_them() -> None:
    zones = split((0, 0, 2000, 2000), MM, (2000, 2000))
    assert len(zones) <= MAX_ZONES


def test_only_zones_with_drawing_are_written(tmp_path: Path) -> None:
    zones = write_zones(
        tmp_path / "x.dxf", reading([[10, 10, 40, 10], [260, 180, 290, 180]]), tmp_path
    )
    assert [z["id"] for z in zones] == ["z1", "z2"]
    for zone in zones:
        image = Image.open(tmp_path / zone["file"])
        assert max(image.size) == SIDE_PX
        assert image.getextrema()[0] < 128  # se ve la línea


def test_the_plan_is_the_one_the_walls_cover(tmp_path: Path) -> None:
    wall = {"op": "wall.add", "a": {"x": 1000, "y": 1000}, "b": {"x": 8000, "y": 1000}}
    # La viñeta, lejos de los muros, no suma zonas.
    zones = write_zones(
        tmp_path / "x.dxf",
        reading([[10, 10, 80, 10], [260, 180, 290, 180]], ops=[wall]),
        tmp_path,
    )
    assert len(zones) == 1
    assert zones[0]["box"][2] <= 110


def test_nothing_to_cut_without_scale(tmp_path: Path) -> None:
    assert write_zones(tmp_path / "x.dxf", {"status": "needs_scale"}, tmp_path) == []


def marked_pdf(path: Path, turn: int) -> tuple[float, float]:
    """Hoja de 300 × 200 pt con un cuadro negro donde, ya girada, queda en (250..270, 30..50)."""
    stream = {
        0: "250 150 20 20 re f",  # Y del PDF hacia arriba
        90: "30 250 20 20 re f",
    }[turn]
    width, height = (300, 200) if turn == 0 else (200, 300)
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Rotate {turn}"
        " /Contents 4 0 R >>",
        f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream",
    ]
    body = "%PDF-1.4\n" + "".join(f"{n} 0 obj\n{o}\nendobj\n" for n, o in enumerate(objects, 1))
    path.write_bytes((body + "trailer << /Root 1 0 R >>\n%%EOF").encode())
    document = pdfium.PdfDocument(path)
    size = document[0].get_size()
    document.close()
    return size


def test_a_pdf_crop_shows_that_part_of_the_page(tmp_path: Path) -> None:
    for turn in (0, 90):
        assert marked_pdf(tmp_path / "p.pdf", turn) == (300, 200)
        paths = [[10.0, 10.0, 40.0, 10.0], [250.0, 30.0, 270.0, 50.0]]
        zones = write_zones(tmp_path / "p.pdf", reading(paths, kind="pdf"), tmp_path)
        zone = next(z for z in zones if z["core"][0] <= 260 < z["core"][2] and z["core"][1] <= 40)
        x0, y0, x1, y1 = zone["box"]
        scale = SIDE_PX / max(x1 - x0, y1 - y0)
        image = Image.open(tmp_path / zone["file"])
        assert image.getpixel((round((260 - x0) * scale), round((40 - y0) * scale))) < 60
        assert image.getpixel((round((230 - x0) * scale), round((40 - y0) * scale))) > 200


def test_the_reader_writes_the_crops_when_asked(tmp_path: Path) -> None:
    source = tmp_path / "plano.dxf"
    SAMPLES[0].write_dxf(source)
    folder = tmp_path / "zonas"
    folder.mkdir()
    out = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.plan_import"],
        input=json.dumps({"path": str(source), "kind": "dxf", "zones_dir": str(folder)}).encode(),
        capture_output=True,
        env={"PATH": os.environ["PATH"]},
        check=True,
    )
    zones = json.loads(out.stdout)["zones"]
    assert zones
    assert sorted(p.name for p in folder.iterdir()) == sorted(z["file"] for z in zones)


def test_the_reader_reports_the_sheet_and_then_the_walls(tmp_path: Path) -> None:
    source = tmp_path / "plano.dxf"
    SAMPLES[0].write_dxf(source)
    seen: list[dict[str, Any]] = []
    out = answer({"path": str(source), "kind": "dxf"}, seen.append)
    assert [event["t"] for event in seen] == ["start", "layer"]
    assert seen[0]["trace"] == out["trace"]
    walls = seen[1]["ops"]
    assert walls and walls == out["ops"][: len(walls)]
