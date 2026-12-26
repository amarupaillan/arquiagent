"""Lo que enseñaron dos planos de verdad (S7).

Los planos son de clientes y no están aquí: cada falla se repite con un dibujo mínimo inventado."""

from __future__ import annotations

import itertools
import math
from collections import Counter
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from cad_worker.plan_import.codes import find_codes, split_codes
from cad_worker.plan_import.doors import add_doors, add_passes, mark_sliding, opened
from cad_worker.plan_import.glass import add_glass
from cad_worker.plan_import.model import Arc, Circle, Drawing, Label, Line, Shape
from cad_worker.plan_import.names import layer_kind
from cad_worker.plan_import.pdf_source import _spaced, read_pdf
from cad_worker.plan_import.pieces import _Guides
from cad_worker.plan_import.read import (
    _Progress,
    _recognise,
    _whole_leaves,
    _whole_squares,
    _write_walls,
    answer,
)
from cad_worker.plan_import.scale import (
    PT_MM,
    DimText,
    Scale,
    Span,
    from_dims,
    of_main_drawing,
    parse_dim,
    without_codes,
)
from cad_worker.plan_import.walls import SOLID_MM, Opening, Wall, find_walls
from ezdxf.enums import TextEntityAlignment
from ezdxf.filemanagement import new
from shapely.geometry import box

from tests.pdf_fixtures import write_content_pdf


def test_the_name_of_a_referenced_file_does_not_change_the_kind_of_a_layer() -> None:
    assert layer_kind("XREF_BASE|A-WALL") == layer_kind("A-WALL") == "wall"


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


# ---------- Hojas completas: Plano A y Plano B ----------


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
    _recognise(drawing, Scale(1.0, "units", "mm"), out, _Progress(None))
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


# ---------- Códigos de equipo, muros diagonales y riel de bandejas ----------

EQ = "A-EQUIPOS"
MIDDLE = TextEntityAlignment.MIDDLE_CENTER


def _box(x: float, y: float, w: float, d: float, layer: str = EQ) -> list[Line]:
    corners = [(x, y), (x + w, y), (x + w, y + d), (x, y + d), (x, y)]
    return [Line(a, b, layer) for a, b in itertools.pairwise(corners)]


def _bin(x: float, y: float) -> list[Line]:
    """Un basurero: ocho lados, no es un rectángulo."""
    points = [(150, 0), (350, 0), (500, 90), (500, 210), (350, 300), (150, 300), (0, 210), (0, 90)]
    ring = [(x + p, y + q) for p, q in (*points, points[0])]
    return [Line(a, b, EQ) for a, b in itertools.pairwise(ring)]


def _coded(labels: list[tuple[str, float, float]], lines: list[Line]) -> dict[str, Any]:
    texts = [Label(t, (x, y), 98.0, width=60.0 * len(t)) for t, x, y in labels]
    drawing = Drawing(
        width=20000.0,
        height=20000.0,
        lines=[*_room(0, 0, 9000, 6000), *lines],
        labels=texts,
        unit_mm=1.0,
    )
    out: dict[str, Any] = {"kind": "dxf", "ops": [], "pieces": [], "notes": []}
    _recognise(drawing, Scale(1.0, "ratio"), out, _Progress(None))
    return out


