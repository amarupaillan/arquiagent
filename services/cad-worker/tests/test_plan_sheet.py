"""Lámina del plano: DXF y PDF que entrega la app de croquis."""

from __future__ import annotations

import copy
import io
import json
import math
import random
import subprocess
import sys
from pathlib import Path
from typing import Any

import pdfplumber
import pytest
from cad_worker import plan_sheet
from cad_worker.ezdxf_api import ezdxf
from ezdxf.fonts.fonts import font_manager, make_font
from shapely import LineString, Polygon, affinity

SCALE = 50
TEXT = 175.0


def _pt(x: float, y: float) -> dict[str, float]:
    return {"x": x, "y": y}


def _wall(
    wall_id: str, a: dict[str, float], b: dict[str, float], kind: str = "existing"
) -> dict[str, Any]:
    return {"id": wall_id, "a": a, "b": b, "thickness": 150, "kind": kind}


def _rect(x0: float, y0: float, x1: float, y1: float) -> list[dict[str, float]]:
    return [_pt(x0, y0), _pt(x1, y0), _pt(x1, y1), _pt(x0, y1)]


def ell() -> dict[str, Any]:
    """Cocina en L, en coordenadas de la app (Y hacia abajo): brazo corto abajo a la izquierda.

    En una L espejada el brazo quedaría arriba, así que delata cualquier error de eje.
    """
    corners = [(0, 0), (5000, 0), (5000, 2000), (2000, 2000), (2000, 4000), (0, 4000)]
    doc: dict[str, Any] = {
        "walls": {},
        "openings": {
            "door": {
                "id": "door",
                "wall_id": "w1",
                "offset": 1000,
                "width": 900,
                "type": "door",
                "swing": "left",
            }
        },
        "soffits": {},
        "equipment": {
            "hood": {
                "id": "hood",
                "label": "Campana",
                "footprint": {"w": 1200, "d": 700},
                "position": _pt(4000, 1000),
                "rotation": 90,
                "provisional": True,
            }
        },
        "dimensions": {},
        "notes": {"n1": {"id": "n1", "text": "Cocina", "position": _pt(1000, 3000)}},
        "underlays": {},
    }
    walls = []
    for index, (x, y) in enumerate(corners):
        nx, ny = corners[(index + 1) % len(corners)]
        wall_id = f"w{index + 1}"
        doc["walls"][wall_id] = _wall(wall_id, _pt(x, y), _pt(nx, ny))
        length = math.hypot(nx - x, ny - y)
        ux, uy = (nx - x) / length, (ny - y) / length
        # Rectángulo del muro estirado medio espesor por lado: tapa las esquinas, como `joints`.
        ax, ay, bx, by = x - ux * 75, y - uy * 75, nx + ux * 75, ny + uy * 75
        walls.append(
            {
                "id": wall_id,
                "kind": "existing",
                "polygon": [
                    _pt(ax - uy * 75, ay + ux * 75),
                    _pt(bx - uy * 75, by + ux * 75),
                    _pt(bx + uy * 75, by - ux * 75),
                    _pt(ax + uy * 75, ay - ux * 75),
                ],
                "joints": [],
            }
        )
    drawing = {
        "bounds": {"min_x": -800, "min_y": -800, "max_x": 5400, "max_y": 4400},
        "text_mm": TEXT,
        "walls": walls,
        "openings": [
            {
                "id": "door",
                "type": "door",
                "gap": [_pt(1000, 75), _pt(1900, 75), _pt(1900, -75), _pt(1000, -75)],
                "lines": [
                    [_pt(1000, 75), _pt(1000, -75)],
                    [_pt(1900, 75), _pt(1900, -75)],
                    [_pt(1000, 0), _pt(1000, 900)],
                ],
                "arcs": [
                    {
                        "center": _pt(1000, 0),
                        "from": _pt(1000, 900),
                        "to": _pt(1900, 0),
                        "radius": 900,
                    }
                ],
            }
        ],
        "soffits": [],
        "equipment": [
            {
                "id": "hood",
                "polygon": _rect(3650, 400, 4350, 1600),
                "label": "Campana",
                "center": _pt(4000, 1000),
                "rotation": 90,
                "w": 1200,
                "d": 700,
                "overhead": True,
                "text": {"lines": ["Campana"], "size": 150, "angle": -90, "at": _pt(4200, 1000)},
            }
        ],
        "dims": [
            {
                "a": _pt(4925, 75),
                "b": _pt(75, 75),
                "line_a": _pt(4925, -400),
                "line_b": _pt(75, -400),
                "value": 4850,
                "text": {"at": _pt(2500, -470), "size": TEXT, "angle": 0, "moved": False},
            },
            {
                "a": _pt(75, 75),
                "b": _pt(75, 3925),
                "line_a": _pt(-400, 75),
                "line_b": _pt(-400, 3925),
                "value": 3850,
                "text": {"at": _pt(-470, 2000), "size": TEXT, "angle": -90, "moved": False},
            },
        ],
        "notes": [{"id": "n1", "at": _pt(1000, 3000), "text": "Cocina", "area_m2": 12.34}],
        "rooms": [],
    }
    sheet = {
        "paper": {"name": "A4", "width": 297, "height": 210},
        "scale": SCALE,
        "window": {"x": 10, "y": 40, "width": 277, "height": 160},
        "margin": 10,
        "title_height": 20,
        "drawing": drawing,
    }
    title = {
        "company": "Techline",
        "name": "Cocina en L",
        "version": 3,
        "date": "11-12-2026",
        "status": "Borrador",
    }
    return {"format": "dxf", "doc": doc, "sheet": sheet, "title": title}


