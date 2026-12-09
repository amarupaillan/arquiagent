"""Datos y utilidades compartidas por las pruebas (planta de prueba, conexión)."""

from __future__ import annotations

from typing import Any

import psycopg
from cad_worker.model import check_doc
from psycopg.rows import dict_row


def connect(url: str) -> psycopg.Connection[dict[str, Any]]:
    return psycopg.connect(url, autocommit=True, row_factory=dict_row)


def plant_doc() -> dict[str, Any]:
    """Planta de prueba pequeña con todas las entidades exportables."""
    doc: dict[str, Any] = {
        "walls": {
            "w1": {
                "id": "w1",
                "a": {"x": 0, "y": 0},
                "b": {"x": 4000, "y": 0},
                "thickness": 150,
                "kind": "existing",
            },
            "w2": {
                "id": "w2",
                "a": {"x": 4000, "y": 0},
                "b": {"x": 4000, "y": 3000},
                "thickness": 100,
                "kind": "new",
            },
            "w3": {
                "id": "w3",
                "a": {"x": 4000, "y": 3000},
                "b": {"x": 0, "y": 3000},
                "thickness": 120,
                "kind": "demolish",
                "height": 2650,
            },
        },
        "openings": {
            "o1": {
                "id": "o1",
                "wall_id": "w1",
                "offset": 1000,
                "width": 900,
                "type": "door",
                "swing": "left",
            },
            "o2": {
                "id": "o2",
                "wall_id": "w3",
                "offset": 500,
                "width": 1200,
                "type": "window",
                "sill": 900,
                "head": 2100,
            },
        },
        "soffits": {
            "s1": {
                "id": "s1",
                "polygon": [
                    {"x": 0, "y": 0},
                    {"x": 1500, "y": 0},
                    {"x": 1500, "y": 800},
                    {"x": 0, "y": 800},
                ],
                "drop": 300,
                "depth": 400,
            },
        },
        "equipment": {
            "e1": {
                "id": "e1",
                "label": "Horno",
                "footprint": {"w": 600, "d": 700},
                "position": {"x": 2000, "y": 1000},
                "rotation": 90,
                "provisional": True,
            },
            "e2": {
                "id": "e2",
                "catalog_id": "11111111-1111-4111-8111-111111111111",
                "label": "Campana",
                "footprint": {"w": 1200, "d": 900},
                "position": {"x": 800, "y": 2200},
                "rotation": 0.5,
                "provisional": False,
            },
        },
        "dimensions": {
            "d1": {
                "id": "d1",
                "from_ref": {"kind": "wall_end", "wall_id": "w1", "end": "a"},
                "to_ref": {"kind": "wall_end", "wall_id": "w2", "end": "b"},
                "offset": 400,
            },
            "d2": {
                "id": "d2",
                "from_ref": {"kind": "opening_edge", "opening_id": "o1", "edge": "start"},
                "to_ref": {"kind": "equipment", "equipment_id": "e1"},
                "offset": -250,
                "value_override": 1234,
            },
        },
        "notes": {
            "n1": {
                "id": "n1",
                "position": {"x": 100, "y": 2500},
                "text": "Cielo a 2650 mm",
                "stroke_ids": [],
            },
        },
        "underlays": {},
    }
    check_doc(doc)
    return doc
