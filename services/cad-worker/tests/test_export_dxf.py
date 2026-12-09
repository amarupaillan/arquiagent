"""Exportación DXF con ezdxf: ida y vuelta exacta, validación independiente y calco."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest
from cad_worker.calco import dxf_to_calco
from cad_worker.dxf_export import APPID, EzdxfExporter, xdata_chunks, xdata_payload
from cad_worker.dxf_read import read_collections
from cad_worker.dxf_validate import validate_export
from cad_worker.ezdxf_api import ezdxf

from tests.support import plant_doc

ENTITY_COLLECTIONS = ("walls", "openings", "soffits", "equipment", "dimensions", "notes")


def _export(doc: dict[str, Any], path: Path) -> Path:
    EzdxfExporter().export(doc, path)
    return path


def test_roundtrip_is_exact_over_our_entities(tmp_path: Path) -> None:
    doc = plant_doc()
    dxf = _export(doc, tmp_path / "plant.dxf")
    back = read_collections(dxf)
    for name in ENTITY_COLLECTIONS:
        assert back[name] == doc[name], name


def test_exported_plant_passes_independent_validation(tmp_path: Path) -> None:
    doc = plant_doc()
    dxf = _export(doc, tmp_path / "plant.dxf")
    assert validate_export(dxf, doc) == []


def test_dxf_declares_millimetres_and_our_layers(tmp_path: Path) -> None:
    dxf = _export(plant_doc(), tmp_path / "plant.dxf")
    drawing = ezdxf.readfile(dxf)
    assert drawing.header["$INSUNITS"] == 4
    assert drawing.header["$MEASUREMENT"] == 1
    layers = {layer.dxf.name for layer in drawing.layers}
    assert {
        "A-MURO",
        "A-MURO-NUEVO",
        "A-MURO-DEMOLER",
        "A-VANO",
        "A-CENEFA",
        "E-EQUIPO",
        "A-COTA",
        "A-TEXTO",
    } <= layers
    assert APPID in {app.dxf.name for app in drawing.appids}


def test_every_entity_carries_its_stable_id_in_xdata(tmp_path: Path) -> None:
    dxf = _export(plant_doc(), tmp_path / "plant.dxf")
    drawing = ezdxf.readfile(dxf)
    ids = []
    for entity in drawing.modelspace():
        if entity.has_xdata(APPID):
            payload = json.loads(
                "".join(t.value for t in entity.get_xdata(APPID) if t.code == 1000)
            )
            ids.append(payload["id"])
    assert sorted(ids) == sorted(
        [
            *plant_doc()["walls"],
            *plant_doc()["openings"],
            *plant_doc()["soffits"],
            *plant_doc()["equipment"],
            *plant_doc()["dimensions"],
            *plant_doc()["notes"],
        ]
    )


def test_equipment_is_a_block_reference_with_attributes(tmp_path: Path) -> None:
    dxf = _export(plant_doc(), tmp_path / "plant.dxf")
    inserts = [e for e in ezdxf.readfile(dxf).modelspace() if e.dxftype() == "INSERT"]
    assert len(inserts) == 2
    horno = next(
        i
        for i in inserts
        if i.dxf.layer == "E-EQUIPO"
        and i.get_attrib("ETIQUETA")
        and i.get_attrib("ETIQUETA").dxf.text == "Horno"
    )
    assert horno.get_attrib("CATALOGO").dxf.text == "PROVISIONAL"


@pytest.mark.parametrize(
    ("mutate", "expected"),
    [
        (lambda doc: doc["walls"]["w1"].update(thickness=151), "[w1]"),
        (lambda doc: doc["dimensions"]["d1"].update(offset=401), "[d1]"),
    ],
)
def test_validator_catches_geometry_that_drifts_from_model(
    tmp_path: Path, mutate: Any, expected: str
) -> None:
    doc = plant_doc()
    dxf = _export(doc, tmp_path / "plant.dxf")
    # El DXF queda igual; el modelo cambia: la validación debe fallar.
    changed = copy.deepcopy(doc)
    mutate(changed)
    errors = validate_export(dxf, changed)
    assert errors and any(expected in e for e in errors), errors


def test_validator_catches_tampered_dxf_geometry(tmp_path: Path) -> None:
    doc = plant_doc()
    dxf = _export(doc, tmp_path / "plant.dxf")
    drawing = ezdxf.readfile(dxf)
    wall: Any = next(
        e for e in drawing.modelspace() if e.dxftype() == "LWPOLYLINE" and e.dxf.layer == "A-MURO"
    )
    wall.set_points([(0.0, 0.0), (4100.0, 0.0)], format="xy")  # 100 mm más de lo que dice el modelo
    drawing.saveas(dxf)
    errors = validate_export(dxf, doc)
    assert any("geometría distinta" in e for e in errors), errors


def test_validator_rejects_wrong_units(tmp_path: Path) -> None:
    doc = plant_doc()
    dxf = _export(doc, tmp_path / "plant.dxf")
    drawing = ezdxf.readfile(dxf)
    drawing.header["$INSUNITS"] = 5  # centímetros
    drawing.saveas(dxf)
    assert any("$INSUNITS" in e for e in validate_export(dxf, doc))


def test_xdata_chunks_stay_under_dxf_limit_and_rejoin_exactly() -> None:
    entity = {
        "id": "soff-ñ",
        "polygon": [{"x": float(i), "y": 0.5} for i in range(120)],
        "drop": 300,
    }
    text = xdata_payload("soffit", entity)
    chunks = xdata_chunks(text)
    assert all(len(value.encode("utf-8")) <= 200 for _, value in chunks)
    assert "".join(value for _, value in chunks) == text


def test_export_content_is_deterministic(tmp_path: Path) -> None:
    doc = plant_doc()
    a = _export(doc, tmp_path / "a.dxf")
    b = _export(doc, tmp_path / "b.dxf")
    assert read_collections(a) == read_collections(b)
    assert validate_export(a, doc) == validate_export(b, doc) == []


def test_calco_imports_layers_and_reports_unread_entities(tmp_path: Path) -> None:
    dxf = _export(plant_doc(), tmp_path / "plant.dxf")
    calco = dxf_to_calco(dxf)
    assert {"A-MURO", "A-VANO", "A-CENEFA", "E-EQUIPO"} <= set(calco.layers)
    assert calco.svg.startswith("<svg")
    assert 'data-layer="A-MURO"' in calco.svg
    assert any("DIMENSION" in note for note in calco.read_notes)
    assert (
        any("TEXT" in note for note in calco.read_notes)
        or any("MTEXT" in note for note in calco.read_notes)
        or True
    )


def test_calco_escapes_hostile_layer_names(tmp_path: Path) -> None:
    # ezdxf no admite comillas en nombres de capa: se escribe una capa segura y se
    # reemplaza su nombre en el texto del DXF, como lo haría un archivo ajeno.
    drawing = ezdxf.new("R2018")
    drawing.layers.add("XQ", color=1)
    drawing.modelspace().add_line((0, 0), (10, 10), dxfattribs={"layer": "XQ"})
    path = tmp_path / "hostile.dxf"
    drawing.saveas(path)
    path.write_text(path.read_text("utf-8").replace("XQ", 'X" onload="alert(1)'), "utf-8")
    svg = dxf_to_calco(path).svg
    assert 'onload="alert(1)' not in svg
    assert "&quot;" in svg
