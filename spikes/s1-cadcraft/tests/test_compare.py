"""Pruebas de compare.py con documentos construidos en memoria (sin CADCraft ni red)."""

from __future__ import annotations

from dataclasses import replace

import ezdxf
from builder import build_matching_document

from compare import TOL_MM, ComparisonReport, compare_document
from plant_w04_spec import LAYERS, MM_INSUNITS, Expected, build_plant

LAYER_LIST = list(LAYERS)


def _expected() -> list[Expected]:
    _, expected = build_plant()
    return expected


def _compare(
    doc: ezdxf.document.Drawing, handles: dict[str, str | None], expected: list[Expected]
) -> ComparisonReport:
    return compare_document(
        expected,
        doc,
        handles,
        expected_layers=LAYER_LIST,
        expected_insunits=MM_INSUNITS,
        expected_blocks={"EQ_CAJA_600": ("LWPOLYLINE", "ATTDEF:EQ_ID")},
    )


def test_matching_document_has_no_diffs() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    report = _compare(doc, handles, expected)
    assert report.all_diffs == []
    assert len(report.entities) == 17


def test_matching_document_has_no_extra_entities() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    report = _compare(doc, handles, expected)
    assert report.extra_modelspace == []


def test_dimension_stored_value_vs_defpoints_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    doc.entitydb[handles["dim-01"]].dxf.actual_measurement = 4005.0
    report = _compare(doc, handles, expected)
    assert any(d.startswith("dim-01: medida guardada") for d in report.geometry_diffs)


def test_dimension_defpoints_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    entity = doc.entitydb[handles["dim-02"]]
    entity.dxf.defpoint3 = (0.0, 3100.0, 0.0)
    report = _compare(doc, handles, expected)
    assert any(d.startswith("dim-02: medida desde puntos") for d in report.geometry_diffs)


def test_missing_xdata_is_reported_as_xdata_only() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected, with_xdata=False)
    report = _compare(doc, handles, expected)
    assert report.geometry_diffs == []
    assert len(report.xdata_diffs) == 17


def test_coordinate_within_tolerance_is_accepted() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    entity = doc.entitydb[handles["wall-01"]]
    points = entity.get_points(format="xy")
    shifted = [(x + TOL_MM / 2, y) for x, y in points]
    entity.set_points(shifted, format="xy")
    report = _compare(doc, handles, expected)
    assert report.geometry_diffs == []


def test_coordinate_beyond_tolerance_names_the_stable_id() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    entity = doc.entitydb[handles["wall-01"]]
    points = entity.get_points(format="xy")
    x, y = points[2]
    points[2] = (x + 0.01, y)
    entity.set_points(points, format="xy")
    report = _compare(doc, handles, expected)
    diffs = report.geometry_diffs
    assert any(d.startswith("wall-01: vértice 2") for d in diffs), diffs


def test_layer_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    doc.entitydb[handles["opening-door-01"]].dxf.layer = "A-MURO"
    report = _compare(doc, handles, expected)
    assert any("opening-door-01: capa A-MURO != A-VANO" in d for d in report.geometry_diffs)


def test_text_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    doc.entitydb[handles["text-sky-01"]].dxf.text = "CIELO 2600 MM"
    report = _compare(doc, handles, expected)
    assert any(d.startswith("text-sky-01: texto") for d in report.geometry_diffs)


def test_dimension_measurement_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    bad = [replace(e, measurement_mm=4001.0) if e.stable_id == "dim-01" else e for e in expected]
    report = _compare(doc, handles, bad)
    assert any(d.startswith("dim-01: medida") for d in report.geometry_diffs)


def test_attribute_value_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    bad = [
        replace(e, attribs={"EQ_ID": "E99"}) if e.stable_id == "equipment-E02" else e
        for e in expected
    ]
    report = _compare(doc, handles, bad)
    assert any(d.startswith("equipment-E02: atributos") for d in report.geometry_diffs)


def test_insunits_mismatch_is_global() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected, insunits=6)
    report = _compare(doc, handles, expected)
    assert any(d.startswith("$INSUNITS 6") for d in report.global_diffs)


def test_missing_layer_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    doc.layers.remove("A-COTA")
    report = _compare(doc, handles, expected)
    assert "A-COTA" in report.missing_layers


def test_extra_modelspace_entity_is_listed() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    doc.modelspace().add_line((0, 0), (1, 1), dxfattribs={"layer": "A-MURO"})
    report = _compare(doc, handles, expected)
    assert any(x.startswith("LINE") for x in report.extra_modelspace)


def test_missing_entity_handle_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    handles["room-01"] = None
    report = _compare(doc, handles, expected)
    assert any("room-01: entidad no encontrada" in d for d in report.geometry_diffs)


def test_room_area_mismatch_is_reported() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    bad = [
        replace(e, area_mm2=(e.area_mm2 or 0.0) + 10.0) if e.stable_id == "room-01" else e
        for e in expected
    ]
    report = _compare(doc, handles, bad)
    assert any(d.startswith("room-01: área") for d in report.geometry_diffs)


def test_room_area_within_tolerance_is_accepted() -> None:
    expected = _expected()
    doc, handles = build_matching_document(expected)
    report = _compare(doc, handles, expected)
    assert not any("área" in d for d in report.geometry_diffs)
