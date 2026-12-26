"""La ficha de equipos que viene dibujada en la misma hoja, al lado de la planta.

Un cuadro son textos en filas y columnas. Se ubica por su columna de códigos y se lee con las mismas
reglas que un listado aparte: así una marca o una cantidad se entienden igual en los dos."""

from __future__ import annotations

from collections.abc import Sequence
from statistics import median
from typing import Any

from shapely.geometry import Polygon

from cad_worker.plan_import.code_list import Cell, Row, code_names
from cad_worker.plan_import.codes import code_text
from cad_worker.plan_import.model import Label, Refused
from cad_worker.plan_import.names import code_of, tidy

MIN_ROWS = 3
ROW_GAP = 5.0  # altos de fila que puede haber entre dos filas seguidas
COLUMN_GAP = 45.0  # altos de letra entre dos columnas del mismo cuadro


def find_sheet(labels: Sequence[Label], plan: Polygon) -> dict[str, Any] | None:
    """El cuadro con más códigos, o None. Solo lo que está afuera de la planta y derecho."""
    x0, y0, x1, y1 = plan.bounds
    outside = [
        t for t in labels if abs(t.angle) < 1 and not (x0 <= t.at[0] <= x1 and y0 <= t.at[1] <= y1)
    ]
    best: dict[str, Any] | None = None
    for column in _code_columns(outside):
        try:
            found = code_names([_rows(column, outside)])
        except Refused:
            continue
        if _size(found) >= MIN_ROWS and (best is None or _size(found) > _size(best)):
            best = found
    if best is not None:
        # En la lámina casi todo va en mayúsculas; los demás nombres del plano, no.
        for part in [best, *best["columns"]]:
            for item in part["items"]:
                item["name"] = tidy(item["name"])
    return best


def _size(found: dict[str, Any]) -> int:
    """Cuántos códigos con nombre trae. Uno o dos son un título o una nota."""
    return max(len(part["items"]) for part in [found, *found["columns"]])


def _code_columns(labels: Sequence[Label]) -> list[list[Label]]:
    """Códigos uno bajo otro, del mismo tamaño y a distancias parecidas."""
    codes = sorted(
        (t for t in labels if code_text(t.text) or code_of(t.text)),
        key=lambda t: (t.at[1], t.at[0]),
    )
    columns: list[list[Label]] = []
    for code in codes:
        home = next(
            (
                c
                for c in columns
                if abs(c[-1].at[0] - code.at[0]) <= 2.5 * code.size
                and abs(c[-1].size - code.size) <= 0.15 * code.size
                and 0.8 * code.size < code.at[1] - c[-1].at[1] <= 6 * ROW_GAP * code.size
            ),
            None,
        )
        if home is None:
            columns.append([code])
        else:
            home.append(code)
    out: list[list[Label]] = []
    for column in columns:
        out += _runs(column)
    return out


def _runs(column: list[Label]) -> list[list[Label]]:
    """Las corridas de filas parejas: un salto grande es otro cuadro."""
    if len(column) < MIN_ROWS:
        return []
    steps = [b.at[1] - a.at[1] for a, b in zip(column, column[1:], strict=False)]
    usual = median(steps)
    runs = [[column[0]]]
    for step, label in zip(steps, column[1:], strict=True):
        if step > ROW_GAP * usual:
            runs.append([])
        runs[-1].append(label)
    return [run for run in runs if len(run) >= MIN_ROWS]


def _rows(column: Sequence[Label], labels: Sequence[Label]) -> list[Row]:
    """Las filas del cuadro, con la de títulos si la hay."""
    size = median(t.size for t in column)
    step = median(b.at[1] - a.at[1] for a, b in zip(column, column[1:], strict=False))
    left = min(t.at[0] - t.width / 2 for t in column) - 2 * size
    top = column[0].at[1] - 4 * step
    near = [
        t for t in labels if t.at[0] >= left and top <= t.at[1] <= column[-1].at[1] + 0.5 * step
    ]
    lines: list[list[Label]] = []
    for label in sorted(near, key=lambda t: t.at[1]):
        if lines and abs(lines[-1][0].at[1] - label.at[1]) <= 0.7 * size:
            lines[-1].append(label)
        else:
            lines.append([label])
    lined = [
        sorted(
            (Cell(t.at[0] - t.width / 2, t.at[0] + t.width / 2, t.text) for t in line),
            key=lambda c: c.lo,
        )
        for line in lines
    ]
    # Hasta dónde llega el cuadro lo dice su fila más completa: otra puede tener celdas vacías.
    right = left
    for row in lined:
        end = left
        for cell in row:
            if cell.lo - end > COLUMN_GAP * size:
                break
            end = max(end, cell.hi)
        right = max(right, end)
    return [kept for row in lined if (kept := [c for c in row if c.lo <= right])]
