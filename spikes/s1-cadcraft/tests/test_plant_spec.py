"""Pruebas de la planta de prueba (sin CADCraft ni red)."""

from __future__ import annotations

import json
import math
from collections import Counter

from plant_w04_spec import LAYERS, ORIGIN_NOTE, build_plant, steps_as_json


def test_origin_note_marks_plant_as_not_w04() -> None:
    assert "no es el resultado de W04" in ORIGIN_NOTE


def test_expected_entity_counts_by_type() -> None:
    _, expected = build_plant()
    assert len(expected) == 17
    counts = Counter(e.dxftype for e in expected)
    assert counts == {"LWPOLYLINE": 8, "INSERT": 4, "DIMENSION": 3, "TEXT": 2}


def test_spec_elements_match_briefs_w04() -> None:
    _, expected = build_plant()
    ids = [e.stable_id for e in expected]
    assert sum(1 for i in ids if i.startswith("wall-")) == 4  # 4 muros
    assert sum(1 for i in ids if i.startswith("opening-")) == 2  # 1 puerta + 1 ventana
    assert sum(1 for i in ids if i.startswith("soffit-")) == 1  # 1 cenefa
    assert sum(1 for i in ids if i.startswith("equipment-")) == 4  # 4 equipos
    assert any(e.text == "CIELO 2650 MM" for e in expected)  # cielo a 2650 mm


def test_layers_used_are_in_d17() -> None:
    _, expected = build_plant()
    assert {e.layer for e in expected} <= set(LAYERS)
    d17 = {
        "A-MURO",
        "A-MURO-DEMOLER",
        "A-MURO-NUEVO",
        "A-VANO",
        "A-CENEFA",
        "E-EQUIPO",
        "A-COTA",
        "A-TEXTO",
        "A-RECINTO",
    }
    assert set(LAYERS) == d17


def test_stable_ids_are_unique() -> None:
    _, expected = build_plant()
    ids = [e.stable_id for e in expected]
    assert len(ids) == len(set(ids))


def test_dimension_values_match_plan_geometry() -> None:
    steps, expected = build_plant()
    dims = {e.stable_id: e for e in expected if e.dxftype == "DIMENSION"}
    for step in steps:
        if step.label in dims and step.arguments.get("command") == "dimlinear":
            params = step.arguments["params"]
            p1, p2 = params["p1"], params["p2"]
            length = math.dist(p1, p2)
            assert dims[step.label].measurement_mm == length, step.label


def test_block_refs_point_to_earlier_labels() -> None:
    steps, _ = build_plant()
    seen: set[str] = set()
    for step in steps:
        for value in json.dumps(step.arguments).split('"'):
            if value.startswith("$ref:"):
                assert value[len("$ref:") :] in seen, value
        if step.label:
            seen.add(step.label)


def test_steps_serialize_to_json() -> None:
    steps, _ = build_plant()
    payload = json.dumps(steps_as_json(steps), ensure_ascii=False)
    assert json.loads(payload)[0]["tool"] == "new_drawing"
