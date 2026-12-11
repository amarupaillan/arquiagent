"""Planta de prueba del spike S1 (W06), construida desde la especificación de W04.

ATENCIÓN: esto NO es el resultado de W04. W04 (Sculta) no existe todavía en el repo y
nada de aquí está integrado con Sculta. Solo tomamos de `raven/BRIEFS.md` la lista de
elementos: 4 muros, 1 puerta, 1 ventana, cielo a 2650 mm, 1 cenefa y 4 equipos como cajas.
Las coordenadas, medidas y nombres de este archivo son de S1 y se escogieron aquí.

Salida: una lista de pasos JSON para `cadcraft-cli mcp` (herramientas `execute`,
`command_line`, `save`, etc.) más la lista de entidades esperadas, en mm y en las
capas de D17 (docs/DECISIONS.md). Los pasos pueden referenciar handles devueltos
antes con "$ref:<etiqueta>".

Uso: `uv run python plant_w04_spec.py` imprime los pasos en JSON.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

# Capas de exportación (D17). Color ACI de referencia.
LAYERS: dict[str, int] = {
    "A-MURO": 7,
    "A-MURO-DEMOLER": 1,
    "A-MURO-NUEVO": 3,
    "A-VANO": 4,
    "A-CENEFA": 6,
    "E-EQUIPO": 5,
    "A-COTA": 2,
    "A-TEXTO": 7,
    "A-RECINTO": 8,
}

WALL_T_MM = 150.0
ROOM_W_MM = 4000.0
ROOM_H_MM = 3000.0
SKY_MM = 2650.0
DOOR_X = (1500.0, 2400.0)  # hueco en el muro sur (marcador en A-VANO)
WINDOW_Y = (1000.0, 2200.0)  # hueco en el muro este (marcador en A-VANO)
CORNICE = ((1000.0, 1000.0), (3000.0, 1600.0))  # cenefa (rectángulo en A-CENEFA)
EQUIPMENT_POINTS = {
    "E01": (300.0, 400.0),
    "E02": (1100.0, 400.0),
    "E03": (2600.0, 400.0),
    "E04": (3200.0, 400.0),
}
EQUIPMENT_BLOCK = "EQ_CAJA_600"
EQUIPMENT_SIZE_MM = 600.0
ATTR_TAG = "EQ_ID"
MM_INSUNITS = 4  # $INSUNITS: 4 = milímetros

ORIGIN_NOTE = "planta de prueba S1 desde la especificación de W04; no es el resultado de W04"


@dataclass(frozen=True)
class Step:
    """Un paso de la lista JSON para CADCraft."""

    tool: str
    arguments: dict[str, Any]
    label: str | None = None  # handle devuelto se guarda con esta etiqueta
    stable_id: str | None = None  # entidad de la planta; se escribe en XDATA (ver INFORME)
    note: str = ""


@dataclass(frozen=True)
class Expected:
    """Entidad que debe aparecer en el DXF escrito, con sus datos de comparación."""

    stable_id: str
    layer: str
    dxftype: str  # LWPOLYLINE | TEXT | DIMENSION | INSERT
    points: tuple[tuple[float, float], ...] = ()  # vértices (LWPOLYLINE) o insertion (INSERT, TEXT)
    text: str | None = None
    measurement_mm: float | None = None
    block: str | None = None
    attribs: dict[str, str] = field(default_factory=dict)
    area_mm2: float | None = None


def _rect_points(
    p1: tuple[float, float], p2: tuple[float, float]
) -> tuple[tuple[float, float], ...]:
    (x1, y1), (x2, y2) = p1, p2
    return ((x1, y1), (x2, y1), (x2, y2), (x1, y2))


def _exec(command: str, params: dict[str, Any]) -> dict[str, Any]:
    return {"command": command, "params": params}


def build_plant() -> tuple[list[Step], list[Expected]]:
    """Devuelve los pasos de dibujo y las entidades esperadas, en el mismo orden."""
    steps: list[Step] = [
        Step("new_drawing", {"metric": True}, note="dibujo nuevo métrico"),
        Step("execute", _exec("units", {"insunits": MM_INSUNITS}), note="$INSUNITS = mm"),
    ]
    for name, color in LAYERS.items():
        steps.append(
            Step("execute", _exec("layer.new", {"name": name, "color": color}), note=f"capa {name}")
        )

    expected: list[Expected] = []
    half = WALL_T_MM
    walls = [
        ("wall-01", (0.0, ROOM_H_MM - half), (ROOM_W_MM, ROOM_H_MM)),  # norte
        ("wall-02", (0.0, 0.0), (ROOM_W_MM, half)),  # sur
        ("wall-03", (ROOM_W_MM - half, half), (ROOM_W_MM, ROOM_H_MM - half)),  # este
        ("wall-04", (0.0, half), (half, ROOM_H_MM - half)),  # oeste
    ]
    steps.append(
        Step("execute", _exec("layer.set", {"name": "A-MURO", "on": True}), note="capa de muros")
    )
    steps.append(Step("execute", _exec("layer.current", {"name": "A-MURO"}), note="capa actual"))
    for sid, p1, p2 in walls:
        steps.append(
            Step(
                "execute",
                _exec("rectang", {"p1": list(p1), "p2": list(p2)}),
                label=sid,
                stable_id=sid,
                note=f"muro {sid}",
            )
        )
        expected.append(Expected(sid, "A-MURO", "LWPOLYLINE", _rect_points(p1, p2)))

    openings = [
        ("opening-door-01", (DOOR_X[0], 0.0), (DOOR_X[1], half)),
        ("opening-window-01", (ROOM_W_MM - half, WINDOW_Y[0]), (ROOM_W_MM, WINDOW_Y[1])),
    ]
    steps.append(Step("execute", _exec("layer.current", {"name": "A-VANO"}), note="capa actual"))
    for sid, p1, p2 in openings:
        steps.append(
            Step(
                "execute",
                _exec("rectang", {"p1": list(p1), "p2": list(p2)}),
                label=sid,
                stable_id=sid,
            )
        )
        expected.append(Expected(sid, "A-VANO", "LWPOLYLINE", _rect_points(p1, p2)))

    steps.append(Step("execute", _exec("layer.current", {"name": "A-CENEFA"})))
    c1, c2 = CORNICE
    steps.append(
        Step(
            "execute",
            _exec("rectang", {"p1": list(c1), "p2": list(c2)}),
            label="soffit-01",
            stable_id="soffit-01",
        )
    )
    expected.append(Expected("soffit-01", "A-CENEFA", "LWPOLYLINE", _rect_points(c1, c2)))

    steps.append(Step("execute", _exec("layer.current", {"name": "A-RECINTO"})))
    r1, r2 = (half, half), (ROOM_W_MM - half, ROOM_H_MM - half)
    steps.append(
        Step(
            "execute",
            _exec("rectang", {"p1": list(r1), "p2": list(r2)}),
            label="room-01",
            stable_id="room-01",
        )
    )
    expected.append(
        Expected(
            "room-01",
            "A-RECINTO",
            "LWPOLYLINE",
            _rect_points(r1, r2),
            area_mm2=(r2[0] - r1[0]) * (r2[1] - r1[1]),
        )
    )

    # Bloque de equipo: rectángulo + ATTDEF en el origen; luego se crea el bloque y se borran
    # los originales (keep=delete). Las inserciones usan los atributos EQ_ID.
    steps.append(Step("execute", _exec("layer.current", {"name": "E-EQUIPO"})))
    s = EQUIPMENT_SIZE_MM
    steps.append(
        Step("execute", _exec("rectang", {"p1": [0.0, 0.0], "p2": [s, s]}), label="def-rect")
    )
    steps.append(
        Step(
            "execute",
            _exec(
                "attdef",
                {
                    "tag": ATTR_TAG,
                    "prompt": "ID de equipo",
                    "default": "",
                    "at": [s / 2, s / 2],
                    "height": 60,
                },
            ),
            label="def-attdef",
        )
    )
    steps.append(
        Step(
            "execute",
            _exec(
                "block",
                {
                    "name": EQUIPMENT_BLOCK,
                    "base": [0.0, 0.0],
                    "handles": ["$ref:def-rect", "$ref:def-attdef"],
                    "keep": "delete",
                },
            ),
            note="definición del bloque de equipo",
        )
    )
    for eq, (x, y) in EQUIPMENT_POINTS.items():
        sid = f"equipment-{eq}"
        steps.append(
            Step(
                "execute",
                _exec("insert", {"name": EQUIPMENT_BLOCK, "at": [x, y], "attribs": {ATTR_TAG: eq}}),
                label=sid,
                stable_id=sid,
            )
        )
        expected.append(
            Expected(
                sid, "E-EQUIPO", "INSERT", ((x, y),), block=EQUIPMENT_BLOCK, attribs={ATTR_TAG: eq}
            )
        )

    steps.append(Step("execute", _exec("layer.current", {"name": "A-COTA"})))
    dims = [
        ("dim-01", (0.0, 0.0), (ROOM_W_MM, 0.0), (ROOM_W_MM / 2, -400.0), None, ROOM_W_MM),
        ("dim-02", (0.0, 0.0), (0.0, ROOM_H_MM), (-400.0, ROOM_H_MM / 2), 90.0, ROOM_H_MM),
        (
            "dim-03",
            (DOOR_X[0], 0.0),
            (DOOR_X[1], 0.0),
            ((DOOR_X[0] + DOOR_X[1]) / 2, -200.0),
            None,
            DOOR_X[1] - DOOR_X[0],
        ),
    ]
    for sid, p1, p2, at, rot, measure in dims:
        params: dict[str, Any] = {"p1": list(p1), "p2": list(p2), "at": list(at)}
        if rot is not None:
            params["rotation"] = rot
        steps.append(Step("execute", _exec("dimlinear", params), label=sid, stable_id=sid))
        expected.append(Expected(sid, "A-COTA", "DIMENSION", measurement_mm=measure))

    steps.append(Step("execute", _exec("layer.current", {"name": "A-TEXTO"})))
    texts = [
        ("text-sky-01", (2000.0, 1900.0), f"CIELO {SKY_MM:.0f} MM"),
        ("text-title-01", (0.0, ROOM_H_MM + 300.0), "PLANTA DE PRUEBA S1 (ESPEC. W04)"),
    ]
    for sid, at, txt in texts:
        steps.append(
            Step(
                "execute",
                _exec("text", {"at": list(at), "text": txt, "height": 150}),
                label=sid,
                stable_id=sid,
            )
        )
        expected.append(Expected(sid, "A-TEXTO", "TEXT", (at,), text=txt))

    return steps, expected


def steps_as_json(steps: list[Step]) -> list[dict[str, Any]]:
    """Serializa pasos sin los campos internos del spike (solo lo que enviamos a CADCraft)."""
    out: list[dict[str, Any]] = []
    for st in steps:
        out.append(
            {
                "tool": st.tool,
                "arguments": st.arguments,
                "label": st.label,
                "stable_id": st.stable_id,
                "note": st.note,
            }
        )
    return out


def main() -> None:
    steps, expected = build_plant()
    print(
        json.dumps(
            {"note": ORIGIN_NOTE, "steps": steps_as_json(steps), "expected": len(expected)},
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