def _equipment(out: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {p["name"]: p for p in out["pieces"] if p["kind"] == "equipment"}


ZONE = ("K.- COCINA CALIENTE", 4500.0, 5000.0)


def test_a_code_names_its_piece_and_the_type_is_asked() -> None:
    out = _coded([ZONE, ("K23", 1500, 1300)], _box(1000, 1000, 1400, 700))
    piece = _equipment(out)["Equipo K23"]
    assert (piece["sure"], piece["clues"][0]) == ("assumed", "K23")
    assert "¿Qué es?" in piece["why"]
    assert [p["name"] for p in out["pieces"] if p["kind"] == "room"] == ["K.- cocina caliente"]
    assert out["questions"] == []


def test_a_small_piece_that_is_not_a_rectangle_appears_with_its_code() -> None:
    out = _coded([ZONE, ("K0", 1650, 1150)], _bin(1000, 1000))
    assert "Equipo K0" in _equipment(out)
    [op] = [o for o in out["ops"] if o["op"] == "equipment.place"]
    assert op["position"] == {"x": 1250.0, "y": 1150.0}
    assert "Equipo K0" not in _equipment(_coded([ZONE], _bin(1000, 1000)))


def test_two_codes_in_one_text_are_two_pieces() -> None:
    text = Label("K0 K10", (2000.0, 1500.0), 98.0, width=1200.0)
    left, right = split_codes([text])
    assert [(t.text, t.at[0]) for t in (left, right)] == [("K0", 1700.0), ("K10", 2300.0)]
    assert split_codes([replace(text, text="K0 LAVAMANOS")])[0].text == "K0 LAVAMANOS"


def test_a_letter_without_a_zone_is_an_axis() -> None:
    out = _coded([ZONE, ("B4", 1500, 1300)], _box(1000, 1000, 1400, 700))
    assert list(_equipment(out)) == ["Equipo"]


def test_what_cannot_be_joined_is_asked_and_not_lost() -> None:
    labels = [ZONE, ("K200", 7000, 2000), ("SUBE", 7000, 4000), ("SUBE", 3000, 4000)]
    out = _coded([*labels, ("+0.19", 2000, 4000)], [])
    asked = {q["text"]: len(q["at"]) for q in out["questions"]}
    assert asked == {
        "No encontré la pieza del código K200. ¿Cuál es?": 1,
        "¿A qué se refiere “SUBE”?": 2,
    }
    assert {(q["kind"], q["subject"]) for q in out["questions"]} == {
        ("code", "K200"),
        ("text", "SUBE"),
    }


def test_the_list_of_the_sheet_gives_the_name() -> None:
    rows = [("K23", "MESON REFRIGERADO"), ("K24", "HORNO COMBI"), ("K25", "FREIDORA")]
    table = [
        (text, x, 1000.0 + 300 * i)
        for i, row in enumerate(rows)
        for text, x in zip(row, (12000.0, 13000.0), strict=True)
    ]
    out = _coded([ZONE, ("K23", 1500, 1300), *table], _box(1000, 1000, 1400, 700))
    assert _equipment(out)["Meson refrigerado"]["sure"] == "read"


def _slanted(x: float, y: float, length: float) -> list[Line]:
    """Las dos caras de un muro de 100 mm a 45 grados."""
    k, n = length * math.sqrt(0.5), 100 * math.sqrt(0.5)
    return [Line((x, y), (x + k, y + k)), Line((x - n, y + n), (x + k - n, y + k + n))]


def test_short_slanted_walls_far_apart_are_not_a_hatch() -> None:
    spread = [ln for i in range(8) for ln in _slanted(4000.0 * i, 0.0, 850.0)]
    assert len(find_walls(spread, [], 4.0)) == 8
    hatch = [Line((60.0 * i, 0.0), (60.0 * i + 600, 600.0)) for i in range(30)]
    assert find_walls(hatch, [], 4.0) == []


def test_a_tray_rail_is_not_two_thin_walls() -> None:
    rail = [Line((0.0, 95.0 * i), (3000.0, 95.0 * i)) for i in range(4)]
    assert find_walls(rail, [], 4.0) == []
    assert len(find_walls(rail[:2], [], 4.0)) == 1


# ---------- Fachadas de vidrio, y puertas y pasos sin un corte claro en el muro ----------


def _leaf(hinge: tuple[float, float], shut: tuple[float, float], tip: tuple[float, float]) -> Arc:
    r = math.dist(hinge, shut)
    mid = (shut[0] + tip[0] - 2 * hinge[0], shut[1] + tip[1] - 2 * hinge[1])
    k = r / math.hypot(*mid)
    return Arc(hinge, r, shut, (hinge[0] + mid[0] * k, hinge[1] + mid[1] * k), tip)


def _wall(x0: float, x1: float, y: float = 0.0, thickness: float = 100.0) -> Wall:
    return Wall((1.0, 0.0), y, thickness, x0, x1)


def _strip(x0: float, x1: float, y0: float, y1: float) -> list[Line]:
    return [Line((x0, y0), (x1, y0)), Line((x0, y1), (x1, y1))]


def test_a_glass_front_is_a_wall_with_windows() -> None:
    pane = [*_strip(0, 8000, 0, 60), Line((0, 30), (8000, 30))]
    [front] = add_glass([], pane)
    assert (front.length, [o.kind for o in front.openings]) == (8000.0, ["window", "window"])
    # La ventana que ya estaba en un muro no se repite, y la que sigue su línea lo alarga.
    assert len(add_glass([_wall(-100, 8100, 30)], pane)) == 1
    [longer] = add_glass([_wall(-3000, 0, 30)], pane)
    assert (longer.lo, longer.hi, len(longer.openings)) == (-3000.0, 8000.0, 2)


def test_glass_joins_two_walls_only_when_they_are_the_same_one() -> None:
    pane = _strip(0, 2000, 0, 60)
    same = add_glass([_wall(-3000, 0, 30), _wall(2000, 5000, 30)], pane)
    assert [(w.lo, w.hi) for w in same] == [(-3000.0, 5000.0)]
    other = add_glass([_wall(-3000, 0, 30), _wall(2000, 5000, 130, 400)], pane)
    assert sorted(round(w.thickness) for w in other) == [100, 400]


def test_two_panes_with_a_wall_between_are_two_windows() -> None:
    lines = [*_strip(0, 2000, 0, 100), *_strip(5000, 7000, 0, 100)]
    panes = [Line((2000.0, 50.0), (3400.0, 50.0)), Line((3600.0, 50.0), (5000.0, 50.0))]
    [wall] = find_walls(lines, [], 4.0, panes, panes=panes)
    assert sorted((o.kind, o.lo) for o in wall.openings) == [("window", 2000), ("window", 3600)]


def test_an_open_leaf_in_line_with_a_wall_is_not_its_door() -> None:
    """Un ropero: los tabiques llegan hasta la puerta y las hojas abiertas los siguen."""
    arcs = [_leaf((0, 0), (0, 600), (600, 0)), _leaf((0, 1200), (0, 600), (600, 1200))]
    leaves = [Line((0.0, 0.0), (600.0, 0.0)), Line((0.0, 1200.0), (600.0, 1200.0))]
    walls = [_wall(-1000, 0, -50), _wall(-1000, 0, 1250)]
    swings = opened(arcs, leaves)
    assert [a.opened for a in swings] == ["end", "end"]
    *_, front = add_doors(walls, swings)
    assert [(o.kind, o.swing) for o in front.openings] == [("door", "double")]
    assert abs(front.u[1]) == 1.0
    assert not walls[0].openings
    assert not walls[1].openings
    assert [sure for sure, _ in _said([front])] == ["assumed"]


def test_a_door_takes_the_place_of_the_pass() -> None:
    wall = _wall(0, 5000)
    wall.openings.append(Opening(2000, 3000, "pass", sure=False, why="?"))
    swings = opened([_leaf((2000, 50), (3000, 50), (2000, 1050))], [Line((2000, 50), (2000, 1050))])
    [same] = add_doors([wall], swings)
    assert [(o.kind, o.lo, o.hi, o.sure) for o in same.openings] == [("door", 2000, 3000, True)]


def test_an_air_curtain_shows_a_pass() -> None:
    curtain = _strip(1000, 2200, 60, 210)
    [wall] = add_passes([_wall(-2000, 1000), _wall(2200, 5000)], curtain)
    assert [(o.kind, o.lo, o.hi, o.sure) for o in wall.openings] == [("pass", 1000, 2200, False)]
    assert not add_passes([_wall(-2000, 5000)], curtain)[0].openings


def test_a_panel_beside_the_gap_is_a_sliding_door() -> None:
    def cut() -> Wall:
        wall = _wall(0, 5000)
        wall.openings.append(Opening(2000, 3000, "pass"))
        return wall

    panel = _strip(950, 1980, 70, 120)
    slid = cut()
    mark_sliding([slid], panel, [])
    assert (slid.openings[0].kind, slid.openings[0].leaf) == ("door", "sliding")
    swinging = cut()  # la hoja abierta de otra puerta
    mark_sliding([swinging], panel, opened([_leaf((950, 100), (950, 1130), (1980, 100))], panel))
    assert swinging.openings[0].kind == "pass"


def test_a_wall_and_its_lining_share_a_face() -> None:
    faces = [Line((0.0, y), (6000.0, y)) for y in (0.0, 150.0, 250.0)]
    found = find_walls(faces, [], 4.0, lined=True)
    assert sorted(round(w.thickness) for w in found) == [100, 150]


def test_a_stair_is_not_equipment() -> None:
    treads = [ln for i in range(4) for ln in _box(1000 + 300 * i, 1000, 280, 1200, "A-ESCALERA")]
    assert _equipment(_coded([ZONE], treads)) == {}


def _said(walls: list[Wall]) -> list[tuple[str, str]]:
    out: dict[str, Any] = {"ops": [], "pieces": [], "notes": []}
    _write_walls(walls, out)
    return [(p["sure"], p["why"]) for p in out["pieces"] if p["kind"] == "wall"]


def test_a_wall_guessed_from_window_lines_is_to_be_reviewed() -> None:
    panes = [Line((0, y), (3000, y), "VENTANA") for y in (0.0, 60.0)]
    [(sure, why)] = _said(add_glass([], panes))
    assert sure == "assumed"
    assert "vidrio" in why


def test_drawn_wall_is_read_until_a_guess_makes_it_longer() -> None:
    def drawn() -> Wall:
        return Wall((1.0, 0.0), 30.0, 60.0, -2000.0, 0.0, joined=[True, True])

    assert _said([drawn()]) == [("read", "")]
    panes = [Line((0, y), (3000, y), "VENTANA") for y in (0.0, 60.0)]
    walls = add_glass([drawn()], panes)
    assert len(walls) == 1
    assert _said(walls)[0][0] == "assumed"


def test_codes_in_small_print_count_and_axis_bubbles_do_not() -> None:
    labels = [Label("L.- LAVADO", (500, 500), 100)]
    labels += [Label(t, (x, 100), size) for t, x, size in [("L1", 100, 100), ("L2", 300, 100)]]
    labels += [Label("L11", (500, 100), 75), Label("L9", (700, 100), 180)]
    assert [c.text for c in find_codes(labels, box(0, 0, 1000, 1000))] == ["L1", "L2", "L11"]


# ---------- La ficha en la misma hoja ----------


def _sheet(rows: list[list[str]], x: float = 12000.0, y: float = 1000.0) -> list[Any]:
    columns = (0.0, 1200.0, 5000.0, 7000.0, 9000.0)
    return [
        (text, x + 30.0 * len(text) + columns[j], y + 300 * i)
        for i, row in enumerate(rows)
        for j, text in enumerate(row)
        if text
    ]


HEAD = ["ITEM", "EQUIPO", "MARCA", "MODELO", "CANT."]


def test_the_sheet_beside_the_plan_is_read_whole() -> None:
    rows = [
        HEAD,
        ["K23", "MESON REFRIGERADO", "MARCA A", "XR-10", "2"],
        ["K24", "HORNO COMBI", "MARCA B", "HC 7", "1"],
        ["K25", "FREIDORA", "", "", "3"],
    ]
    noise = [("ESCALA 1:50", 13000.0, 9000.0), ("7", 13000.0, 9400.0)]
    out = _coded([ZONE, ("K23", 1500, 1300), *_sheet(rows), *noise], _box(1000, 1000, 1400, 700))
    assert [i["code"] for i in out["sheet"]["items"]] == ["K23", "K24", "K25"]
    said = {d["code"]: (d["brand"], d["model"], d["quantity"]) for d in out["sheet"]["details"]}
    assert said == {
        "K23": ("MARCA A", "XR-10", 2),
        "K24": ("MARCA B", "HC 7", 1),
        "K25": (None, None, 3),
    }


def test_a_sheet_of_bare_numbers_is_read_too() -> None:
    rows = [HEAD, ["1", "HORNO COMBI", "MARCA A", "XR-10", "2"], ["2", "FREIDORA", "", "", "10"]]
    rows += [["3", "CAMPANA", "", "", "1"]]
    out = _coded(_sheet(rows), _box(1000, 1000, 1400, 700))
    names = {i["code"]: i["name"] for i in out["sheet"]["items"]}
    assert names == {"1": "Horno combi", "2": "Freidora", "3": "Campana"}
    assert {d["code"]: d["quantity"] for d in out["sheet"]["details"]} == {"1": 2, "2": 10, "3": 1}


def test_axes_and_notes_beside_the_plan_are_not_a_sheet() -> None:
    axes = [(str(i + 1), 12000.0, 1000.0 + 1500 * i) for i in range(4)]
    assert "sheet" not in _coded(axes, _box(1000, 1000, 1400, 700))


# ---------- Códigos que son solo un número ----------


def _asked(out: dict[str, Any]) -> list[tuple[str, int]]:
    return [(q["subject"], len(q["at"])) for q in out["questions"]]


def _codes(out: dict[str, Any]) -> list[str]:
    return sorted(p["name"] for p in out["pieces"] if p["kind"] == "equipment")


def _rows(count: int, w: float, d: float) -> list[tuple[float, float]]:
    return [(800 + 1500 * (i % 5), 800 + 1300 * (i // 5)) for i in range(count)]


def test_a_number_inside_each_box_is_its_code() -> None:
    at = _rows(12, 900, 700)
    lines = [ln for i, (x, y) in enumerate(at) for ln in _box(x, y, 900 + 40 * (i % 4), 700)]
    labels = [("10" if i % 3 else "7", x + 450, y + 350) for i, (x, y) in enumerate(at)]
    out = _coded(labels, lines)
    assert _codes(out) == ["Equipo 10"] * 8 + ["Equipo 7"] * 4
    assert {p["clues"][0] for p in out["pieces"] if p["kind"] == "equipment"} == {"10", "7"}
    assert _asked(out) == []


def test_the_size_written_in_a_box_is_not_a_code() -> None:
    labels = [("90", 1450.0, 950.0), ("70", 1100.0, 1150.0), ("700", 1500.0, 1350.0)]
    assert _codes(_coded(labels, _box(1000, 1000, 900, 700))) == ["Equipo"]


def test_a_number_loose_in_the_plan_is_ignored() -> None:
    out = _coded([("12", 6000, 3000)], _box(1000, 1000, 900, 700))
    assert (_codes(out), _asked(out)) == (["Equipo"], [])


def test_the_tag_beside_its_box_or_with_a_leader_is_not_another_piece() -> None:
    tags = [("10", 2300, 1300), ("11", 5000, 3000), ("12", 7500, 2000), ("10", 7500, 4500)]
    lines = [*_box(1000, 1000, 1000, 700), *_box(3000, 1000, 1000, 700)]
    lines += [ln for _, x, y in tags for ln in _box(x - 150, y - 150, 300, 300)]
    lines.append(Line((4850, 2850), (3600, 1500), EQ))
    out = _coded([(t, x, y) for t, x, y in tags], lines)
    assert _codes(out) == ["Equipo 10", "Equipo 11"]
    assert sorted(_asked(out)) == [("10", 1), ("12", 1)]


def test_a_number_in_a_circle_is_a_tag_and_is_asked_once() -> None:
    labels = [("8", 3000.0, 3000.0), ("8", 6000.0, 3000.0)]
    drawing = Drawing(
        width=20000.0,
        height=20000.0,
        lines=_room(0, 0, 9000, 6000),
        circles=[Circle((x, y), 210.0, EQ) for _, x, y in labels],
        labels=[Label(t, (x, y), 125.0, width=90.0) for t, x, y in labels],
        unit_mm=1.0,
    )
    out: dict[str, Any] = {"kind": "dxf", "ops": [], "pieces": [], "notes": []}
    _recognise(drawing, Scale(1.0, "ratio"), out, _Progress(None))
    assert (_codes(out), _asked(out)) == ([], [("8", 2)])


def test_with_letter_codes_a_number_alone_is_not_one() -> None:
    boxes = [*_box(1000, 1000, 1400, 700), *_box(4000, 1000, 1400, 700)]
    out = _coded([ZONE, ("K23", 1500, 1300), ("4", 4500, 1300)], boxes)
    assert _codes(out) == ["Equipo", "Equipo K23"]


def test_a_number_that_the_sheet_does_not_list_is_still_asked() -> None:
    rows = [("1", "MESON REFRIGERADO"), ("2", "HORNO COMBI"), ("3", "FREIDORA")]
    table = [
        (text, x, 1000.0 + 300 * i)
        for i, row in enumerate(rows)
        for text, x in zip(row, (12000.0, 13000.0), strict=True)
    ]
    boxes = [*_box(1000, 1000, 1400, 700), *_box(4000, 1000, 1400, 700)]
    out = _coded([("1", 1700, 1300), ("9", 4700, 1300), *table], boxes)
    assert _codes(out) == ["Equipo 9", "Meson refrigerado"]


def test_a_dwg_that_numbers_its_equipment_asks_once_per_number(tmp_path: Path) -> None:
    """Etiquetas como bloque con atributo y cajas con el número adentro: 40 equipos, tres dudas."""
    doc = new(units=4)
    space = doc.modelspace()
    for a, b in itertools.pairwise([(0, 0), (20000, 0), (20000, 12000), (0, 12000), (0, 0)]):
        space.add_line(a, b, {"layer": "MUROS"})
    inner = [(150, 150), (19850, 150), (19850, 11850), (150, 11850), (150, 150)]
    for a, b in itertools.pairwise(inner):
        space.add_line(a, b, {"layer": "MUROS"})
    tag = doc.blocks.new("TAG")
    tag.add_lwpolyline([(-150, -150), (150, -150), (150, 150), (-150, 150)], close=True)
    tag.add_attdef("N", (0, 0), "", height=120)
    for i in range(40):
        x, y = 1000 + 2200 * (i % 8), 1000 + 2100 * (i // 8)
        space.add_lwpolyline(
            [(x, y), (x + 1300, y), (x + 1300, y + 700), (x, y + 700)],
            close=True,
            dxfattribs={"layer": EQ},
        )
        number = "10" if i < 37 else "7" if i < 39 else "12"
        if i % 2:
            at = (x + 650, y + 350)
            space.add_text(number, height=120).set_placement(at, align=MIDDLE)
        else:
            ref = space.add_blockref("TAG", (x + 650, y - 200))
            ref.add_attrib("N", number, (x + 650, y - 200), {"height": 120}).set_placement(
                (x + 650, y - 200), align=MIDDLE
            )
    doc.saveas(tmp_path / "x.dxf")
    out = answer({"path": str(tmp_path / "x.dxf"), "kind": "dxf"})
    assert out["scale"]["mm_per_unit"] == 1
    assert Counter(_codes(out)) == {"Equipo 10": 37, "Equipo 7": 2, "Equipo 12": 1}
    assert out["questions"] == []


def test_codes_that_look_like_dimensions_do_not_spoil_the_scale() -> None:
    def dim(value: int, size: float, right: bool = True) -> DimText:
        length = value * 10 / (75 * PT_MM) * (1 if right else 1.37 + value % 7 / 10)
        spans = (Span((0.0, 0.0), (length, 0.0)),)
        return DimText(str(value), parse_dim(str(value)), spans, style=("", size))

    codes = [dim(n % 60 + 5, 2.0, right=False) for n in range(60)]
    real = [dim(n, 3.0) for n in (320, 150, 240, 480, 90)]
    assert from_dims([*codes, *real], pdf=True) != from_dims(real, pdf=True)
    assert real in without_codes([*codes, *real])
    assert without_codes(real) == []


REVISIONS = [
    ["REV", "DESCRIPCION", "FECHA"],
    ["1", "EMITIDO PARA REVISION", "01-02"],
    ["2", "SEGUN COMENTARIOS", "03-02"],
    ["3", "SE AGREGA HORNO Y CAMPANA", "05-02"],
    ["4", "CAMBIO DE MESON", "08-02"],
]
DOORS = [["ITEM", "DESCRIPCION", "ANCHO"]] + [
    [str(i + 1), f"PUERTA VAIVEN TIPO {i}", "900"] for i in range(5)
]
SHEETS = [["LAMINA", "CONTENIDO"]] + [
    [str(i + 1), t] for i, t in enumerate(["PLANTA COCINA", "CORTES", "DETALLE MESON", "ELEVACION"])
]
POINTS = [["ITEM", "DESCRIPCION"]] + [
    [str(i + 1), f"ENCHUFE PARA {t}"] for i, t in enumerate(["HORNO", "FREIDORA", "CAMPANA"])
]
THREE = [
    HEAD,
    ["1", "HORNO COMBI", "MARCA A", "XR-10", "2"],
    ["2", "FREIDORA", "", "", "10"],
    ["3", "PROCESADOR DE ALIMENTOS", "", "", "1"],
]


@pytest.mark.parametrize("other", [REVISIONS, DOORS, SHEETS, POINTS])
@pytest.mark.parametrize("titled", [True, False])
def test_another_numbered_table_is_not_the_sheet(other: list[list[str]], titled: bool) -> None:
    rows = other if titled else other[1:]
    boxes = _box(1000, 1000, 1400, 700)
    assert "sheet" not in _coded([("1", 1700, 1300), *_sheet(rows)], boxes)


@pytest.mark.parametrize("other", [REVISIONS, DOORS, SHEETS, POINTS])
@pytest.mark.parametrize("y", [2800.0, 6000.0])
def test_a_longer_table_does_not_hide_the_sheet(other: list[list[str]], y: float) -> None:
    out = _coded([*_sheet(THREE), *_sheet(other, y=y)], _box(1000, 1000, 1400, 700))
    assert [i["name"] for i in out["sheet"]["items"]] == [
        "Horno combi",
        "Freidora",
        "Procesador de alimentos",
    ]
