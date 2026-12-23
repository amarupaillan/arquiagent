"""Tests de los modelos Python generados desde el JSON Schema de ops-schema."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from arquiagent_ops import OP_ADAPTER
from arquiagent_ops.codegen import MODELS_PATH, SCHEMA_PATH, render_models
from pydantic import ValidationError

PT = {"x": 0.0, "y": 0.0}
PT2 = {"x": 4000.0, "y": 0.0}

VALID_OPS: list[dict[str, Any]] = [
    {"op": "wall.add", "a": PT, "b": PT2, "thickness": 150},
    {"op": "wall.delete", "id": "w1"},
    {"op": "wall.mark_demolish", "id": "w1"},
    {"op": "wall.move", "id": "w1", "delta": {"x": 100, "y": -50}},
    {"op": "wall.set", "id": "w1", "patch": {"thickness": 200}},
    {"op": "opening.add", "wall_id": "w1", "offset": 500, "width": 900, "type": "door"},
    {"op": "opening.set", "id": "o1", "patch": {"width": 1000}},
    {"op": "opening.delete", "id": "o1"},
    {"op": "soffit.add", "polygon": [PT, PT2, {"x": 4000, "y": 300}], "drop": 300},
    {"op": "soffit.delete", "id": "s1"},
    {"op": "equipment.place", "label": "Horno", "position": PT, "rotation": 90},
    {"op": "equipment.move", "id": "e1", "position": PT2},
    {"op": "equipment.remove", "id": "e1"},
    {
        "op": "dim.add",
        "from": {"kind": "wall_end", "wall_id": "w1", "end": "a"},
        "to": {"kind": "wall_end", "wall_id": "w1", "end": "b"},
    },
    {"op": "dim.set", "id": "d1", "value": 3500, "anchor": "from"},
    {"op": "dim.delete", "id": "d1"},
    {"op": "note.add", "position": PT, "text": "Revisar extracción"},
    {"op": "note.delete", "id": "n1"},
    {"op": "opening.move", "id": "o1", "wall_id": "w2", "offset": 300},
    {"op": "soffit.set", "id": "s1", "patch": {"drop": 250, "edge": None}},
    {"op": "equipment.set", "id": "e1", "patch": {"height": 900, "attach": None}},
    {"op": "space.add", "name": "Cocina", "use": "kitchen", "anchor": PT},
    {"op": "space.set", "id": "r1", "patch": {"use": None}},
    {"op": "space.delete", "id": "r1"},
    {"op": "ceiling.add", "space_id": "r1", "shape": {"kind": "flat", "h": 2400}},
    {"op": "ceiling.set", "id": "c1", "patch": {"thickness": None}},
    {"op": "ceiling.delete", "id": "c1"},
    {"op": "level.set", "patch": {"ceiling_h": 2400}},
    {
        "op": "element.add",
        "type": "column",
        "path": [PT],
        "section": {"kind": "rect", "w": 300, "d": 300},
        "base_z": 0,
    },
    {"op": "element.set", "id": "k1", "patch": {"height": None}},
    {"op": "element.delete", "id": "k1"},
    {"op": "fact.set", "key": "w1.a", "fact": {"source": "survey", "sure": "verified"}},
    {
        "op": "service.add",
        "service": "gas",
        "host": {"on": "wall", "wall_id": "w1", "offset": 500, "side": "left"},
        "equipment_ids": ["e1"],
    },
    {"op": "service.set", "id": "p1", "patch": {"equipment_ids": []}},
    {"op": "service.delete", "id": "p1"},
    {
        "op": "floor_level.add",
        "polygon": [PT, PT2, {"x": 0, "y": 900}],
        "shape": {"kind": "flat", "z": 150},
    },
    {"op": "floor_level.set", "id": "f1", "patch": {"name": None}},
    {"op": "floor_level.delete", "id": "f1"},
]


def test_hay_treinta_y_ocho_operaciones_en_el_contrato() -> None:
    assert len({op["op"] for op in VALID_OPS}) == 38


@pytest.mark.parametrize("payload", VALID_OPS, ids=[op["op"] for op in VALID_OPS])
def test_acepta_una_operacion_valida(payload: dict[str, Any]) -> None:
    model = OP_ADAPTER.validate_python(payload)
    assert model.root.op == payload["op"]


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        ({"op": "wall.add", "a": PT, "b": PT2, "thickness": 0}, "espesor cero"),
        ({"op": "wall.add", "a": PT, "b": PT2, "thickness": 1500}, "espesor de 1500 mm"),
        ({"op": "wall.add", "a": PT, "b": PT2, "thickness": 0.15}, "espesor en metros"),
        (
            {"op": "opening.add", "wall_id": "w1", "offset": 0, "width": 250, "type": "door"},
            "vano de 250 mm",
        ),
        (
            {"op": "opening.add", "wall_id": "w1", "offset": -1, "width": 900, "type": "door"},
            "desplazamiento negativo",
        ),
        (
            {"op": "equipment.place", "label": "A", "position": PT, "rotation": 720},
            "rotación de 720 grados",
        ),
        (
            {
                "op": "equipment.place",
                "label": "A",
                "position": PT,
                "rotation": 0,
                "footprint": {"w": 40, "d": 800},
            },
            "footprint de 40 mm",
        ),
        ({"op": "dim.set", "id": "d1", "value": 0, "anchor": "from"}, "cota de cero"),
        ({"op": "dim.set", "id": "d1", "value": 800, "anchor": "top"}, "ancla desconocida"),
        ({"op": "note.add", "position": PT, "text": ""}, "nota vacía"),
        ({"op": "wall.delete", "id": "w1", "force": True}, "clave extra"),
        ({"op": "wall.add", "a": PT, "thickness": 150}, "falta el extremo b"),
        ({"op": "room.add", "id": "r1"}, "operación desconocida"),
    ],
)
def test_rechaza_unidades_invalidas_y_claves_extra(payload: dict[str, Any], reason: str) -> None:
    with pytest.raises(ValidationError):
        OP_ADAPTER.validate_python(payload)
    assert reason


def test_una_referencia_con_clave_extra_se_rechaza() -> None:
    payload = {
        "op": "dim.add",
        "from": {"kind": "equipment", "equipment_id": "e1", "x": 1},
        "to": {"kind": "point", "at": PT},
    }
    with pytest.raises(ValidationError):
        OP_ADAPTER.validate_python(payload)


def test_los_modelos_no_aceptan_claves_extra_en_el_nivel_raiz() -> None:
    with pytest.raises(ValidationError):
        OP_ADAPTER.validate_python({"op": "note.delete", "id": "n1", "extra": "x"})


def test_el_parche_vacio_lo_rechaza_solo_typescript() -> None:
    # "No vacío" es una regla de Zod: el JSON Schema la declara con minProperties,
    # pero Pydantic no la expresa como tipo. La cubre packages/ops-schema/tests.
    accepted = OP_ADAPTER.validate_python({"op": "wall.set", "id": "w1", "patch": {}})
    assert accepted.root.op == "wall.set"


def test_el_campo_from_se_serializa_con_su_alias() -> None:
    model = OP_ADAPTER.validate_python(
        {
            "op": "dim.add",
            "from": {"kind": "point", "at": PT},
            "to": {"kind": "point", "at": PT2},
        }
    )
    dumped = model.model_dump(by_alias=True, exclude_none=True)
    assert "from" in dumped


def test_modelos_generados_coinciden_con_el_commiteado() -> None:
    assert MODELS_PATH.read_text(encoding="utf-8") == render_models(SCHEMA_PATH)


def test_el_json_schema_commiteado_describe_la_union_op() -> None:
    import json

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    assert schema["title"] == "Op"
    assert len(schema["oneOf"]) == 38


def test_archivo_de_modelos_existe() -> None:
    assert Path(MODELS_PATH).is_file()
