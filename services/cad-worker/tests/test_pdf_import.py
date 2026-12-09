"""Importación de PDF de punta a punta (W31) sobre PDF sintéticos con verdad conocida.

Estas pruebas miden la lógica, no la precisión sobre planos reales: esos casos están en el
informe de W31 (ver PR), con sus fuentes y denominadores."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from cad_worker.pdf_import import Calibration, import_pdf
from cad_worker.pdf_import.extract import read_page
from cad_worker.pdf_import.propose import propose_vector

from tests.pdf_fixtures import TruthWall, kitchen_plan, write_scan_pdf, write_vector_pdf

WALL_POS_TOL_MM = 60.0
THICK_TOL_MM = 10.0


def _proposed_walls(ops: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [o for o in ops if o["op"] == "wall.add"]


def _match(truth: TruthWall, proposed: list[dict[str, Any]]) -> bool:
    """Un muro propuesto corresponde si sus extremos caen cerca de los de la verdad (sin orden)."""
    for w in proposed:
        a = (w["a"]["x"], w["a"]["y"])
        b = (w["b"]["x"], w["b"]["y"])
        ta = (truth.x0, truth.y0)
        tb = (truth.x1, truth.y1)
        direct = (
            abs(a[0] - ta[0]) <= WALL_POS_TOL_MM
            and abs(a[1] - ta[1]) <= WALL_POS_TOL_MM
            and abs(b[0] - tb[0]) <= WALL_POS_TOL_MM
            and abs(b[1] - tb[1]) <= WALL_POS_TOL_MM
        )
        swapped = (
            abs(a[0] - tb[0]) <= WALL_POS_TOL_MM
            and abs(a[1] - tb[1]) <= WALL_POS_TOL_MM
            and abs(b[0] - ta[0]) <= WALL_POS_TOL_MM
            and abs(b[1] - ta[1]) <= WALL_POS_TOL_MM
        )
        if (direct or swapped) and abs(w["thickness"] - truth.thickness) <= THICK_TOL_MM:
            return True
    return False


def test_vector_kitchen_scale_walls_openings_and_rooms(tmp_path: Path) -> None:
    plan, truth = kitchen_plan(denominator=50.0)
    pdf = write_vector_pdf(tmp_path / "cocina.pdf", plan)
    result = import_pdf(pdf)
    doc = result.document

    assert doc["mode"] == "vector"
    assert doc["needs"] == []
    assert doc["scale"]["method"] == "dimensions"
    assert doc["scale"]["scale_denominator"] == pytest.approx(50.0, rel=0.01)
    assert doc["scale"]["standard"] is True

    walls = _proposed_walls(doc["ops"])
    matched = sum(1 for t in truth if _match(t, walls))
    # Recall y precisión sobre los 5 muros lógicos del plano sintético.
    assert matched == len(truth), (matched, len(truth), walls)
    assert len(walls) == len(truth)

    openings = [o for o in doc["ops"] if o["op"] == "opening.add"]
    assert len(openings) == 1
    assert openings[0]["width"] == pytest.approx(900, abs=10)
    assert openings[0]["type"] == "door"  # hay arco de apertura en el hueco

    assert len(doc["rooms"]) == 2
    # Caras interiores: 2875 × 3850 mm en cada lado del tabique.
    areas = sorted(r["area_m2"] for r in doc["rooms"])
    assert areas == pytest.approx([11.07, 11.07], abs=0.02)


def test_vector_without_dimensions_needs_calibration(tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "sin_cotas.pdf", plan, with_dims=False)
    doc = import_pdf(pdf).document
    assert doc["scale"] is None
    assert doc["needs"] == ["calibration"]
    assert doc["ops"] == []


def test_calibration_replaces_missing_dimensions(tmp_path: Path) -> None:
    plan, truth = kitchen_plan(denominator=50.0)
    pdf = write_vector_pdf(tmp_path / "calibrado.pdf", plan, with_dims=False)
    mm_per_pt = plan.mm_per_pt
    # Dos puntos separados 6000 mm sobre el muro superior (en pt, origen en la esquina).
    cal = Calibration(p1=(0.0, 0.0), p2=(6000 / mm_per_pt, 0.0), distance_mm=6000.0)
    doc = import_pdf(pdf, calibration=cal).document
    assert doc["scale"]["method"] == "calibration"
    assert doc["needs"] == []
    walls = _proposed_walls(doc["ops"])
    assert sum(1 for t in truth if _match(t, walls)) == len(truth)


def test_scan_pdf_gives_underlay_and_asks_for_calibration(tmp_path: Path) -> None:
    pdf = write_scan_pdf(tmp_path / "escaneo.pdf")
    result = import_pdf(pdf)
    doc = result.document
    assert doc["mode"] == "scan"
    assert doc["needs"] == ["calibration"]
    assert doc["ops"] == []
    assert doc["underlay"]["kind"] == "image"
    assert doc["underlay"]["dpi"] == 150
    assert result.png is not None and result.png.startswith(b"\x89PNG")


def test_scan_pdf_with_calibration_sets_mm_per_px(tmp_path: Path) -> None:
    pdf = write_scan_pdf(tmp_path / "escaneo_cal.pdf", width_pt=600.0, height_pt=400.0)
    # 100 pt = 1000 mm (en el fondo del escaneo)
    cal = Calibration(p1=(0.0, 0.0), p2=(100.0, 0.0), distance_mm=1000.0)
    doc = import_pdf(pdf, calibration=cal).document
    assert doc["needs"] == []
    assert doc["underlay"]["mm_per_px"] == pytest.approx(10.0 * 72 / 150, rel=1e-4)


def test_read_page_out_of_range_is_value_error(tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "p.pdf", plan)
    with pytest.raises(ValueError, match="no existe"):
        read_page(pdf, index=3)


def test_blank_vector_page_gives_empty_proposal(tmp_path: Path) -> None:
    import pymupdf

    doc = pymupdf.open()
    doc.new_page(width=600, height=400)
    pdf = tmp_path / "vacio.pdf"
    doc.save(pdf)
    doc.close()
    result = import_pdf(pdf).document
    assert result["mode"] == "vector"
    assert result["ops"] == []
    assert result["needs"] == ["calibration"]


def test_proposed_ops_respect_schema_limits(tmp_path: Path) -> None:
    """Muros y vanos propuestos respetan los límites de ops-schema."""
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "limites.pdf", plan)
    page = read_page(pdf)
    prop = propose_vector(page)
    for op in prop.ops:
        if op["op"] == "wall.add":
            assert 10 <= op["thickness"] <= 1000
            assert abs(op["a"]["x"]) <= 1_000_000 and abs(op["a"]["y"]) <= 1_000_000
        if op["op"] == "opening.add":
            assert 300 <= op["width"] <= 6000
