"""Lee las alturas de un corte dibujado en DXF: `python -I -m cad_worker.section_read`.

Por la entrada llega el archivo y por la salida, en JSON, las cotas verticales que parten del piso
(en mm, y si están a la izquierda, al medio o a la derecha), las líneas rectas que cruzan el corte
de lado a lado y si hay alguna curva. No decide la forma del cielo ni inventa alturas: eso lo ve
`apps/web/lib/section/proposal.ts`, y lo que falte se pregunta. Sin IA.

El archivo es entrada no confiable: se analiza en el subproceso acotado de `pdf_import`.
"""

from __future__ import annotations

import io
import json
import re
import signal
import sys
from pathlib import Path
from typing import Any

from cad_worker.ezdxf_api import ezdxf
from cad_worker.pdf_import.sandbox import run_sandboxed

MAX_BYTES = 5 * 1024 * 1024
MAX_ENTITIES = 20_000
MAX_LINES = 500
TIMEOUT_S = 20.0
MEMORY_BYTES = 1024 * 1024 * 1024
# Unidades de `$INSUNITS` a mm.
UNIT_MM = {1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0}
# Las alturas de cielo que acepta el plano (`LIMITS.ceilingHeightMm`).
CEILING_MM = (1500.0, 15000.0)
WRITTEN = re.compile(r"^\s*(?:h\s*=\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?\s*$", re.IGNORECASE)


# Códigos de formato de AutoCAD en un texto: "\A1;2,40", "{\H0.8x;2,40}".
FORMAT = re.compile(r"\\[A-Za-z][^;\\{}]*;|[{}]")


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
    for entity, (x, low, high) in found:
        if low - floor > tallest * 0.01:
            continue  # no parte del piso: un alféizar, lo que baja una cenefa
        text = FORMAT.sub("", str(entity.dxf.get("text", "") or "")).strip()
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
        heights.append({"at": at, "mm": round(mm), "cota": cota, "drawn": high - floor})
    # Lo que cruza casi todo el corte, con su altura en cada extremo (sin el piso).
    lines = []
    for segment in straight:
        a, b = sorted(segment, key=lambda p: p.x)
        ends = [float(a.y) - floor, float(b.y) - floor]
        if b.x - a.x >= width * 0.8 and max(ends) > tallest * 0.1:
            lines.append(ends)
    return {
        "heights": heights,
        "lines": lines[:MAX_LINES],
        "curved": any(top > floor + tallest * 0.6 for top in curves) if found else False,
        "unreadable": unreadable,
    }


def child() -> int:
    """Lo que corre dentro del subproceso acotado."""
    try:
        answer = read(sys.stdin.buffer.read(MAX_BYTES + 1))
    except Refused as refused:
        print(json.dumps({"ok": False, "error": str(refused)}))
        return 2
    except (ValueError, ArithmeticError):
        print(json.dumps({"ok": False, "error": "Ese DXF trae datos que no pude leer."}))
        return 2
    print(json.dumps(answer, allow_nan=False))
    return 0


def main() -> int:
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    data = sys.stdin.buffer.read(MAX_BYTES + 1)
    try:
        out = run_sandboxed(
            Path(__file__).with_name("section_child.py"),
            data,
            timeout_s=TIMEOUT_S,
            memory_bytes=MEMORY_BYTES,
            max_output_bytes=256 * 1024,
        )
        code = 0
    except ValueError as exc:
        reason = str(exc)
        # Los motivos del subproceso son técnicos: la persona necesita saber qué hacer.
        if reason.startswith("la importación del PDF"):
            reason = "No pude leer ese corte: es muy grande o está dañado. Exporte solo el corte."
        out, code = json.dumps({"error": reason}).encode("utf-8"), 2
    sys.stdout.buffer.write(out)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
