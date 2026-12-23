"""Lo que enseñaron dos planos de verdad (S7, rama `claude/focused-gates-4lw8ev`).

Los planos son de clientes y no están aquí: cada falla se repite con un dibujo mínimo inventado."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from cad_worker.plan_import.model import Arc, Drawing, Line, Shape
from cad_worker.plan_import.names import layer_kind
from cad_worker.plan_import.pdf_source import _spaced, read_pdf
from cad_worker.plan_import.pieces import _Guides
from cad_worker.plan_import.read import _recognise, _whole_leaves, _whole_squares
from cad_worker.plan_import.scale import (
    PT_MM,
    DimText,
    Scale,
    Span,
    from_dims,
    of_main_drawing,
    parse_dim,
)
from cad_worker.plan_import.walls import SOLID_MM, Wall, find_walls

from tests.pdf_fixtures import write_content_pdf


def test_the_name_of_a_referenced_file_does_not_change_the_kind_of_a_layer() -> None:
    assert layer_kind("XREF_PISO_-1|A-WALL") == layer_kind("A-WALL") == "wall"


def test_a_narrow_one_does_not_split_a_number() -> None:
    last = ("1", (0.0, 0.0), 0.0, 10.0, (0.0, 0.0, 2.0, 7.0))
    near = (5.0, 0.0, 10.0, 7.0)
    assert _spaced(last, near, 0.0, 10.0)
    assert not _spaced(last, near, 0.0, 10.0, digits=True)
    assert _spaced(last, (7.0, 0.0, 12.0, 7.0), 0.0, 10.0, digits=True)


def test_a_level_is_not_a_dimension() -> None:
    assert not parse_dim("+0.30")
    assert not parse_dim("±0.00")
    assert parse_dim("0.30")


def _dims(values: list[float], extra: float) -> list[DimText]:
    """Cotas en centímetros de una lámina 1:75, con `extra` puntos de sobra en cada línea."""
    out = []
    for i, cm in enumerate(values):
        length = cm * 10 / (75 * PT_MM) + extra
        span = Span((0.0, i * 20.0), (length, i * 20.0))
        out.append(DimText(str(cm), {"cm": cm * 10, "mm": cm, "m": cm * 1000}, (span,)))
    return out


def test_dimension_lines_cut_short_still_confirm_the_printed_scale() -> None:
    values = [80.0, 120.0, 150.0, 210.0, 260.0, 340.0]
    scale = from_dims(_dims(values, -4.0), pdf=True, printed=[75])
    assert scale is not None
    assert round(scale.mm_per_unit / PT_MM) == 75
    assert (scale.unit, scale.agree) == ("cm", len(values))


def test_equal_dimensions_do_not_confirm_a_printed_scale() -> None:
    """Con un solo largo, un sobrante y otra escala se ven iguales: eso no es una prueba."""
    scale = from_dims(_dims([200.0] * 6, -4.0), pdf=True, printed=[75])
    assert scale is None or not scale.sure


def test_two_triangles_are_a_pillar_again() -> None:
    a, b, c, d = (0.0, 0.0), (700.0, 0.0), (700.0, 700.0), (0.0, 700.0)
    halves = [Shape((a, b, c), filled=True), Shape((a, c, d), filled=True)]
    whole = _whole_squares(Drawing(width=1000.0, height=1000.0, shapes=halves))
    assert [len(s.points) for s in whole.shapes] == [4]
    alone = Drawing(width=1000.0, height=1000.0, shapes=halves[:1])
    assert _whole_squares(alone).shapes == halves[:1]


def test_a_thick_wall_is_read_only_if_it_is_painted() -> None:
    faces = [Line((0.0, 0.0), (6000.0, 0.0)), Line((0.0, 500.0), (6000.0, 500.0))]
    assert find_walls(faces, [], 4.0) == []
    [wall] = find_walls(faces, [], 4.0, thickest=SOLID_MM)
    assert round(wall.thickness) == 500


def test_lines_are_found_by_their_ends() -> None:
    lines = [Line((0.0, 0.0), (2600.0, 0.0)), Line((9000.0, 0.0), (9000.0, 900.0))]
    assert _Guides(lines).touching(2590.0, -5.0, 2610.0, 5.0) == [lines[0]]
    assert _Guides(lines).touching(1000.0, -5.0, 1200.0, 5.0) == []


# ---------- Hojas completas: FVDM y SANAGUS ----------


def test_what_the_pdf_clips_is_not_part_of_the_plan(tmp_path: Path) -> None:
    """Una referencia recortada viaja entera: a la izquierda de x=200 no se ve ni se imprime."""
    pdf = write_content_pdf(
        tmp_path / "clip.pdf",
        b"q 200 0 m 600 0 l 600 400 l 200 400 l h W n "
        b"50 100 m 150 100 l S 100 200 m 300 200 l S 250 300 m 350 300 l S "
        b"100 20 200 30 re f Q 20 390 m 120 390 l S",
    )
    drawing = read_pdf(pdf, 0)
    ends = sorted((round(ln.a[0]), round(ln.b[0]), round(ln.a[1])) for ln in drawing.lines)
    assert ends == [(20, 120, 10), (200, 300, 200), (250, 350, 100)]
    [block] = [s for s in drawing.shapes if s.filled]
    assert (min(p[0] for p in block.points), max(p[0] for p in block.points)) == (200, 300)


def test_new_partitions_are_walls_and_constructive_dimensions_are_not() -> None:
    assert layer_kind("XREF-PISO 10|A-SE CONSTRUYE") == "wall"
    assert layer_kind("TECH-CONSTRUCCION-SE CONSTRUYE") == "wall"
    assert layer_kind("A-COTAS CONSTRUCTIVAS TECHLINE") == "dim"


def _drawn(cm: float, ratio: int, extra: float = -2.8) -> DimText:
    length = cm * 10 / (ratio * PT_MM) + extra
    return DimText(f"{cm:g}", {"cm": cm * 10, "mm": cm}, (Span((0.0, 0.0), (length, 0.0)),))


def test_the_scale_is_the_one_of_the_biggest_drawing_of_the_sheet() -> None:
    """Planta a 1:75, emplazamiento a 1:750 y los números de la grilla de la lámina."""
    plan = [_drawn(cm, 75) for cm in (100, 120, 144, 150, 249)]
    site = [_drawn(cm, 750, 0.0) for cm in (100, 120, 144, 150, 175, 249)]
    grid = [DimText(str(n), {"cm": n * 10.0}, (Span((0, 0), (140, 0)),)) for n in range(4, 16)]
    dims = of_main_drawing([*grid, *site, *plan], [75, 750])
    assert dims == plan
    scale = from_dims(dims, pdf=True, printed=[75, 750])
    assert scale is not None
    assert (round(scale.mm_per_unit / PT_MM), scale.agree, scale.total) == (75, 5, 5)


def _room(x: float, y: float, w: float, d: float, layer: str = "A-MUROS") -> list[Line]:
    """Un recinto cerrado con muros de 100 mm."""
    out = []
    for k in (0.0, 100.0):
        a, b, c, e = x + k, y + k, x + w - k, y + d - k
        corners = [(a, b), (c, b), (c, e), (a, e), (a, b)]
        out += [Line(p, q, layer) for p, q in zip(corners, corners[1:], strict=False)]
    return out


def _read(lines: list[Line]) -> dict[str, Any]:
    out: dict[str, Any] = {"kind": "dxf", "notes": [], "ops": [], "pieces": []}
    drawing = Drawing(width=60_000.0, height=60_000.0, lines=lines, unit_mm=1.0)
    _recognise(drawing, Scale(1.0, "units", "mm"), out)
    return out


def test_rooms_across_a_corridor_are_the_same_plan() -> None:
    wings = [*_room(0, 0, 9000, 5000), *_room(0, 7000, 9000, 4000), *_room(11_000, 0, 4000, 11_000)]
    out = _read(wings)
    assert sum(op["op"] == "wall.add" for op in out["ops"]) == 12
    assert out["notes"] == []


def test_a_drawing_far_away_is_another_one() -> None:
    out = _read([*_room(0, 0, 9000, 5000), *_room(20_000, 0, 4000, 3000)])
    assert sum(op["op"] == "wall.add" for op in out["ops"]) == 4
    assert "más de un dibujo" in out["notes"][0]


def test_pillars_on_the_layer_of_the_walls() -> None:
    square = [(4000, 2000), (4300, 2000), (4300, 2300), (4000, 2300), (4000, 2000)]
    sides = [Line(p, q, "EXIST-MUROS") for p, q in zip(square, square[1:], strict=False)]
    out = _read([*_room(0, 0, 9000, 5000), *sides])
    [pillar] = [op for op in out["ops"] if op["op"] == "element.add"]
    assert pillar["type"] == "column"
    assert pillar["path"] == [{"x": 4150.0, "y": 2150.0}]


def test_a_wall_drawn_in_long_pieces_is_not_a_dashed_line() -> None:
    pieces = [(k * 1700.0, k * 1700.0 + 1670.0) for k in range(8)]
    faces = [Line((lo, y), (hi, y)) for lo, hi in pieces for y in (0.0, 250.0)]
    [wall] = find_walls(faces, [], 4.0)
    assert round(wall.length) == 13_570


def _swing(radius: float, *, layer: str) -> list[Line]:
    """Un cuarto de vuelta en rayas de 3 grados, cada 5, con centro en el origen."""

    def at(deg: float) -> tuple[float, float]:
        return radius * math.cos(math.radians(deg)), radius * math.sin(math.radians(deg))

    return [Line(at(d), at(d + 3), layer) for d in range(0, 90, 5)]


def test_a_dashed_swing_is_a_door_again() -> None:
    drawing = Drawing(width=2000.0, height=2000.0, lines=_swing(900.0, layer="A-PUERTAS"))
    [arc] = _whole_leaves(drawing).arcs
    assert round(arc.radius) == 900
    assert arc.sweep_deg > 80
    other = Drawing(width=2000.0, height=2000.0, lines=_swing(900.0, layer="A-MUEBLES"))
    assert _whole_leaves(other).arcs == []


def _doors(walls: list[Wall]) -> int:
    return sum(o.kind == "door" for w in walls for o in w.openings)


def test_an_open_leaf_does_not_stretch_the_wall_beside_it() -> None:
    """La hoja abierta queda en línea con el muro que llega a la bisagra."""
    faces = [Line((x0, y), (x1, y)) for x0, x1 in ((0, 3000), (3900, 7000)) for y in (0, 100)]
    faces += [Line((x, -3000), (x, 0)) for x in (2900, 3000)]
    c, r = (3000.0, 100.0), 900.0
    half = r * math.sqrt(0.5)
    swing = Arc(c, r, (c[0] + r, c[1]), (c[0] + half, c[1] + half), (c[0], c[1] + r))
    walls = find_walls(faces, [swing], 4.0)
    assert _doors(walls) == 1
    assert max(p[1] for w in walls for p in (w.a, w.b)) <= 100
