"""Reimportación de un DXF exportado por `EzdxfExporter`: reconstruye las colecciones del plano
desde el XDATA `ARQUIAGENT` de cada entidad (ID estable + JSON completo)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from cad_worker.dxf_export import APPID
from cad_worker.ezdxf_api import ezdxf
from cad_worker.model import COLLECTIONS, ENTITY_KIND

KIND_TO_COLLECTION: dict[str, str] = {kind: name for name, kind in ENTITY_KIND.items()}


class DxfReadError(ValueError):
    """El DXF no tiene el XDATA del plano o está incompleto."""


def xdata_text(entity: Any) -> str | None:
    if not entity.has_xdata(APPID):
        return None
    return "".join(str(tag.value) for tag in entity.get_xdata(APPID) if tag.code == 1000)


def collections_from_drawing(drawing: Any) -> dict[str, dict[str, dict[str, Any]]]:
    result: dict[str, dict[str, dict[str, Any]]] = {name: {} for name in COLLECTIONS}
    for entity in drawing.modelspace():
        text = xdata_text(entity)
        if text is None:
            continue
        try:
            payload = json.loads(text)
            kind = payload["k"]
            entity_id = payload["id"]
            body = payload["d"]
        except (ValueError, KeyError, TypeError) as exc:
            raise DxfReadError(f"XDATA {APPID} ilegible en {entity.dxftype()}") from exc
        collection = KIND_TO_COLLECTION.get(kind)
        if collection is None:
            raise DxfReadError(f"tipo de entidad desconocido en XDATA: {kind}")
        if entity_id in result[collection]:
            raise DxfReadError(f"id duplicado en el DXF: {entity_id}")
        result[collection][entity_id] = {"id": entity_id, **body}
    return result


def read_collections(path: Path) -> dict[str, dict[str, dict[str, Any]]]:
    try:
        drawing = ezdxf.readfile(path)
    except ezdxf.DXFError as exc:
        raise DxfReadError(f"no se pudo leer el DXF: {exc}") from exc
    return collections_from_drawing(drawing)