def _dxf(payload: dict[str, Any], folder: Path) -> Any:
    path = folder / "plano.dxf"
    path.write_bytes(plan_sheet.export_sheet({**payload, "format": "dxf"}))
    return ezdxf.readfile(path)


@pytest.fixture
def dxf(tmp_path: Path) -> Any:
    return _dxf(ell(), tmp_path)


def test_the_l_shape_is_not_mirrored(dxf: Any) -> None:
    walls = plan_sheet._drawn_walls(dxf.modelspace())
    # En el DXF Y sube: el brazo corto de la L va abajo, a la izquierda.
    short_arm = Polygon([(-75, -4075), (2075, -4075), (2075, -2100), (-75, -2100)])
    mirrored = Polygon([(-75, 4075), (2075, 4075), (2075, 2100), (-75, 2100)])
    empty_corner = Polygon([(2200, -4075), (5075, -4075), (5075, -2200), (2200, -2200)])
    assert walls.intersects(short_arm)
    assert not walls.intersects(mirrored)
    assert not walls.intersects(empty_corner)


def test_the_exact_plan_travels_inside_the_dxf(dxf: Any) -> None:
    assert plan_sheet.embedded_doc(dxf) == ell()["doc"]


def test_walls_are_clean_outlines_cut_at_the_door(dxf: Any) -> None:
    msp = dxf.modelspace()
    outlines = msp.query('LWPOLYLINE[layer=="A-MURO"]')
    # La puerta abre el anillo: queda un solo contorno cerrado, sin líneas cruzadas en las esquinas.
    assert len(outlines) == 1
    assert outlines[0].is_closed
    assert len(list(outlines[0].get_points("xy"))) == 16
    door = Polygon([(1001, -74), (1899, -74), (1899, 74), (1001, 74)])
    assert plan_sheet._drawn_walls(msp).intersection(door).area < 1
    assert len(msp.query("HATCH")) == 1


def test_the_door_swings_inside_the_room(dxf: Any) -> None:
    msp = dxf.modelspace()
    (arc,) = msp.query("ARC")
    assert (arc.dxf.center.x, arc.dxf.center.y, arc.dxf.radius) == (1000, 0, 900)
    assert arc.dxf.start_angle % 360 == pytest.approx(270)
    assert arc.dxf.end_angle % 360 == pytest.approx(0)
    # Solo queda la hoja: las jambas ya son parte del contorno del muro.
    (leaf,) = msp.query('LINE[layer=="A-VANO"]')
    assert (leaf.dxf.end.x, leaf.dxf.end.y) == pytest.approx((1000, -900))


def test_dimensions_are_real_and_read_in_metres(dxf: Any) -> None:
    dims = dxf.modelspace().query("DIMENSION")
    assert sorted(round(dim.get_measurement()) for dim in dims) == [3850, 4850]
    shown = {
        entity.text if entity.dxftype() == "MTEXT" else entity.dxf.text
        for dim in dims
        for entity in dim.virtual_entities()
        if entity.dxftype() in ("TEXT", "MTEXT")
    }
    assert shown == {"3,85", "4,85"}


