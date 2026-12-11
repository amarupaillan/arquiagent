"""Escala y cotas de un PDF (W31)."""

from __future__ import annotations

import pytest
from cad_worker.pdf_import.scale import (
    PT_TO_PAPER_MM,
    Calibration,
    DimensionText,
    Line,
    deduce_scale,
    parse_dimension_mm,
)


@pytest.mark.parametrize(
    ("text", "mm"),
    [
        ("6000", 6000.0),
        ("1.250", 1250.0),  # miles con punto
        ("900 mm", 900.0),
        ("120 cm", 1200.0),
        ("2,5 m", 2500.0),
        ("1,25", 1250.0),  # decimales sin unidad: metros
        ("1.25", 1250.0),
    ],
)
def test_parse_dimension_accepts_common_formats(text: str, mm: float) -> None:
    assert parse_dimension_mm(text) == pytest.approx(mm)


@pytest.mark.parametrize("text", ["", "cocina", "A-12", "3", "99999999", "12 kg"])
def test_parse_dimension_rejects_non_dimensions(text: str) -> None:
    assert parse_dimension_mm(text) is None


def _dim(mm: float, line_len_pt: float, idx: int) -> tuple[DimensionText, Line]:
    y = 100.0 * idx
    text = DimensionText(
        str(int(mm)), cx=line_len_pt / 2, cy=y - 3, size=8.0, dir=(1.0, 0.0), mm=mm
    )
    return text, Line(0, y, line_len_pt, y)


def test_scale_from_three_consistent_dimensions() -> None:
    mm_per_pt = 50 * 25.4 / 72  # 1:50 impreso
    pairs = [
        _dim(6000, 6000 / mm_per_pt, 1),
        _dim(3000, 3000 / mm_per_pt, 2),
        _dim(900, 900 / mm_per_pt, 3),
    ]
    scale = deduce_scale([p[0] for p in pairs], [p[1] for p in pairs])
    assert scale is not None
    assert scale.mm_per_pt == pytest.approx(mm_per_pt, rel=1e-9)
    assert scale.scale_denominator == pytest.approx(50.0, rel=1e-9)
    assert scale.is_standard
    assert scale.samples == 3 and scale.inliers == 3


def test_scale_needs_three_dimensions() -> None:
    mm_per_pt = 50 * 25.4 / 72
    pairs = [_dim(6000, 6000 / mm_per_pt, 1), _dim(3000, 3000 / mm_per_pt, 2)]
    assert deduce_scale([p[0] for p in pairs], [p[1] for p in pairs]) is None


def test_scale_rejects_inconsistent_dimensions() -> None:
    """Tres cotas que no concuerdan (60/40 % de acuerdo) no dan escala: se pregunta."""
    mm_per_pt = 50 * 25.4 / 72
    pairs = [
        _dim(6000, 6000 / mm_per_pt, 1),
        _dim(3000, 3000 / mm_per_pt * 1.3, 2),
        _dim(900, 900 / mm_per_pt * 0.6, 3),
        _dim(1200, 1200 / mm_per_pt * 1.8, 4),
    ]
    assert deduce_scale([p[0] for p in pairs], [p[1] for p in pairs]) is None


def test_scale_ignores_perpendicular_lines() -> None:
    mm_per_pt = 50 * 25.4 / 72
    pairs = [
        _dim(6000, 6000 / mm_per_pt, 1),
        _dim(3000, 3000 / mm_per_pt, 2),
        _dim(900, 900 / mm_per_pt, 3),
    ]
    # Línea vertical cerca del texto: no es línea de cota horizontal, no cuenta.
    vertical = Line(10, 0, 10, 500)
    scale = deduce_scale([p[0] for p in pairs], [vertical] + [p[1] for p in pairs])
    assert scale is not None and scale.inliers == 3


def test_calibration_gives_mm_per_pt_from_two_points() -> None:
    cal = Calibration(p1=(0.0, 0.0), p2=(300.0, 400.0), distance_mm=5000.0)
    scale = cal.to_scale()
    assert scale.method == "calibration"
    assert scale.mm_per_pt == pytest.approx(5000.0 / 500.0)


@pytest.mark.parametrize("distance", [0.0, -1.0])
def test_calibration_rejects_non_positive_distance(distance: float) -> None:
    with pytest.raises(ValueError, match="distance_mm"):
        Calibration(p1=(0.0, 0.0), p2=(1.0, 0.0), distance_mm=distance)


def test_calibration_rejects_same_point() -> None:
    with pytest.raises(ValueError, match="mismo punto"):
        Calibration(p1=(2.0, 2.0), p2=(2.0, 2.0), distance_mm=100.0)


@pytest.mark.parametrize(
    ("p1", "p2", "distance"),
    [
        ((0.0, 0.0), (1.0, 0.0), float("inf")),  # 1e400 en el JSON del trabajo llega como inf
        ((0.0, 0.0), (1.0, 0.0), float("nan")),
        ((float("nan"), 0.0), (1.0, 0.0), 100.0),
        ((0.0, 0.0), (float("inf"), 0.0), 100.0),
    ],
)
def test_calibration_rejects_non_finite_values(
    p1: tuple[float, float], p2: tuple[float, float], distance: float
) -> None:
    """Un valor no finito daría una escala NaN o infinita y un JSON de propuesta inválido."""
    with pytest.raises(ValueError, match="finitos"):
        Calibration(p1=p1, p2=p2, distance_mm=distance)


@pytest.mark.parametrize(
    ("p2", "distance"),
    [
        ((1e-300, 0.0), 1e10),  # mm/pt infinito
        ((100.0, 0.0), 0.001),  # 1e-5 mm/pt: ampliación de más de 10:1
        ((1.0, 0.0), 1e6),  # 1e6 mm/pt: más allá de 1:20 000
    ],
)
def test_calibration_rejects_scales_outside_drawing_range(
    p2: tuple[float, float], distance: float
) -> None:
    """Una escala fuera de 10:1 … 1:20 000 es un error al marcar puntos o distancia, no un plano,
    y una infinita dejaría `Infinity` en el JSON de la propuesta."""
    with pytest.raises(ValueError, match="fuera de rango"):
        Calibration(p1=(0.0, 0.0), p2=p2, distance_mm=distance)


def test_calibration_accepts_both_ends_of_the_drawing_range() -> None:
    """Un detalle 10:1 y un emplazamiento 1:20 000 (con un margen de redondeo hacia adentro)."""
    detail_mm = 100 * PT_TO_PAPER_MM / 10 * 1.0001
    site_mm = 100 * PT_TO_PAPER_MM * 20_000 * 0.9999
    detail = Calibration(p1=(0.0, 0.0), p2=(100.0, 0.0), distance_mm=detail_mm)
    site = Calibration(p1=(0.0, 0.0), p2=(100.0, 0.0), distance_mm=site_mm)
    assert detail.to_scale().scale_denominator == pytest.approx(0.1, rel=1e-3)
    assert site.to_scale().scale_denominator == pytest.approx(20_000, rel=1e-3)
