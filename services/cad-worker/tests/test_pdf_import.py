"""Importación de PDF de punta a punta (W31) sobre PDF sintéticos con verdad conocida.

Estas pruebas miden la lógica, no la precisión sobre planos reales: la meta de 80 % de muros se
mide con el primer proyecto real del arquitecto (D32)."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import pytest
from cad_worker.pdf_import import Calibration, import_pdf, propose
from cad_worker.pdf_import.extract import PageData, read_page
from cad_worker.pdf_import.geometry import WallPiece
from cad_worker.pdf_import.propose import propose_vector
from cad_worker.pdf_import.scale import Line

from tests.pdf_fixtures import (
    Plan,
    TruthWall,
    kitchen_plan,
    write_blank_pdf,
    write_lines_pdf,
    write_scan_pdf,
    write_vector_pdf,
)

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


def test_scan_underlay_size_matches_the_png(tmp_path: Path) -> None:
    """600 × 400 pt a 150 dpi: 1250 × 833,3 px. PDFium redondea cada lado hacia arriba (834); el
    tamaño declarado en `underlay` es el del PNG entregado, no un cálculo aparte."""
    pdf = write_scan_pdf(tmp_path / "escaneo_px.pdf", width_pt=600.0, height_pt=400.0)
    result = import_pdf(pdf)
    assert result.png is not None
    png_width = int.from_bytes(result.png[16:20], "big")  # cabecera IHDR
    png_height = int.from_bytes(result.png[20:24], "big")
    underlay = result.document["underlay"]
    assert (underlay["width_px"], underlay["height_px"]) == (png_width, png_height) == (1250, 834)


def test_read_page_out_of_range_is_value_error(tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "p.pdf", plan)
    with pytest.raises(ValueError, match="no existe"):
        read_page(pdf, index=3)


def test_blank_vector_page_gives_empty_proposal(tmp_path: Path) -> None:
    pdf = write_blank_pdf(tmp_path / "vacio.pdf")
    result = import_pdf(pdf).document
    assert result["mode"] == "vector"
    assert result["ops"] == []
    assert result["needs"] == ["calibration"]


# --- Regresiones de la segunda revisión (W31) -------------------------------------------------

ORIGIN = 1500.0  # mismo desplazamiento que tests/pdf_fixtures.ORIGIN_MM


def _cal(plan: Plan) -> Calibration:
    """Calibración de 1 m real en el eje X: sin cotas en el dibujo, la escala la da el usuario."""
    return Calibration(p1=(0.0, 0.0), p2=(1000.0 / plan.mm_per_pt, 0.0), distance_mm=1000.0)


def _door_type(tmp_path: Path, radius: float) -> str:
    plan, _ = kitchen_plan(door_radius=radius)
    doc = import_pdf(write_vector_pdf(tmp_path / f"puerta_{radius}.pdf", plan)).document
    openings = [o for o in doc["ops"] if o["op"] == "opening.add"]
    assert len(openings) == 1
    return str(openings[0]["type"])


def test_door_swing_arc_of_radius_900_is_a_door(tmp_path: Path) -> None:
    """Hoja de 900 mm con arco de radio 900: la apertura es `door`, no `pass`."""
    assert _door_type(tmp_path, 900.0) == "door"


def test_door_arc_of_radius_300_is_still_a_door(tmp_path: Path) -> None:
    assert _door_type(tmp_path, 300.0) == "door"


def test_gap_without_arc_is_pass(tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    plan.doors = []
    doc = import_pdf(write_vector_pdf(tmp_path / "sin_arco.pdf", plan)).document
    openings = [o for o in doc["ops"] if o["op"] == "opening.add"]
    assert [o["type"] for o in openings] == ["pass"]


def test_isolated_counter_2000x300_is_not_a_wall(tmp_path: Path) -> None:
    """Mostrador aislado de 2000 × 300 mm: dibujado como par de líneas, no es un muro."""
    counter = TruthWall(3500 + ORIGIN, 2150 + ORIGIN, 5500 + ORIGIN, 2150 + ORIGIN, 300)
    plan = Plan()
    plan.walls = [counter]
    doc = import_pdf(write_vector_pdf(tmp_path / "mostrador.pdf", plan), _cal(plan)).document
    assert [op for op in doc["ops"] if op["op"] == "wall.add"] == []
    assert doc["stats"]["furniture_suspect"] == 1


def test_kitchen_with_isolated_counter_keeps_all_real_walls(tmp_path: Path) -> None:
    counter = TruthWall(3500 + ORIGIN, 2150 + ORIGIN, 5500 + ORIGIN, 2150 + ORIGIN, 300)
    plan, truth = kitchen_plan(furniture=[counter])
    doc = import_pdf(write_vector_pdf(tmp_path / "cocina_mostrador.pdf", plan)).document
    walls = _proposed_walls(doc["ops"])
    assert sum(1 for t in truth if _match(t, walls)) == len(truth) == 5
    assert len(walls) == 5
    assert doc["stats"]["furniture_suspect"] == 1


def test_isolated_simple_partition_150_is_kept(tmp_path: Path) -> None:
    """Un tabique aislado de 150 mm sigue siendo muro (solo se descarta lo grueso y corto)."""
    partition = TruthWall(3000 + ORIGIN, 2000 + ORIGIN, 5000 + ORIGIN, 2000 + ORIGIN, 150)
    plan = Plan()
    plan.walls = [partition]
    doc = import_pdf(write_vector_pdf(tmp_path / "tabique.pdf", plan), _cal(plan)).document
    walls = _proposed_walls(doc["ops"])
    assert len(walls) == 1
    assert _match(partition, walls)
    assert doc["stats"]["furniture_suspect"] == 0


def test_thick_wall_attached_to_a_wall_is_kept(tmp_path: Path) -> None:
    """Muro grueso (300 mm) que se apoya en el muro izquierdo: conectado, se conserva."""
    thick = TruthWall(0 + ORIGIN, 2000 + ORIGIN, 2000 + ORIGIN, 2000 + ORIGIN, 300)
    plan, truth = kitchen_plan(walls=[thick])
    doc = import_pdf(write_vector_pdf(tmp_path / "grueso_unido.pdf", plan)).document
    walls = _proposed_walls(doc["ops"])
    assert sum(1 for t in truth if _match(t, walls)) == len(truth) == 6


def test_l_shape_keeps_plan_orientation_with_y_down(tmp_path: Path) -> None:
    """D31: plan-core usa Y hacia abajo y el PDF la guarda hacia arriba. Una L asimétrica
    (brazo horizontal arriba, brazo vertical bajando a la derecha) debe salir igual que en el
    plano, no espejada. Un importador que no invierta Y falla aquí."""
    arm_h = TruthWall(1000 + ORIGIN, 1000 + ORIGIN, 4000 + ORIGIN, 1000 + ORIGIN, 150)
    arm_v = TruthWall(4000 + ORIGIN, 1000 + ORIGIN, 4000 + ORIGIN, 4000 + ORIGIN, 150)
    plan = Plan(walls=[arm_h, arm_v])
    doc = import_pdf(write_vector_pdf(tmp_path / "forma_l.pdf", plan), _cal(plan)).document
    walls = _proposed_walls(doc["ops"])
    assert len(walls) == 2
    assert _match(arm_h, walls)
    assert _match(arm_v, walls)
    # El extremo libre del brazo vertical está más abajo (Y mayor) que el brazo horizontal.
    lows = [max(w["a"]["y"], w["b"]["y"]) for w in walls]
    assert max(lows) == pytest.approx(4000 + ORIGIN, abs=WALL_POS_TOL_MM)
    assert min(w["a"]["y"] for w in walls) == pytest.approx(1000 + ORIGIN, abs=WALL_POS_TOL_MM)


def test_read_page_keeps_line_direction_with_y_down(tmp_path: Path) -> None:
    """D31: una diagonal que baja hacia la derecha (Y hacia abajo) sale igual, sin espejar. La caja
    de pdfplumber (`x0, y0, x1, y1`) ordena las coordenadas y pierde el sentido de la diagonal."""
    pdf = write_lines_pdf(tmp_path / "diagonal.pdf", [(100.0, 50.0, 300.0, 250.0)])
    page = read_page(pdf)
    assert len(page.lines) == 1
    line = page.lines[0]
    assert (line.x0, line.y0, line.x1, line.y1) == pytest.approx(
        (100.0, 50.0, 300.0, 250.0), abs=0.01
    )


def test_diagonal_wall_is_not_mirrored(tmp_path: Path) -> None:
    """Muro diagonal que baja hacia la derecha: el eje propuesto coincide con el del plano."""
    diagonal = TruthWall(1000 + ORIGIN, 1000 + ORIGIN, 4000 + ORIGIN, 3000 + ORIGIN, 150)
    plan = Plan(walls=[diagonal])
    doc = import_pdf(write_vector_pdf(tmp_path / "diagonal.pdf", plan), _cal(plan)).document
    walls = _proposed_walls(doc["ops"])
    assert len(walls) == 1
    assert _match(diagonal, walls), walls


@pytest.mark.parametrize("operator", ["c", "v", "y"])
def test_every_bezier_operator_counts_as_an_arc(operator: str) -> None:
    """`v` e `y` son Bézier abreviadas (PDF 8.5.2.2): también son arcos de puerta posibles."""
    from cad_worker.pdf_import.extract import PageData, _curve_geometry

    page = PageData(index=0, width_pt=100.0, height_pt=100.0)
    controls = {"c": [(5.0, 0.0), (10.0, 5.0)], "v": [(10.0, 0.0)], "y": [(10.0, 0.0)]}
    tail = [*controls[operator], (10.0, 10.0)]
    _curve_geometry({"path": [("m", (0.0, 0.0)), (operator, *tail)]}, page)
    assert page.arc_boxes == [(0.0, 0.0, 10.0, 10.0)]
    assert page.lines == []


def test_non_pdf_file_is_rejected_by_its_header(tmp_path: Path) -> None:
    """D35: solo se importa un PDF. Una imagen con extensión .pdf se rechaza por su cabecera."""
    fake = tmp_path / "foto.pdf"
    fake.write_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
    with pytest.raises(ValueError, match="no es un PDF legible: falta la cabecera"):
        read_page(fake)


def test_scan_too_large_to_rasterize_is_rejected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Un escaneo se rasteriza a 150 dpi solo si cabe en el tope de píxeles."""
    from cad_worker.pdf_import import extract

    pdf = write_scan_pdf(tmp_path / "enorme.pdf", width_pt=600.0, height_pt=400.0)
    monkeypatch.setattr(extract, "MAX_RASTER_PIXELS", 1_000_000)  # la página da ~1,04 MP
    with pytest.raises(ValueError, match="demasiado grande para rasterizar"):
        import_pdf(pdf)