def test_dimension_text_is_never_upside_down(dxf: Any) -> None:
    for dim in dxf.modelspace().query("DIMENSION"):
        a, b = dim.dxf.defpoint2, dim.dxf.defpoint3
        angle = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
        assert -89.99 < angle <= 90.01


def test_equipment_is_a_named_block_with_its_label(dxf: Any) -> None:
    (insert,) = dxf.modelspace().query("INSERT")
    assert insert.dxf.name == "EQ-01-CAMPANA"
    assert (insert.dxf.insert.x, insert.dxf.insert.y) == (4000, -1000)
    box, label = None, None
    for entity in insert.virtual_entities():
        if entity.dxftype() == "LWPOLYLINE":
            box = [(round(x), round(y)) for x, y in entity.get_points("xy")]
            assert entity.dxf.linetype == plan_sheet.DASHED
        else:
            label = entity
    assert box is not None and label is not None
    assert sorted(box) == [(3650, -1600), (3650, -400), (4350, -1600), (4350, -400)]
    assert label.dxf.text == "Campana"
    assert label.dxf.rotation % 360 == pytest.approx(90)
    # El centro del texto va donde lo puso la app: 200 mm a la derecha del centro del equipo.
    at = label.dxf.align_point
    assert (at.x, at.y) == pytest.approx((4200 + 150 * 0.35, -1000))


def test_the_sheet_view_is_at_scale(dxf: Any) -> None:
    layout = dxf.layout(plan_sheet.LAYOUT)
    views = [view for view in layout.query("VIEWPORT") if view.dxf.id > 1]
    assert len(views) == 1
    assert views[0].dxf.view_height / views[0].dxf.height == SCALE


def test_the_pdf_is_one_page_at_paper_size_and_to_scale() -> None:
    data = plan_sheet.export_sheet({**ell(), "format": "pdf"})
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        (page,) = pdf.pages
        mm = 25.4 / 72
        assert page.width * mm == pytest.approx(297, abs=0.05)
        assert page.height * mm == pytest.approx(210, abs=0.05)
        # El muro más largo mide 5,15 m por fuera: 103 mm en el papel a 1:50.
        filled = [c for c in page.curves + page.rects if c.get("fill")]
        widths = [(c["x1"] - c["x0"]) * mm for c in filled]
        assert any(width == pytest.approx(103, abs=0.1) for width in widths)


def test_a_mirrored_drawing_is_never_delivered() -> None:
    payload = ell()
    for wall in payload["sheet"]["drawing"]["walls"]:
        for point in wall["polygon"]:
            point["y"] = -point["y"]
    with pytest.raises(plan_sheet.SheetError, match="muros"):
        plan_sheet.export_sheet(payload)


def test_a_drawing_that_lost_something_is_never_delivered() -> None:
    no_wall, no_equipment = ell(), ell()
    no_wall["sheet"]["drawing"]["walls"].pop()
    no_equipment["sheet"]["drawing"]["equipment"].clear()
    with pytest.raises(plan_sheet.SheetError, match="faltan muros"):
        plan_sheet.export_sheet(no_wall)
    with pytest.raises(plan_sheet.SheetError, match="equipos"):
        plan_sheet.export_sheet(no_equipment)


def test_new_and_demolished_walls_look_different(tmp_path: Path) -> None:
    payload = ell()
    for index, kind in ((1, "new"), (4, "demolish")):
        payload["sheet"]["drawing"]["walls"][index]["kind"] = kind
        payload["doc"]["walls"][f"w{index + 1}"]["kind"] = kind
    dxf = _dxf(payload, tmp_path)
    msp = dxf.modelspace()
    (new,) = msp.query('HATCH[layer=="A-MURO-NUEVO"]')
    assert not new.has_solid_fill
    assert len(msp.query('HATCH[layer=="A-MURO-DEMOLER"]')) == 0
    assert len(msp.query('LWPOLYLINE[layer=="A-MURO-DEMOLER"]')) == 1
    assert dxf.layers.get("A-MURO-DEMOLER").dxf.linetype == plan_sheet.DASHED
    names = {text.dxf.text for text in dxf.layout(plan_sheet.LAYOUT).query("TEXT")}
    assert {"Muro existente", "Muro nuevo", "Muro por demoler"} <= names


