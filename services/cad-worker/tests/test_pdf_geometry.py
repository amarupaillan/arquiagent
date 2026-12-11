"""Geometría de muros, vanos y recintos a partir de segmentos en mm (W31)."""

from __future__ import annotations

import math
import random

import pytest
from cad_worker.pdf_import import geometry
from cad_worker.pdf_import.geometry import Seg, merge_walls, rooms_from_walls, wall_candidates


def _seg(x0: float, y0: float, x1: float, y1: float) -> Seg:
    return Seg(x0, y0, x1, y1)


def _pair(y: float, x0: float, x1: float, thickness: float) -> list[Seg]:
    """Muro horizontal dibujado como dos líneas separadas `thickness`."""
    return [_seg(x0, y, x1, y), _seg(x0, y + thickness, x1, y + thickness)]


def test_double_line_makes_one_wall_with_thickness_and_centerline() -> None:
    found = wall_candidates(_pair(0, 0, 4000, 150))
    assert (found.paired, found.unpaired) == (2, 0)
    assert len(found.walls) == 1
    w = found.walls[0]
    assert w.thickness == pytest.approx(150)
    assert min(w.x0, w.x1) == pytest.approx(0)
    assert max(w.x0, w.x1) == pytest.approx(4000)
    assert w.y0 == pytest.approx(75)
    assert w.y1 == pytest.approx(75)


def test_single_line_is_unpaired() -> None:
    found = wall_candidates([_seg(0, 0, 4000, 0)])
    assert found.walls == []
    assert (found.paired, found.unpaired) == (0, 1)


def test_lines_closer_than_80_or_farther_than_400_are_not_walls() -> None:
    too_thin = _pair(0, 0, 4000, 40)
    too_thick = _pair(0, 0, 4000, 500)
    assert wall_candidates(too_thin).walls == []
    assert wall_candidates(too_thick).walls == []


def test_overlap_shorter_than_300_is_not_a_wall() -> None:
    segs = [_seg(0, 0, 4000, 0), _seg(3800, 150, 8000, 150)]  # solape de 200 mm
    assert wall_candidates(segs).walls == []


def test_short_segments_are_ignored() -> None:
    segs = [_seg(0, 0, 100, 0), _seg(0, 100, 100, 100)]
    found = wall_candidates(segs)
    assert found.walls == [] and found.paired == found.unpaired == 0


def test_near_parallel_pair_within_tolerance_is_a_wall() -> None:
    # Dos líneas casi paralelas (≈1°): el eje se calcula en cada extremo.
    angle = math.radians(1.0)
    segs = [_seg(0, 0, 4000, 0), _seg(0, 150, 4000 * math.cos(angle), 150 + 4000 * math.sin(angle))]
    walls = wall_candidates(segs).walls
    assert len(walls) == 1
    # El espesor medio de una cuña de 1° sobre 4 m: entre 150 y ~220 mm.
    assert 150 <= walls[0].thickness <= 230


def test_merge_collapses_duplicate_pairs_into_one_wall() -> None:
    # Tres líneas en el mismo muro dan dos pares equivalentes.
    segs = [_seg(0, 0, 4000, 0), _seg(0, 150, 4000, 150), _seg(0, 150, 2000, 150)]
    pieces = merge_walls(wall_candidates(segs).walls)
    assert len(pieces) == 1
    assert pieces[0].openings == []
    assert pieces[0].thickness == pytest.approx(150)


def test_gap_between_600_and_2000_becomes_opening() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 2900, 6000, 150)  # hueco de 900 mm
    pieces = merge_walls(wall_candidates(segs).walls)
    assert len(pieces) == 1
    piece = pieces[0]
    assert len(piece.openings) == 1
    offset, width = piece.openings[0]
    assert offset == pytest.approx(2000, abs=1)
    assert width == pytest.approx(900, abs=1)


def test_gap_wider_than_2000_splits_wall() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 4500, 6000, 150)  # hueco de 2500 mm
    pieces = merge_walls(wall_candidates(segs).walls)
    assert len(pieces) == 2
    assert all(p.openings == [] for p in pieces)


def test_gap_below_600_is_continuity_not_opening() -> None:
    segs = _pair(0, 0, 2000, 150) + _pair(0, 2400, 6000, 150)  # hueco de 400 mm
    pieces = merge_walls(wall_candidates(segs).walls)
    assert len(pieces) == 1
    assert pieces[0].openings == []


def test_hatch_of_parallel_lines_is_not_a_wall() -> None:
    """21 líneas cada 200 mm (achurado o trama de piso): cada línea interior tiene pareja a 200 mm
    a cada lado. No es un muro; antes salía uno falso de 200 mm."""
    found = wall_candidates([_seg(0, 200 * k, 3000, 200 * k) for k in range(21)])
    assert merge_walls(found.walls) == []
    assert (found.paired, found.unpaired, found.pattern) == (0, 21, 19)


