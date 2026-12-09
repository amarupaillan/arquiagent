"""Documento del plano (`plan-core`, fuente de verdad) leído desde `revision.doc`.

Solo lo que el worker necesita: validar la forma, resolver referencias de cotas y calcular la
geometría esperada de cada entidad. Las unidades son milímetros. El worker no modifica el plano.
"""

from __future__ import annotations

import math
from typing import Any

COLLECTIONS: tuple[str, ...] = (
    "walls",
    "openings",
    "soffits",
    "equipment",
    "dimensions",
    "notes",
    "underlays",
)
ENTITY_KIND: dict[str, str] = {
    "walls": "wall",
    "openings": "opening",
    "soffits": "soffit",
    "equipment": "equipment",
    "dimensions": "dimension",
    "notes": "note",
}
Point = tuple[float, float]


class DocError(ValueError):
    """El documento no cumple la forma del modelo semántico."""


def check_doc(doc: Any) -> dict[str, dict[str, Any]]:
    """Valida la forma mínima y devuelve las colecciones. Lanza `DocError`."""
    if not isinstance(doc, dict):
        raise DocError("el documento no es un objeto")
    for name in COLLECTIONS:
        if not isinstance(doc.get(name, {}), dict):
            raise DocError(f"la colección {name} no es un objeto")
    result: dict[str, dict[str, Any]] = {}
    for name in COLLECTIONS:
        collection: dict[str, Any] = doc.get(name, {})
        for key, entity in collection.items():
            if not isinstance(entity, dict) or entity.get("id") != key:
                raise DocError(f"{name}[{key}]: el id no coincide con la clave")
        result[name] = collection
    for eq_id, equipment in result["equipment"].items():
        if equipment["provisional"] != ("catalog_id" not in equipment):
            raise DocError(f"equipment[{eq_id}]: provisional no coincide con catalog_id")
    return result


def _pt(value: dict[str, Any]) -> Point:
    return (float(value["x"]), float(value["y"]))


def _unit_axis(wall: dict[str, Any]) -> tuple[Point, Point]:
    ax, ay = _pt(wall["a"])
    bx, by = _pt(wall["b"])
    length = math.hypot(bx - ax, by - ay)
    if length == 0:
        raise DocError(f"muro {wall['id']} de longitud cero")
    return (ax, ay), ((bx - ax) / length, (by - ay) / length)


def resolve_ref(collections: dict[str, dict[str, Any]], ref: dict[str, Any]) -> Point:
    kind = ref["kind"]
    if kind == "point":
        return _pt(ref["at"])
    if kind == "wall_end":
        wall = _lookup(collections, "walls", ref["wall_id"])
        return _pt(wall[ref["end"]])
    if kind == "opening_edge":
        opening = _lookup(collections, "openings", ref["opening_id"])
        wall = _lookup(collections, "walls", opening["wall_id"])
        (ax, ay), (ux, uy) = _unit_axis(wall)
        along = (
            opening["offset"] if ref["edge"] == "start" else opening["offset"] + opening["width"]
        )
        return (ax + ux * along, ay + uy * along)
    if kind == "equipment":
        return _pt(_lookup(collections, "equipment", ref["equipment_id"])["position"])
    raise DocError(f"referencia desconocida: {kind}")


def dimension_length(collections: dict[str, dict[str, Any]], dimension: dict[str, Any]) -> float:
    """Distancia real entre `from_ref` y `to_ref` (mm), sin `value_override`."""
    x1, y1 = resolve_ref(collections, dimension["from_ref"])
    x2, y2 = resolve_ref(collections, dimension["to_ref"])
    return math.hypot(x2 - x1, y2 - y1)


def opening_segment(
    collections: dict[str, dict[str, Any]], opening: dict[str, Any]
) -> tuple[Point, Point]:
    wall = _lookup(collections, "walls", opening["wall_id"])
    (ax, ay), (ux, uy) = _unit_axis(wall)
    start = opening["offset"]
    end = start + opening["width"]
    return (ax + ux * start, ay + uy * start), (ax + ux * end, ay + uy * end)


def _lookup(collections: dict[str, dict[str, Any]], name: str, entity_id: str) -> dict[str, Any]:
    entity: dict[str, Any] | None = collections[name].get(entity_id)
    if entity is None:
        raise DocError(f"no existe {name}[{entity_id}]")
    return entity