def test_text_cannot_carry_dxf_structure(tmp_path: Path) -> None:
    payload = copy.deepcopy(ell())
    evil = "Cocina\n  0\nLINE\n  8\nA-MURO %%u ^J"
    payload["title"]["name"] = evil
    payload["sheet"]["drawing"]["notes"][0]["text"] = evil
    dxf = _dxf(payload, tmp_path)
    assert len(dxf.modelspace().query("LINE")) == 1
    assert dxf.audit().has_errors is False


def test_the_command_reads_stdin_and_writes_the_file() -> None:
    command = [sys.executable, "-I", "-m", "cad_worker.plan_sheet"]
    request = json.dumps(ell()).encode()
    good = subprocess.run(command, input=request, capture_output=True, check=True)
    assert good.stdout.startswith(b"  0\nSECTION") or good.stdout.startswith(b"  0\r\nSECTION")
    bad = subprocess.run(command, input=b'{"format": "exe"}', capture_output=True, check=False)
    assert bad.returncode == 1
    assert bad.stdout == b""


@pytest.mark.parametrize(("mm", "shown"), [(5200, "5,20"), (5205, "5,205"), (60, "0,06")])
def test_metres_reads_like_a_sketch(mm: float, shown: str) -> None:
    assert plan_sheet.metres(mm) == shown


def _room(corners: list[tuple[float, float]]) -> dict[str, Any]:
    """Pieza cerrada de muros de 150 con esas esquinas, sin puertas ni equipos."""
    payload = ell()
    doc, drawing = payload["doc"], payload["sheet"]["drawing"]
    doc["walls"], doc["openings"], doc["equipment"] = {}, {}, {}
    drawing["walls"], drawing["openings"], drawing["equipment"] = [], [], []
    for index, (x, y) in enumerate(corners):
        nx, ny = corners[(index + 1) % len(corners)]
        wall_id = f"w{index + 1}"
        doc["walls"][wall_id] = _wall(wall_id, _pt(x, y), _pt(nx, ny))
        length = math.hypot(nx - x, ny - y)
        ux, uy = (nx - x) / length * 75, (ny - y) / length * 75
        drawing["walls"].append(
            {
                "id": wall_id,
                "kind": "existing",
                "polygon": [
                    _pt(x - ux - uy, y - uy + ux),
                    _pt(nx + ux - uy, ny + uy + ux),
                    _pt(nx + ux + uy, ny + uy - ux),
                    _pt(x - ux + uy, y - uy - ux),
                ],
                "joints": [],
            }
        )
    return payload


def _crooked(seed: int) -> list[tuple[float, float]]:
    """Un local de 9 x 6 m sin ninguna escuadra perfecta, como los edificios viejos."""
    shift = random.Random(seed)
    return [
        (x + shift.uniform(-250, 250), y + shift.uniform(-250, 250))
        for x, y in [(0, 0), (9000, 0), (9000, 6000), (0, 6000)]
    ]


def test_crooked_buildings_can_be_exported() -> None:
    # El redondeo a centésimas en muros largos e inclinados se tomaba por un plano mal dibujado.
    for seed in range(40):
        plan_sheet.export_sheet(_room(_crooked(seed)))


def test_a_wall_moved_one_millimetre_is_still_caught(tmp_path: Path) -> None:
    corners = _crooked(1)
    payload = _room(corners)
    drawn = _dxf(payload, tmp_path)
    moved = copy.deepcopy(payload["doc"])
    for end in ("a", "b"):
        moved["walls"]["w1"][end]["y"] += 1
    errors = plan_sheet.sheet_errors(drawn, moved)
    assert "faltan muros en el DXF" in errors


# ---------- Textos que no se enciman ----------


def _crowded(name: str = "crowded_kitchen") -> dict[str, Any]:
    """Mesón con lavaplatos, cocina bajo campana y otro mesón: la lámina la armó `plan-core`."""
    path = Path(__file__).parent / "contract" / f"{name}.sheet.json"
    return {**ell(), **json.loads(path.read_text(encoding="utf-8"))}


def _model_entities(dxf: Any) -> list[Any]:
    """Todo lo que se ve en el modelo, con los bloques y las cotas desarmados."""
    found: list[Any] = []
    for entity in dxf.modelspace():
        if entity.dxftype() in ("INSERT", "DIMENSION"):
            found.extend(entity.virtual_entities())
        else:
            found.append(entity)
    return found