def test_axis_line_inside_a_wall_is_not_a_face() -> None:
    """Muro de 200 mm con su eje dibujado al medio. El eje no es cara: sale un muro de 200 mm
    centrado en el eje (antes, los pares con el eje lo dejaban en 100 mm)."""
    found = wall_candidates(_pair(0, 0, 4000, 200) + [_seg(0, 100, 4000, 100)])
    pieces = merge_walls(found.walls)
    assert len(pieces) == 1
    assert pieces[0].thickness == pytest.approx(200)
    assert pieces[0].start[1] == pytest.approx(100)
    assert (found.paired, found.unpaired, found.pattern) == (2, 1, 1)


def test_line_with_walls_on_both_sides_in_different_stretches_keeps_both() -> None:
    """Una cara compartida por un muro a cada lado, pero en tramos distintos, no es trama."""
    segs = [_seg(0, 0, 8000, 0), _seg(0, 150, 3000, 150), _seg(5000, -150, 8000, -150)]
    found = wall_candidates(segs)
    pieces = merge_walls(found.walls)
    assert len(pieces) == 2
    assert all(p.thickness == pytest.approx(150) for p in pieces)
    assert found.pattern == 0


def test_pairing_skips_lines_that_cannot_form_a_wall(monkeypatch: pytest.MonkeyPatch) -> None:
    """2000 líneas paralelas a 1 m entre sí y 2000 tramos colineales sin solape: ningún par puede
    ser muro y `_pair_wall` no se llama ni una vez (antes, una vez por par: unos 4 millones)."""
    calls = 0
    pair_wall = geometry._pair_wall

    def counting(s: Seg, t: Seg) -> geometry.Wall | None:
        nonlocal calls
        calls += 1
        return pair_wall(s, t)

    monkeypatch.setattr(geometry, "_pair_wall", counting)
    rows = [_seg(0, 1000 * k, 1000, 1000 * k) for k in range(2000)]
    dashes = [_seg(-500, 300 * k, -500, 300 * k + 200) for k in range(2000)]
    found = wall_candidates(rows + dashes)
    assert found.walls == []
    assert calls == 0


def _random_segments(rng: random.Random, count: int) -> list[Seg]:
    """Segmentos al azar en un cuadrado de 3 m, con ángulos cerca de 0°, 45°, 90° y 180° (±1,6°)
    y largos de 0,15 a 60 m: muchos pares válidos, cruces entre grupos de ángulo y tramos largos
    inclinados, que son el caso límite de la poda."""
    segs = []
    for _ in range(count):
        angle = math.radians(rng.choice((0.0, 45.0, 90.0, 179.5)) + rng.uniform(-1.6, 1.6))
        length = rng.choice((rng.uniform(150, 3000), rng.uniform(3000, 60_000)))
        cx, cy = rng.uniform(0, 3000), rng.uniform(0, 3000)
        dx, dy = math.cos(angle) * length / 2, math.sin(angle) * length / 2
        segs.append(_seg(cx - dx, cy - dy, cx + dx, cy + dy))
    return segs


def test_pruning_keeps_every_pair_that_brute_force_accepts() -> None:
    """La poda por offset y avance no pierde ningún par: con segmentos al azar (semilla fija) se
    compara con todos los pares posibles."""
    segs = _random_segments(random.Random(31), 400)
    expected = {
        (i, j)
        for i in range(len(segs))
        for j in range(i + 1, len(segs))
        if geometry._angle_diff(segs[i].angle_deg(), segs[j].angle_deg()) <= geometry.ANGLE_TOL_DEG
        and (geometry._pair_wall(segs[i], segs[j]) or geometry._pair_wall(segs[j], segs[i]))
    }
    assert len(expected) > 100  # la prueba ejercita muchos pares válidos
    assert expected <= set(geometry._candidate_pairs(segs))


def test_pruning_keeps_a_long_tilted_pair_at_the_overlap_limit() -> None:
    """Caso límite de la poda por avance: una línea de 60 m a 0° y otra a 1,99° que la solapa
    301 mm en su propio marco. En el marco común (1°) el solape baja de 300 mm; la holgura por giro
    mantiene el par."""
    tilt = math.radians(1.99)
    s = _seg(0, 0, 60_000, 0)
    t = _seg(59_699, 200, 59_699 + 330 * math.cos(tilt), 200 + 330 * math.sin(tilt))
    assert geometry._pair_wall(s, t) is not None
    assert list(geometry._candidate_pairs([s, t])) == [(0, 1)]
    assert len(wall_candidates([s, t]).walls) == 1