def test_default_raster_cap_fits_an_a0_sheet_at_150_dpi() -> None:
    from cad_worker.pdf_import import extract

    a0_px = math.ceil(841 / 25.4 * 150) * math.ceil(1189 / 25.4 * 150)
    assert a0_px < extract.MAX_RASTER_PIXELS == 80_000_000


GOLDEN = Path(__file__).parent / "contract" / "kitchen_proposal.v1.json"


def test_proposal_matches_versioned_contract_snapshot(tmp_path: Path) -> None:
    """El JSON de propuesta es contrato (versión 1): cambiarlo exige versión nueva y actualizar
    tests/contract/kitchen_proposal.v1.json de forma explícita."""
    import json

    plan, _ = kitchen_plan()
    doc = import_pdf(write_vector_pdf(tmp_path / "contrato.pdf", plan)).document
    expected = json.loads(GOLDEN.read_text(encoding="utf-8"))
    assert doc == expected


def test_file_size_cap_rejects_before_parsing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from cad_worker.pdf_import import extract

    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "tamano.pdf", plan)
    monkeypatch.setattr(extract, "MAX_FILE_BYTES", 100)
    with pytest.raises(ValueError, match="PDF demasiado grande"):
        read_page(pdf)


def test_entity_cap_stops_while_reading(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from cad_worker.pdf_import import extract

    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "entidades.pdf", plan)
    monkeypatch.setattr(extract, "MAX_ENTITIES", 5)
    with pytest.raises(ValueError, match="demasiadas entidades"):
        read_page(pdf)


