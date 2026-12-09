"""Validación independiente de una exportación DXF (ezdxf relee lo escrito y lo compara con el
modelo). Devuelve la lista de diferencias; vacía significa válido. Si no está vacía, el trabajo
falla y el artefacto no se publica."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

from cad_worker.dxf_export import WALL_LAYER, block_name
from cad_worker.dxf_read import collections_from_drawing, xdata_text
from cad_worker.ezdxf_api import ezdxf
from cad_worker.model import (
    COLLECTIONS,
    DocError,
    check_doc,
    dimension_length,
    opening_segment,
)

TOL_MM = 1e-6
MAX_ERRORS = 20


def validate_export(path: Path, doc: dict[str, Any]) -> list[str]:
    try:
        collections = check_doc(doc)
    except DocError as exc:
        return [f"documento inválido: {exc}"]
    try:
        drawing = ezdxf.readfile(path)
    except ezdxf.DXFError as exc:
        return [f"el DXF no se puede leer: {exc}"]

    errors: list[str] = []
    auditor = drawing.audit()
    if auditor.has_errors:
        errors.append(f"ezdxf audit: {len(auditor.errors)} errores")
    if drawing.header.get("$INSUNITS") != 4:
        errors.append(f"$INSUNITS = {drawing.header.get('$INSUNITS')}, se espera 4 (mm)")
    if drawing.header.get("$MEASUREMENT") != 1:
        errors.append("$MEASUREMENT no es métrico")

    read_back = collections_from_drawing(drawing)
    for name in COLLECTIONS:
        if name == "underlays":
            continue
        expected = collections[name]
        got = read_back[name]
        if set(expected) != set(got):
            errors.append(f"{name}: ids en el DXF {sorted(got)} ≠ modelo {sorted(expected)}")
            continue
        for entity_id, entity in expected.items():
            if got[entity_id] != entity:
                errors.append(f"{name}[{entity_id}]: XDATA no coincide con el modelo")

    if not errors:
        errors.extend(_geometry_errors(drawing, collections))
    return errors[:MAX_ERRORS]


def _close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=0.0, abs_tol=TOL_MM)


def _same_points(got: list[tuple[float, float]], want: list[tuple[float, float]]) -> bool:
    return len(got) == len(want) and all(
        _close(gx, wx) and _close(gy, wy) for (gx, gy), (wx, wy) in zip(got, want, strict=True)
    )


def _geometry_errors(drawing: Any, collections: dict[str, dict[str, Any]]) -> list[str]:
    errors: list[str] = []
    for entity in drawing.modelspace():
        text = xdata_text(entity)
        if text is None:
            continue
        payload = json.loads(text)
        kind, entity_id = payload["k"], payload["id"]
        layer = entity.dxf.layer
        if kind == "wall":
            wall = collections["walls"][entity_id]
            want = [
                (float(wall["a"]["x"]), float(wall["a"]["y"])),
                (float(wall["b"]["x"]), float(wall["b"]["y"])),
            ]
            if layer != WALL_LAYER[wall["kind"]]:
                errors.append(f"muro {entity_id}: capa {layer}")
            if not _same_points(_points(entity), want) or not _close(
                float(entity.dxf.const_width), float(wall["thickness"])
            ):
                errors.append(f"muro {entity_id}: geometría distinta")
        elif kind == "opening":
            opening = collections["openings"][entity_id]
            (x1, y1), (x2, y2) = opening_segment(collections, opening)
            if layer != "A-VANO" or not _same_points(_points(entity), [(x1, y1), (x2, y2)]):
                errors.append(f"vano {entity_id}: geometría o capa distinta")
        elif kind == "soffit":
            soffit = collections["soffits"][entity_id]
            want = [(float(p["x"]), float(p["y"])) for p in soffit["polygon"]]
            if (
                layer != "A-CENEFA"
                or not _same_points(_points(entity), want)
                or not entity.is_closed
            ):
                errors.append(f"cenefa {entity_id}: geometría o capa distinta")
        elif kind == "equipment":
            eq = collections["equipment"][entity_id]
            block = eq["footprint"]
            name = block_name(float(block["w"]), float(block["d"]))
            ok = (
                layer == "E-EQUIPO"
                and entity.dxf.name == name
                and _close(entity.dxf.insert.x, float(eq["position"]["x"]))
                and _close(entity.dxf.insert.y, float(eq["position"]["y"]))
                and _close(float(entity.dxf.rotation), float(eq["rotation"]))
            )
            if not ok:
                errors.append(f"equipo {entity_id}: bloque, posición o capa distintos")
        elif kind == "dimension":
            dim = collections["dimensions"][entity_id]
            want_len = dimension_length(collections, dim)
            if layer != "A-COTA" or not _close(float(entity.get_measurement()), want_len):
                errors.append(f"cota {entity_id}: medida o capa distinta")
        elif kind == "note":
            note = collections["notes"][entity_id]
            ok = (
                layer == "A-TEXTO"
                and entity.dxf.text == note["text"]
                and _close(entity.dxf.insert.x, float(note["position"]["x"]))
                and _close(entity.dxf.insert.y, float(note["position"]["y"]))
            )
            if not ok:
                errors.append(f"nota {entity_id}: texto o posición distintos")
    return errors


def _points(entity: Any) -> list[tuple[float, float]]:
    return (
        [(float(x), float(y)) for x, y, *_ in entity.get_points("xyb")]
        if entity.dxftype() == "LWPOLYLINE"
        else []
    )
