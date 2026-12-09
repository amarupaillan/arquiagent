"""Geometría de muros, vanos y recintos a partir de segmentos en mm (W31)."""

from __future__ import annotations

import math

import pytest
from cad_worker.pdf_import.geometry import Seg, merge_walls, rooms_from_walls, wall_candidates


def _seg(x0: float, y0: float, x1: float, y1: float) -> Seg:
    return Seg(x0, y0, x1, y1)


def _pair(y: float, x0: float, x1: float, thickness: float) -> list[Seg]:
    """Muro horizontal dibujado como dos líneas separadas `thickness`."""
    return [_seg(x0, y, x1, y), _seg(x0, y + thickness, x1, y + thickness)]


def test_double_line_makes_one_wall_with_thickness_and_centerline() -> None:
    walls, unpaired = wall_candidates(_pair(0, 0, 4000, 150))
    assert unpaired == 0
    assert len(walls) == 1
    w = walls[0]
    assert w.thickness == pytest.approx(150)
    assert min(w.x0, w.x1) == pytest.approx(0)
    assert max(w.x0, w.x1) == pytest.approx(4000)
    assert w.y0 == pytest.approx(75)
    assert w.y1 == pytest.approx(75)


def test_single_line_is_unpaired() -> None:
    walls, unpaired = wall_candidates([_seg(0, 0, 4000, 0)])
    assert walls == []
    assert unpaired == 1


def test_lines_closer_than_80_or_farther_than_400_are_not_walls() -> None:
    too_thin = _pair(0, 0, 4000, 40)
    too_thick = _pair(0, 0, 4000, 500)
    assert wall_candidates(too_thin)[0] == []
    assert wall_candidates(too_thick)[0] == []


def test_overlap_shorter_than_300_is_not_a_wall() -> None:
    segs = [_seg(0, 0, 4000, 0), _seg(3800, 150, 8000, 150)]  # solape de 200 mm
    assert wall_candidates(segs)[0] == []


def test_short_segments_are_ignored() -> None:
    segs = [_seg(0, 0, 100, 0), _seg(0, 100, 100, 100)]
    walls, unpaired = wall_candidates(segs)
    assert walls == [] and unpaired == 0


def test_near_parallel_pair_within_tolerance_is_a_wall() -> None:
    # Dos líneas casi paralelas (≈1°): el eje se calcula en cada extremo.
    angle = math.radians(1.0)
    segs = [_seg(0, 0, 4000, 0), _seg(0, 150, 4000 * math.cos(angle), 150 + 4000 * math.sin(angle))]
    walls, _ = wall_candidates(segs)
    assert len(walls) == 1
    # El espesor medio de una cuña de 1° sobre 4 m: entre 150 y ~220 mm.
    assert 150 <= walls[0].thickness <= 230


def test_merge_collapses_duplicate_pairs_into_one_wall() -> None:
    # Tres líneas en el mismo muro dan dos pares equivalentes.
    segs = [_seg(0, 0, 4000, 0), _seg(0, 150, 4000, 150), _seg(0, 150, 2000, 150)]
    walls, _ = wall_candidates(segs)
    pieces = merge_walls(walls)
    assert len(pieces) == 1
    assert pieces[0].openings == []
    assert pieces[0].thickness == pytest.approx(150)


def test_gap_between_600_and_2000_becomes_opening() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 2900, 6000, 150)  # hueco de 900 mm
    pieces = merge_walls(wall_candidates(segs)[0])
    assert len(pieces) == 1
    piece = pieces[0]
    assert len(piece.openings) == 1
    offset, width = piece.openings[0]
    assert offset == pytest.approx(2000, abs=1)
    assert width == pytest.approx(900, abs=1)


def test_gap_wider_than_2000_splits_wall() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 4500, 6000, 150)  # hueco de 2500 mm
    pieces = merge_walls(wall_candidates(segs)[0])
    assert len(pieces) == 2
    assert all(p.openings == [] for p in pieces)


def test_gap_below_600_is_continuity_not_opening() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 2400, 6000, 150)  # hueco de 400 mm
    pieces = merge_walls(wall_candidates(segs)[0])
    assert len(pieces) == 1
    assert pieces[0].openings == []


def test_rooms_are_closed_faces_of_wall_centerlines() -> None:
    # Caja 6000 × 4000 con tabique en x = 3000: dos recintos (ejes de muro, no caras).
    segs: list[Seg] = []
    segs += _pair(0, 0, 6000, 150)
    segs += [_seg(0, 0, 0, 4000), _seg(150, 0, 150, 4000)]  # muro izquierdo como par
    segs += [_seg(6000, 0, 6000, 4000), _seg(6150, 0, 6150, 4000)]  # derecho
    segs += _pair(4000, 0, 6000, 150)
    segs += [_seg(3000, 0, 3000, 4000), _seg(3100, 0, 3100, 4000)]  # tabique 100 mm
    pieces = merge_walls(wall_candidates(segs)[0])
    rooms = rooms_from_walls(pieces)
    areas = sorted(round(abs(_area(r)) / 1e6, 2) for r in rooms)
    assert len(rooms) == 2
    # Áreas entre caras interiores de los muros: izquierda 2850 × 3850, derecha 2900 × 3850 mm.
    assert areas == pytest.approx([10.97, 11.17], abs=0.02)


def _area(poly: list[tuple[float, float]]) -> float:
    return (
        sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1], strict=True))
        / 2.0
    )
