"""Lo que enseñaron dos planos de verdad (S7, rama `claude/focused-gates-4lw8ev`).

Los planos son de clientes y no están aquí: cada falla se repite con un dibujo mínimo inventado."""

from __future__ import annotations

from cad_worker.plan_import.model import Drawing, Line, Shape
from cad_worker.plan_import.names import layer_kind
from cad_worker.plan_import.pdf_source import _spaced
from cad_worker.plan_import.pieces import _Guides
from cad_worker.plan_import.read import _whole_squares
from cad_worker.plan_import.scale import PT_MM, DimText, Span, from_dims, parse_dim
from cad_worker.plan_import.walls import SOLID_MM, find_walls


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
