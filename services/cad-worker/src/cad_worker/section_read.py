"""Lee las alturas de un corte dibujado en DXF: `python -I -m cad_worker.section_read`.

Por la entrada llega el archivo y por la salida, en JSON, las cotas verticales que parten del piso
(en mm, y si están a la izquierda, al medio o a la derecha), si hay una línea de cielo horizontal de
lado a lado y si hay alguna curva. No decide la forma del cielo ni inventa alturas: eso lo ve
`apps/web/lib/section/proposal.ts`, y lo que falte se pregunta. Sin IA.
"""

from __future__ import annotations

import io
import json
import re
import sys
from typing import Any

from cad_worker.ezdxf_api import ezdxf

MAX_BYTES = 5 * 1024 * 1024
MAX_ENTITIES = 20_000
# Unidades de `$INSUNITS` a mm.
UNIT_MM = {1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0}
# Las alturas de cielo que acepta el plano (`LIMITS.ceilingHeightMm`).
CEILING_MM = (1500.0, 15000.0)
WRITTEN = re.compile(r"^\s*(?:h\s*=\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*$", re.IGNORECASE)


class Refused(Exception):
    """Lo que se le puede decir a la persona."""


def _open(data: bytes) -> Any:
    from ezdxf import recover

    try:
        doc, _ = recover.read(io.BytesIO(data))
    except (ezdxf.DXFError, OSError, ValueError, KeyError, AttributeError) as exc:
        raise Refused("No pude abrir ese DXF: está dañado o incompleto.") from exc
    return doc


def _millimetres(value: float, unit: str | None, drawing_unit: float | None) -> float | None:
    """`unit` es la escrita en la cota. Sin ella ni la del dibujo, solo si cabe de una forma."""
    if unit:
        return value * {"mm": 1.0, "cm": 10.0, "m": 1000.0}[unit.lower()]
    if drawing_unit:
        return value * drawing_unit
    fits = [value * f for f in (1.0, 10.0, 1000.0) if CEILING_MM[0] <= value * f <= CEILING_MM[1]]
    return fits[0] if len(fits) == 1 else None


def _vertical_dimension(entity: Any) -> tuple[float, float, float] | None:
    """(x, y de abajo, y de arriba) de una cota vertical, en unidades del dibujo."""
    kind = entity.dimtype & 7
    if kind not in (0, 1):
        return None
    a, b = entity.dxf.defpoint2, entity.dxf.defpoint3
    if kind == 0 and abs(entity.dxf.get("angle", 0.0) % 180 - 90) > 0.5:
        return None
    if kind == 1 and abs(a.x - b.x) > abs(a.y - b.y) * 0.01:
        return None
    low, high = sorted((a, b), key=lambda p: p.y)
    if high.y - low.y <= 0:
        return None
    return float(high.x), float(low.y), float(high.y)


def _segments(msp: Any) -> tuple[list[tuple[Any, Any]], list[float]]:
    """Los trazos rectos del dibujo y la altura (y) de cada curva."""
    straight: list[tuple[Any, Any]] = []
    curves: list[float] = []
    for entity in msp:
        kind = entity.dxftype()
        if kind == "LINE":
            straight.append((entity.dxf.start, entity.dxf.end))
        elif kind == "LWPOLYLINE":
            for part in entity.virtual_entities():
                if part.dxftype() == "LINE":
                    straight.append((part.dxf.start, part.dxf.end))
                else:
                    curves.append(float(part.dxf.center.y + part.dxf.radius))
        elif kind == "ARC":
            curves.append(float(entity.dxf.center.y + entity.dxf.radius))
    return straight, curves


def read(data: bytes) -> dict[str, Any]:
    if len(data) > MAX_BYTES:
        raise Refused("Ese archivo pesa más de 5 MB. Exporte solo el corte.")
    doc = _open(data)
    msp = doc.modelspace()
    if len(msp) > MAX_ENTITIES:
        raise Refused("Ese dibujo trae demasiado. Exporte solo el corte.")
    drawing_unit = UNIT_MM.get(int(doc.header.get("$INSUNITS", 0) or 0))
    straight, curves = _segments(msp)
    xs = [float(p.x) for segment in straight for p in segment]
    if not xs:
        raise Refused("En ese archivo no encontré las líneas del corte.")
    left, width = min(xs), max(xs) - min(xs)
    found = [(e, v) for e in msp.query("DIMENSION") if (v := _vertical_dimension(e))]
    heights: list[dict[str, Any]] = []
    unreadable: list[str] = []
    floor = min((low for _, (_, low, _) in found), default=0.0)
    tallest = max((high - floor for _, (_, _, high) in found), default=0.0)
    flat = False
    for entity, (x, low, high) in found:
        if low - floor > tallest * 0.01:
            continue  # no parte del piso: un alféizar, lo que baja una cenefa
        text = str(entity.dxf.get("text", "") or "").strip()
        # Manda lo que se lee en la cota, que puede no estar en las unidades del dibujo.
        if text in ("", "<>"):
            factor = abs(float(entity.override().get("dimlfac", 1.0) or 1.0))
            value = (high - low) * factor
            mm = _millimetres(value, None, drawing_unit if factor == 1.0 else None)
        elif written := WRITTEN.match(text):
            value = float(written[1].replace(",", "."))
            mm = _millimetres(value, written[2], None)
        else:
            unreadable.append(text[:40])
            continue
        if mm is None or not CEILING_MM[0] <= mm <= CEILING_MM[1]:
            continue
        share = (x - left) / width if width > 0 else 0.5
        at = "left" if share < 0.2 else "right" if share > 0.8 else "middle"
        cota = text if text not in ("", "<>") else f"{round(value, 2):g}".replace(".", ",")
        heights.append({"at": at, "mm": round(mm), "cota": cota})
        # ¿Hay una línea horizontal a esa altura que cruce casi todo el corte?
        flat = flat or any(
            abs(a.y - high) <= (high - low) * 0.005
            and abs(b.y - high) <= (high - low) * 0.005
            and abs(b.x - a.x) >= width * 0.8
            for a, b in straight
        )
    return {
        "heights": heights,
        "flat": flat,
        "curved": any(top > floor + tallest * 0.6 for top in curves) if found else False,
        "unreadable": unreadable,
    }


def main() -> int:
    try:
        answer = read(sys.stdin.buffer.read(MAX_BYTES + 1))
    except Refused as refused:
        print(json.dumps({"error": str(refused)}))
        return 2
    print(json.dumps(answer))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