def test_default_entity_cap_is_200_000() -> None:
    from cad_worker.pdf_import import extract

    assert extract.MAX_ENTITIES == 200_000
    assert extract.MAX_FILE_BYTES == 50 * 1024 * 1024


def test_page_count_cap(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from cad_worker.pdf_import import extract

    plan, _ = kitchen_plan()
    pdf = write_vector_pdf(tmp_path / "paginas.pdf", plan)
    monkeypatch.setattr(extract, "MAX_PAGES", 0)
    with pytest.raises(ValueError, match="demasiadas páginas"):
        read_page(pdf)


# --- Límites de ops-schema (revisión independiente de 9e15243) -------------------------------

REPO = Path(__file__).resolve().parents[3]
CAL_50_MM_PER_PT = Calibration(p1=(0.0, 0.0), p2=(100.0, 0.0), distance_mm=5000.0)


def _wall_page(x0_pt: float) -> PageData:
    """Muro de 150 mm y 5 m (dos líneas a 3 pt, 100 pt de largo) con 50 mm/pt."""
    return PageData(
        index=0,
        width_pt=30_000.0,
        height_pt=1_000.0,
        lines=[Line(x0_pt, 100.0, x0_pt + 100.0, 100.0), Line(x0_pt, 103.0, x0_pt + 100.0, 103.0)],
    )


def test_wall_beyond_schema_coordinates_is_dropped_with_a_note() -> None:
    """ops-schema acepta coordenadas de ±1 000 000 mm. El mismo muro cerca del origen se propone
    y a 1 005 000 mm no: queda en read_notes. Sin el filtro saldría un wall.add inválido."""
    near = propose_vector(_wall_page(100.0), CAL_50_MM_PER_PT)
    far = propose_vector(_wall_page(20_100.0), CAL_50_MM_PER_PT)
    assert near.stats["walls"] == 1
    assert far.stats["walls"] == 0
    assert _proposed_walls(far.ops) == []
    assert "muro descartado por límites de ops-schema" in far.read_notes


def test_opening_beyond_schema_offset_is_dropped_with_a_note() -> None:
    """Muro de 1,9 km (dentro de ±1 000 000 mm) con un hueco de 1 m a 1 450 000 mm del inicio:
    el muro se propone y el vano no, porque ops-schema limita el offset a 1 000 000 mm."""
    lines = [
        Line(x0, y, x1, y)
        for y in (100.0, 103.0)
        for x0, x1 in ((-19_000.0, 10_000.0), (10_020.0, 19_000.0))
    ]
    page = PageData(index=0, width_pt=40_000.0, height_pt=1_000.0, lines=lines)
    prop = propose_vector(page, CAL_50_MM_PER_PT)
    assert prop.stats["walls"] == 1
    assert [op["op"] for op in prop.ops] == ["wall.add"]
    assert "vano descartado por límites de ops-schema" in prop.read_notes


@pytest.mark.parametrize(
    ("start", "end", "thickness"),
    [
        ((math.nan, 0.0), (1000.0, 0.0), 150.0),
        ((0.0, 0.0), (math.inf, 0.0), 150.0),
        ((0.0, 0.0), (1000.0, -math.inf), 150.0),
        ((0.0, 0.0), (1000.0, 0.0), math.nan),
        ((0.0, 0.0), (1000.0, 0.0), 5.0),
        ((0.0, 0.0), (1000.0, 0.0), 1200.0),
        ((0.0, 0.0), (1_000_001.0, 0.0), 150.0),
    ],
)
def test_wall_outside_ops_schema_is_not_proposed(
    start: tuple[float, float], end: tuple[float, float], thickness: float
) -> None:
    assert not propose.wall_fits_ops_schema(WallPiece(start=start, end=end, thickness=thickness))


def test_wall_inside_ops_schema_is_proposed() -> None:
    piece = WallPiece(start=(-1_000_000.0, 0.0), end=(1_000_000.0, 0.0), thickness=10.0)
    assert propose.wall_fits_ops_schema(piece)


@pytest.mark.parametrize(
    ("offset", "width", "fits"),
    [
        (0.0, 300.0, True),
        (500.0, 6000.0, True),
        (500.0, 299.0, False),
        (500.0, 6001.0, False),
        (-1.0, 900.0, False),
        (math.nan, 900.0, False),
        (500.0, math.inf, False),
    ],
)
def test_opening_limits_follow_ops_schema(offset: float, width: float, fits: bool) -> None:
    assert propose.opening_fits_ops_schema(offset, width) is fits


def test_copied_limits_match_ops_schema() -> None:
    """propose.py copia límites de ops-schema. El JSON Schema versionado sale de
    `packages/ops-schema/src/limits.ts` y su prueba lo compara byte a byte
    (`packages/ops-schema/tests/json-schema.test.ts`), así que esta comparación cubre ambos."""
    schema = json.loads((REPO / "packages/ops-schema/schema/op.schema.json").read_text("utf-8"))
    defs = schema["$defs"]
    for axis in ("x", "y"):
        bounds = defs["Pt"]["properties"][axis]
        assert (bounds["minimum"], bounds["maximum"]) == (
            -propose.COORD_ABS_MAX_MM,
            propose.COORD_ABS_MAX_MM,
        )
    thickness = defs["WallAddOp"]["properties"]["thickness"]
    assert (thickness["minimum"], thickness["maximum"]) == propose.WALL_THICKNESS_MM
    width = defs["OpeningAddOp"]["properties"]["width"]
    assert (width["minimum"], width["maximum"]) == propose.OPENING_WIDTH_MM
    offset = defs["OpeningAddOp"]["properties"]["offset"]
    assert (offset["minimum"], offset["maximum"]) == (0, propose.COORD_ABS_MAX_MM)


def test_hatch_is_reported_and_not_proposed() -> None:
    """21 líneas cada 200 mm: ninguna operación y una nota que explica por qué."""
    lines = [Line(10.0, 10.0 + 4 * k, 70.0, 10.0 + 4 * k) for k in range(21)]
    page = PageData(index=0, width_pt=600.0, height_pt=400.0, lines=lines)
    prop = propose_vector(page, CAL_50_MM_PER_PT)
    assert prop.ops == []
    assert (prop.stats["segments_in_walls"], prop.stats["segments_unpaired"]) == (0, 21)
    assert any(note.startswith("19 líneas paralelas a igual distancia") for note in prop.read_notes)


def test_short_ticks_are_not_counted_as_wall_segments() -> None:
    """100 marcas cortas (100 mm, bajo el mínimo de 150 mm) y ningún muro: ningún segmento está
    en un muro y ninguno cuenta como suelto (los cortos no participan)."""
    lines = [Line(10.0 + 3 * k, 100.0, 10.0 + 3 * k, 102.0) for k in range(100)]
    page = PageData(index=0, width_pt=600.0, height_pt=400.0, lines=lines)
    prop = propose_vector(page, CAL_50_MM_PER_PT)
    assert prop.stats["walls"] == 0
    assert prop.stats["segments_in_walls"] == 0
    assert prop.stats["segments_unpaired"] == 0