def _texts(dxf: Any) -> list[tuple[str, float, Polygon]]:
    """Cada texto con su mayúscula y su rectángulo, medido con la letra real del PDF."""
    font_manager.scan_folder(plan_sheet.FONTS)
    boxes = []
    for entity in _model_entities(dxf):
        kind = entity.dxftype()
        if kind == "TEXT":
            shown, height = entity.dxf.text, entity.dxf.height
            at, turn = entity.dxf.align_point, entity.dxf.rotation
            low, high = 0.0, height
        elif kind == "MTEXT":
            shown, height = entity.text, entity.dxf.char_height
            at, turn = entity.dxf.insert, entity.get_rotation()
            low, high = -height / 2, height / 2
        else:
            continue
        name = plan_sheet.PDF_FONTS[plan_sheet.TEXT_STYLE]
        half = make_font(name, height).text_width(shown) / 2
        box = Polygon([(-half, low), (half, low), (half, high), (-half, high)])
        turned = affinity.rotate(box, turn, origin=(0, 0))
        boxes.append((shown, height, affinity.translate(turned, at.x, at.y)))
    return boxes


def test_no_text_touches_another_text_or_a_line(tmp_path: Path) -> None:
    dxf = _dxf(_crowded(), tmp_path)
    texts = _texts(dxf)
    assert {"mesón", "lavaplatos", "campana", "COCINA", "5,00"} <= {name for name, _, _ in texts}
    for index, (name, _, box) in enumerate(texts):
        for other, _, other_box in texts[index + 1 :]:
            assert not box.intersects(other_box), f"{name} pisa {other}"
    lines: list[Any] = []
    for entity in _model_entities(dxf):
        if entity.dxftype() == "LWPOLYLINE":
            points = [(x, y) for x, y in entity.get_points("xy")]
            lines.append(LineString([*points, points[0]]))
        elif entity.dxftype() == "LINE":
            lines.append(LineString([entity.dxf.start.vec2, entity.dxf.end.vec2]))
        elif entity.dxftype() == "ARC":
            lines.append(LineString([point.vec2 for point in entity.flattening(5)]))
    for name, _, box in texts:
        assert not any(box.intersects(line) for line in lines), f"{name} queda sobre una línea"


def test_every_text_on_the_plan_is_legible_on_paper(tmp_path: Path) -> None:
    payload = _crowded()
    scale = payload["sheet"]["scale"]
    for name, height, _ in _texts(_dxf(payload, tmp_path)):
        assert height / scale >= 2.0 - 1e-6, name


def test_the_crowded_kitchen_passes_the_audit_and_prints(tmp_path: Path) -> None:
    dxf = _dxf(_crowded(), tmp_path)
    auditor = dxf.audit()
    assert (auditor.errors, auditor.fixes) == ([], [])
    assert plan_sheet.export_sheet({**_crowded(), "format": "pdf"}).startswith(b"%PDF")


def test_a_label_outside_its_equipment_has_a_leader_in_the_same_block(tmp_path: Path) -> None:
    payload = ell()
    text = payload["sheet"]["drawing"]["equipment"][0]["text"]
    text.update(at=_pt(3000, 1200), angle=0, leader=[_pt(3700, 1200), _pt(3300, 1200)])
    (insert,) = _dxf(payload, tmp_path).modelspace().query("INSERT")
    parts = {entity.dxftype(): entity for entity in insert.virtual_entities()}
    line = parts["LINE"]
    assert line.dxf.layer == "A-TEXTO"
    assert (line.dxf.start.x, line.dxf.start.y) == pytest.approx((3700, -1200))
    assert (line.dxf.end.x, line.dxf.end.y) == pytest.approx((3300, -1200))
    assert parts["TEXT"].dxf.rotation % 360 == pytest.approx(0)


def test_a_moved_dimension_text_goes_where_the_app_put_it(tmp_path: Path) -> None:
    payload = ell()
    text = payload["sheet"]["drawing"]["dims"][0]["text"]
    text.update(at=_pt(2900, -600), size=150, moved=True)
    found = [box for name, _, box in _texts(_dxf(payload, tmp_path)) if name == "4,85"]
    assert len(found) == 1
    assert (found[0].centroid.x, found[0].centroid.y) == pytest.approx((2900, 600), abs=1)


