"""La ficha de equipos que viene dibujada en la misma hoja, al lado de la planta.

Un cuadro son textos en filas y columnas. Se ubica por su columna de códigos y se lee con las mismas
reglas que un listado aparte: así una marca o una cantidad se entienden igual en los dos."""

from __future__ import annotations

import re
from collections.abc import Sequence
from statistics import median
from typing import Any

from shapely.geometry import Polygon

from cad_worker.plan_import.code_list import Cell, Row, any_code, code_names
from cad_worker.plan_import.codes import code_text
from cad_worker.plan_import.model import Label, Refused
from cad_worker.plan_import.names import code_of, equipment_name, plain, tidy

MIN_ROWS = 3
ROW_GAP = 5.0  # altos de fila que puede haber entre dos filas seguidas
TITLE_GAP = 1.8  # desde aquí puede haber un título entre medio, y ser otro cuadro
COLUMN_GAP = 45.0  # altos de letra entre dos columnas del mismo cuadro

# Equipos de cocina que la planta no trae como dibujo reconocible, pero sí una ficha.
_MORE = re.compile(
    r"procesador|balanza|licuadora|juguera|grasera|trampa|hervidor|marmita|sarten|vacio|selladora"
    r"|cortadora|rebanadora|tostador|dispensador|abatidor|ablandador|filtro|mantenedor|calentador"
    r"|griferia|pre ?lavado|escabiladero|esterilizador|cutter|molino|picadora|laminadora|vaporera"
)
# "Enchufe para horno" es un punto eléctrico, y "Se agrega campana", una revisión.
_NOT_EQUIPMENT = re.compile(
    r"enchufe|puntos?\b|toma|circuito|arranque|desague|descarga|alimentacion|conexion|interruptor"
    r"|tablero|luminaria|canaliz|puertas?\b|ventanas?\b|vanos?\b|planos?\b|plantas?\b|laminas?\b"
    r"|detalles?\b|cortes?\b|elevacion|emplazamiento|ubicacion|instalacion|revision|emitid|segun"
    r"|se\b|cambi|agrega|modific|correc|elimin|incorpor|ajust|actualiz|para\b|muros?\b|pavimento"
)
_OTHER_TABLE = re.compile(
    r"fecha|rev(ision(es)?|\.)?$|laminas?$|escala$|contenido$|circuitos?$|tension|puertas?$"
    r"|ventanas?$|vanos?$|hojas?$|dintel|antepecho|cerradura|quincalleria|simbolo(gia)?$"
)
_SHEET_TITLE = re.compile(r"equip|marcas?$|modelos?$|artefactos?$")


def find_sheet(labels: Sequence[Label], plan: Polygon) -> dict[str, Any] | None:
    """El cuadro que nombra más equipos, o None. Solo lo que está afuera de la planta y derecho.

    En la lámina hay otros cuadros con números: revisiones, láminas, puertas, puntos eléctricos."""
    x0, y0, x1, y1 = plan.bounds
    outside = [
        t for t in labels if abs(t.angle) < 1 and not (x0 <= t.at[0] <= x1 and y0 <= t.at[1] <= y1)
    ]
    inside = {code for t in labels if t not in outside and (code := any_code(t.text))}
    best: dict[str, Any] | None = None
    most = (0, 0.0, 0)
    for column in _code_columns(outside):
        try:
            rows = _rows(column, outside)
            found = code_names([rows])
        except Refused:
            continue
        score = _evidence(found, _titles(rows), inside)
        if score > most:
            best, most = found, score
    if best is not None:
        # En la lámina casi todo va en mayúsculas; los demás nombres del plano, no.
        for part in [best, *best["columns"]]:
            for item in part["items"]:
                item["name"] = tidy(item["name"])
    return best


def _is_equipment(name: str) -> bool:
    words = plain(name)
    return not _NOT_EQUIPMENT.match(words) and bool(equipment_name(name) or _MORE.search(words))


def _titles(rows: Sequence[Row]) -> list[str]:
    """La fila que está justo encima del primer código."""
    at = next((i for i, row in enumerate(rows) if any(any_code(c.text) for c in row)), 0)
    return [plain(cell.text) for cell in rows[at - 1]] if at else []


def _evidence(
    found: dict[str, Any], titles: Sequence[str], inside: set[str]
) -> tuple[int, float, int]:
    """Cuántos equipos reconoce, qué parte del cuadro son y cuántos códigos están en la planta."""
    nothing = (0, 0.0, 0)
    if any(_OTHER_TABLE.match(title) for title in titles):
        return nothing
    named = any(_SHEET_TITLE.match(title) for title in titles)
    best = nothing
    for part in [found, *found["columns"]]:
        items = part["items"]
        known = sum(_is_equipment(item["name"]) for item in items)
        # Sin un título que lo diga, la mitad tiene que ser equipos.
        if len(items) < MIN_ROWS or known < 2 or known < len(items) * (0.25 if named else 0.5):
            continue
        drawn = sum(item["code"] in inside for item in items)
        best = max(best, (known, known / len(items), drawn))
    return best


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
    out: list[list[Label]] = []
    # Entre dos cuadros seguidos caben un título y poco más: se prueba junto y separado, y gana el
    # que nombre más equipos.
    for gap in (ROW_GAP, TITLE_GAP):
        runs = [[column[0]]]
        for step, label in zip(steps, column[1:], strict=True):
            if step > gap * usual:
                runs.append([])
            runs[-1].append(label)
        out += [run for run in runs if len(run) >= MIN_ROWS and run not in out]
    return out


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