def test_clustering_compares_only_nearby_candidates(monkeypatch: pytest.MonkeyPatch) -> None:
    """3000 candidatos paralelos a 1 m entre sí: ninguno es tramo de otro y no se comparan
    (antes, todos contra todos dentro del grupo de ángulo)."""
    calls = 0
    same_wall = geometry._same_wall

    def counting(a: geometry.Wall, b: geometry.Wall) -> bool:
        nonlocal calls
        calls += 1
        return same_wall(a, b)

    monkeypatch.setattr(geometry, "_same_wall", counting)
    walls = [geometry.Wall(0, 1000 * k, 1000, 1000 * k, 150) for k in range(3000)]
    assert len(merge_walls(walls)) == 3000
    assert calls == 0


def _wall_angle(w: geometry.Wall) -> float:
    return math.degrees(math.atan2(w.y1 - w.y0, w.x1 - w.x0)) % 180.0


def _random_wall_pieces(rng: random.Random, lines: int) -> list[geometry.Wall]:
    """Tramos de muro al azar: cada recta se parte en 2 a 6 tramos con huecos de 0 a 2,5 m, desvío
    lateral de hasta ±250 mm y espesor de 80 a 400 mm. Las rectas, de hasta 60 m, se cruzan y
    se inclinan hasta ±1,6° alrededor de 0°, 45°, 90° y 180°."""
    walls = []
    for seg in _random_segments(rng, lines):
        ux, uy = seg.dx / seg.length, seg.dy / seg.length
        along = 0.0
        for _ in range(rng.randint(2, 6)):
            piece = rng.uniform(300, 0.4 * seg.length + 300)
            side = rng.uniform(-250, 250)
            x0, y0 = seg.x0 + ux * along - uy * side, seg.y0 + uy * along + ux * side
            walls.append(
                geometry.Wall(x0, y0, x0 + ux * piece, y0 + uy * piece, rng.uniform(80, 400))
            )
            along += piece + rng.uniform(0, 2500)
    return walls


def test_clustering_matches_brute_force() -> None:
    """Agrupar solo vecinos por offset da los mismos grupos que comparar todos los pares
    (semilla fija; huecos y desvíos a ambos lados de los umbrales)."""
    walls = _random_wall_pieces(random.Random(46), 80)
    parent = list(range(len(walls)))

    def find(k: int) -> int:
        while parent[k] != k:
            k = parent[k]
        return k

    for i in range(len(walls)):
        for j in range(i + 1, len(walls)):
            close = geometry._angle_diff(_wall_angle(walls[i]), _wall_angle(walls[j]))
            if close <= geometry.ANGLE_TOL_DEG and geometry._same_wall(walls[i], walls[j]):
                parent[find(j)] = find(i)
    expected: dict[int, list[int]] = {}
    for k in range(len(walls)):
        expected.setdefault(find(k), []).append(k)
    position = {id(w): k for k, w in enumerate(walls)}
    got = [[position[id(w)] for w in group] for group in geometry._cluster(walls)]
    assert sorted(got) == sorted(expected.values())
    assert sum(1 for group in got if len(group) > 1) >= 10 and len(got) >= 30  # no es trivial


_TILT = math.radians(1.95)
_FAR_Y = -220 - 150 * math.sin(_TILT)


@pytest.mark.parametrize(
    "walls",
    [
        # Tramo corto con el eje a 220 mm (tope: 25 + 400 / 2): el medio espesor abre la ventana.
        [geometry.Wall(0, 0, 1000, 0, 400), geometry.Wall(1100, -220, 1400, -220, 400)],
        # Muro de 60 m y un tramo a 1,95°, 1999 mm más allá de su fin y 220 mm al costado: en el
        # marco común (1°) quedan a 255 mm; el giro abre la ventana.
        [
            geometry.Wall(0, 0, 60_000, 0, 400),
            geometry.Wall(
                61_999, _FAR_Y, 61_999 + 300 * math.cos(_TILT), _FAR_Y + 300 * math.sin(_TILT), 400
            ),
        ],
    ],
    ids=["half-thickness", "tilt"],
)
def test_clustering_window_reaches_pieces_at_the_limit(walls: list[geometry.Wall]) -> None:
    assert geometry._same_wall(walls[0], walls[1])
    assert len(geometry._cluster(walls)) == 1


def test_rooms_are_closed_faces_of_wall_centerlines() -> None:
    # Caja 6000 × 4000 con tabique en x = 3000: dos recintos (ejes de muro, no caras).
    segs: list[Seg] = []
    segs += _pair(0, 0, 6000, 150)
    segs += [_seg(0, 0, 0, 4000), _seg(150, 0, 150, 4000)]  # muro izquierdo como par
    segs += [_seg(6000, 0, 6000, 4000), _seg(6150, 0, 6150, 4000)]  # derecho
    segs += _pair(4000, 0, 6000, 150)
    segs += [_seg(3000, 0, 3000, 4000), _seg(3100, 0, 3100, 4000)]  # tabique 100 mm
    pieces = merge_walls(wall_candidates(segs).walls)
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
