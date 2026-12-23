"""`plan_import`: un plano exportado de CAD entra con sus medidas reales.

Las muestras son planos inventados con su verdad al lado (`cad_samples`): prueban la lógica, no la
precisión sobre planos de verdad (D32)."""

from __future__ import annotations

import json
import subprocess
import sys
from functools import cache
from pathlib import Path
from tempfile import mkdtemp
from typing import Any

import pytest
from cad_worker.plan_import.read import answer

from tests.cad_samples import SAMPLES, Sample
from tests.plan_import_score import score

BY_NAME = {s.name: s for s in SAMPLES}
READABLE = [
    "rectangulo",
    "cocina_l",
    "recintos",
    "muro_inclinado",
    "reducido",
    "cargado",
    "planta_elevacion",
]
# Lo que todavía no lee: la campana de 5,6 m (el máximo es 5) y el porte de seis mesas con sillas.
EQUIPMENT_MISSED = {"cargado": 7}
FOLDER = Path(mkdtemp(prefix="plan-import-"))


@cache
def file(name: str, kind: str) -> Path:
    path = FOLDER / f"{name}.{kind}"
    getattr(BY_NAME[name], f"write_{kind}")(path)
    return path


@cache
def read(name: str, kind: str) -> dict[str, Any]:
    return answer({"path": str(file(name, kind)), "kind": kind})


@pytest.mark.parametrize("kind", ["pdf", "dxf"])
@pytest.mark.parametrize("name", READABLE)
def test_walls_openings_and_equipment_have_their_real_size(name: str, kind: str) -> None:
    sample: Sample = BY_NAME[name]
    out = read(name, kind)
    assert out["status"] == "ready"
    assert out["scale"]["sure"], out["scale"]
    found = score(out, sample.truth, sample.pdf_placement if kind == "pdf" else None)
    assert found.walls == found.walls_total, found.missing
    assert not found.walls_extra
    assert found.worst_mm <= (3.0 if kind == "pdf" else 0.5)
    assert found.openings == found.openings_total, found.missing
    assert found.openings_extra == 0
    assert found.equipment >= found.equipment_total - EQUIPMENT_MISSED.get(name, 0) - (
        name == "recintos" and kind == "pdf"  # el inodoro sin nombre
    ), found.missing
    assert found.columns == found.columns_total or kind == "pdf"


def test_a_reduced_print_follows_the_dimensions_not_the_title_block() -> None:
    sample = BY_NAME["reducido"]
    out = read("reducido", "pdf")
    assert out["scale"]["ratio"] != sample.printed_ratio
    assert out["scale"]["mm_per_unit"] == pytest.approx(sample.real_ratio * 25.4 / 72, rel=0.002)
    assert any("otro tamaño" in n for n in out["notes"])


def test_the_page_with_the_plan_is_picked_and_can_be_changed() -> None:
    sample = BY_NAME["planta_elevacion"]
    out = read("planta_elevacion", "pdf")
    assert out["page"] == sample.plan_page
    assert len(out["pages"]) == sample.pages
    path = str(file("planta_elevacion", "pdf"))
    assert answer({"path": path, "kind": "pdf", "page": 0})["page"] == 0
    with pytest.raises(ValueError, match="no tiene página"):
        answer({"path": path, "kind": "pdf", "page": 99})


def test_without_text_it_asks_and_a_known_measure_is_enough() -> None:
    sample = BY_NAME["sin_texto"]
    out = read("sin_texto", "pdf")
    assert out["status"] == "needs_scale"
    assert out["scale"] is None and out["ops"] == []
    assert out["trace"]["paths"], "la vista previa se necesita para marcar los dos puntos"
    wall = max(sample.truth.walls, key=lambda w: w.length)
    a, b = sample.pdf_placement.apply(wall.a), sample.pdf_placement.apply(wall.b)
    asked = {"kind": "measure", "a": a, "b": b, "mm": wall.length}
    path = str(file("sin_texto", "pdf"))
    measured = answer({"path": path, "kind": "pdf", "page": out["page"], "scale": asked})
    found = score(measured, sample.truth, sample.pdf_placement)
    assert measured["status"] == "ready" and found.walls == found.walls_total, found.missing
    assert found.worst_mm <= 5.0


def test_a_scan_is_told_apart() -> None:
    out = read("escaneado", "pdf")
    assert out["status"] == "scanned"
    assert out["ops"] == []


def test_only_a_part_of_the_sheet_can_be_read() -> None:
    sample = BY_NAME["cocina_l"]
    x0, y0, x1, y1 = sample.truth.box()
    a = sample.pdf_placement.apply((x0 - 1200, y0 - 1200))
    b = sample.pdf_placement.apply((x1 + 1200, y1 + 1200))
    area = [min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]
    out = answer({"path": str(file("cocina_l", "pdf")), "kind": "pdf", "area": area})
    found = score(out, sample.truth, sample.pdf_placement)
    assert found.walls == found.walls_total and not found.walls_extra
    empty = answer({"path": str(file("cocina_l", "pdf")), "kind": "pdf", "area": [1, 1, 2, 2]})
    assert empty["status"] == "empty"


@pytest.mark.parametrize("kind", ["pdf", "dxf"])
@pytest.mark.parametrize("name", READABLE)
def test_every_operation_has_its_piece_and_the_answer_is_json(name: str, kind: str) -> None:
    out = read(name, kind)
    assert [p["id"] for p in out["pieces"]] == [o["id"] for o in out["ops"]]
    json.dumps(out, allow_nan=False)
    walls = {o["id"] for o in out["ops"] if o["op"] == "wall.add"}
    assert all(o["wall_id"] in walls for o in out["ops"] if o["op"] == "opening.add")
    assert all(p["why"] for p in out["pieces"] if p["sure"] == "assumed")


def _run(request: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    done = subprocess.run(
        [sys.executable, "-I", "-m", "cad_worker.plan_import"],
        input=json.dumps(request).encode(),
        capture_output=True,
        timeout=120,
    )
    return done.returncode, json.loads(done.stdout)


def test_the_command_reads_and_rejects(tmp_path: Path) -> None:
    code, out = _run({"path": str(file("rectangulo", "pdf")), "kind": "pdf"})
    assert code == 0 and out["status"] == "ready"
    broken = tmp_path / "roto.pdf"
    broken.write_bytes(b"%PDF-1.7\nesto no es un plano")
    code, out = _run({"path": str(broken), "kind": "pdf"})
    assert code == 2 and out["error"]