def test_doors_and_windows_share_the_opening_layer(tmp_path: Path) -> None:
    dxf = _dxf(_crowded(), tmp_path)
    msp = dxf.modelspace()
    # Ventana: cuatro líneas de vidrio. Puerta: la hoja y su barrido.
    assert len(msp.query('LINE[layer=="A-VANO"]')) == 5
    assert len(msp.query('ARC[layer=="A-VANO"]')) == 1
    # El borde de la vista en la lámina es otra cosa: no se imprime ni se llama como una ventana.
    names = {layer.dxf.name for layer in dxf.layers}
    assert "A-VENTANA" not in names
    assert dxf.layers.get(plan_sheet.VIEW_LAYER).dxf.plot == 0
    (view,) = [v for v in dxf.layout(plan_sheet.LAYOUT).query("VIEWPORT") if v.dxf.id > 1]
    assert view.dxf.layer == plan_sheet.VIEW_LAYER


# ---------- Instalaciones y desniveles ----------


def _installed() -> dict[str, Any]:
    """Una instalación de cada tipo, canaleta, sector más arriba y gradas."""
    return _crowded("installed_kitchen")


@pytest.mark.parametrize(
    ("service", "layer", "code"),
    [
        ("water_cold", "I-AGUA-FRIA", "AF"),
        ("water_hot", "I-AGUA-CALIENTE", "AC"),
        ("drain", "I-DESAGUE", "D"),
        ("gas", "I-GAS", "G"),
        ("power", "I-ELECTRICIDAD", "E"),
        ("exhaust", "I-EXTRACCION", "X"),
    ],
)
def test_each_service_goes_in_its_own_layer(
    tmp_path: Path, service: str, layer: str, code: str
) -> None:
    dxf = _dxf(_installed(), tmp_path)
    msp = dxf.modelspace()
    assert layer in dxf.layers
    assert [text.dxf.text for text in msp.query(f'TEXT[layer=="{layer}"]')] == [code]
    assert len(msp.query(f'CIRCLE[layer=="{layer}"]')) == 1
    channel = msp.query(f'LWPOLYLINE[layer=="{layer}"]')
    assert len(channel) == (1 if service == "drain" else 0)


def test_the_levels_go_in_their_layer_with_their_height(tmp_path: Path) -> None:
    msp = _dxf(_installed(), tmp_path).modelspace()
    assert len(msp.query('LWPOLYLINE[layer=="A-NIVEL"]')) == 3
    shown = {text.dxf.text for text in msp.query('TEXT[layer=="A-NIVEL"]')}
    assert shown == {"+0,30", "2 gradas +0,30", "cae 2 %"}


def test_a_plan_without_services_has_no_layers_for_them(dxf: Any) -> None:
    names = {layer.dxf.name for layer in dxf.layers}
    assert not [name for name in names if name.startswith("I-") or name == "A-NIVEL"]


def test_the_installed_kitchen_passes_the_audit_and_prints_its_codes(tmp_path: Path) -> None:
    payload = _installed()
    auditor = _dxf(payload, tmp_path).audit()
    assert (auditor.errors, auditor.fixes) == ([], [])
    data = plan_sheet.export_sheet({**payload, "format": "pdf"})
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        assert len(pdf.pages) == 1


def test_every_code_and_level_is_legible_on_paper(tmp_path: Path) -> None:
    payload = _installed()
    for name, height, _ in _texts(_dxf(payload, tmp_path)):
        assert height / payload["sheet"]["scale"] >= 2.0 - 1e-2, name


@pytest.mark.parametrize("change", ["lost", "moved", "swapped"])
def test_a_service_out_of_place_is_never_delivered(change: str) -> None:
    payload = _installed()
    services = payload["sheet"]["drawing"]["services"]
    if change == "lost":
        services.pop(0)
    elif change == "moved":
        services[0]["at"]["x"] += 50
    else:
        services[0]["service"] = "gas"
    with pytest.raises(plan_sheet.SheetError, match="instalaciones"):
        plan_sheet.export_sheet(payload)


def test_a_lost_level_is_never_delivered() -> None:
    payload = _installed()
    payload["sheet"]["drawing"]["levels"].pop()
    with pytest.raises(plan_sheet.SheetError, match="desniveles"):
        plan_sheet.export_sheet(payload)
