"""Saca de un DWG o un DXF plano las vistas de un equipo, para usar una como su dibujo en planta.

Un fabricante suele poner en la misma hoja la planta, el frente y el costado. Aquí se separan por el
espacio que hay entre ellas, estén o no dentro de un marco; cuál es la planta lo dice la persona."""

from __future__ import annotations

import math
import os
import tempfile
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any

from cad_worker.equipment.dxf import open_dxf
from cad_worker.equipment.scene import TooMuch
from cad_worker.plan_import.dxf_source import read_document

Point = tuple[float, float]
Lines = list[tuple[Point, ...]]
Box = tuple[float, float, float, float]

# Dos trazos a menos de una o dos casillas son de la misma vista. La casilla, respecto de la hoja.
CELL = 0.005
# Un marco ocupa casi toda la hoja.
FRAME = 0.9
# Lo más chico que se toma por una vista, respecto de la más grande: el resto son marcas sueltas.
SMALLEST = 0.08
MAX_VIEWS = 12
MAX_LINES = 150_000
MAX_POINTS = 6_000
# Cuánto se puede apartar una curva al pasarla a tramos rectos, respecto del lado más largo.
DETAIL = 1 / 1500
# Lo que explica el dibujo y no es el equipo.
NOTES = "DIMENSION LEADER MULTILEADER"


def read_views(path: Path) -> dict[str, Any]:
    """`unit`: milímetros por unidad, o null si el archivo no lo dice. Cada vista va con el origen
    en su centro y Y hacia abajo, en unidades del archivo."""
    doc = open_dxf(path) if path.suffix.lower() == ".dxf" else _open_dwg(path)
    space = doc.modelspace()
    for entity in list(space.query(f"{NOTES} INSERT")):
        # `ezdwg` deja cada cota como un bloque "*D1".
        if entity.dxftype() != "INSERT" or str(entity.dxf.name).upper().startswith("*D"):
            space.delete_entity(entity)
    drawing = read_document(doc)
    lines: Lines = list(dict.fromkeys(path for path in drawing.trace if len(path) > 1))
    if len(lines) > MAX_LINES:
        raise TooMuch
    if not lines:
        return {"unit": drawing.unit_mm, "views": []}
    found = _split(lines)
    biggest = max(_long(_box(view)) for view in found[1:] or found)
    kept = [view for view in found if _long(_box(view)) >= max(SMALLEST * biggest, 1e-9)]
    views = [_view(view) for view in kept[:MAX_VIEWS]]
    return {"unit": drawing.unit_mm, "views": [view for view in views if view]}


def _open_dwg(path: Path) -> Any:
    os.environ["TMPDIR"] = tempfile.tempdir = str(path.parent)
    import ezdwg

    converted = path.with_name(f"{path.stem}.convertido.dxf")
    try:
        source = ezdwg.read(str(path))
        try:
            unit = int(source.insunits or 0)
        except (ValueError, KeyError):
            unit = 0
        ezdwg.to_dxf(source, str(converted), modelspace_only=True, explode_dimensions=False)
        doc = open_dxf(converted)
        doc.header["$INSUNITS"] = unit
        return doc
    finally:
        converted.unlink(missing_ok=True)


def _box(lines: Sequence[tuple[Point, ...]]) -> Box:
    xs = [x for line in lines for x, _ in line]
    ys = [y for line in lines for _, y in line]
    return min(xs), min(ys), max(xs), max(ys)


def _long(box: Box) -> float:
    return max(box[2] - box[0], box[3] - box[1])


@dataclass
class _Part:
    """Trazos que se tocan, o casi."""

    lines: Lines
    box: Box

    def join(self, other: _Part) -> None:
        self.lines += other.lines
        a, b = self.box, other.box
        self.box = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))


def _split(lines: Lines) -> list[Lines]:
    """Las vistas, de arriba hacia abajo. Si algo las encierra a todas puede ser el marco de la
    hoja, o el contorno de un equipo con sus partes adentro: va primero todo junto, y después lo de
    adentro."""
    if _long(_box(lines)) <= 0:
        return [lines]
    # Una marca perdida lejos agranda la hoja: la casilla sale de lo más grande que hay.
    parts = _touching(lines, CELL * _long(_box(lines)))
    cell = CELL * max(_long(part.box) for part in parts)
    parts = _touching(lines, cell)
    whole: list[Lines] = []
    while len(parts) > 1:
        biggest = max(_long(part.box) for part in parts)
        large = [part.box for part in parts if _long(part.box) >= SMALLEST * biggest]
        sheet = _box([((box[0], box[1]), (box[2], box[3])) for box in large])
        around = next((part for part in parts if _is_frame(part.box, sheet)), None)
        if around is None or len(large) < 2:
            break
        whole = whole or [
            [line for part in parts if _within(part.box, sheet) for line in part.lines]
        ]
        parts.remove(around)
    # Una esquina de dos rayas que separa una vista de las demás no es parte de ninguna.
    corners = [p for p in parts if len(p.lines) <= 2 and any(_holds(p, q) for q in parts)]
    parts = _joined([part for part in parts if part not in corners], cell)
    parts.sort(key=lambda part: (round(part.box[1] / (20 * cell)), part.box[0]))
    return whole + [part.lines for part in parts]


def _is_frame(box: Box, sheet: Box) -> bool:
    return all(box[k + 2] - box[k] >= FRAME * (sheet[k + 2] - sheet[k]) for k in (0, 1))


def _within(box: Box, sheet: Box) -> bool:
    return box[0] >= sheet[0] and box[1] >= sheet[1] and box[2] <= sheet[2] and box[3] <= sheet[3]


def _holds(one: _Part, other: _Part) -> bool:
    a, b = one.box, other.box
    inside = a[0] < b[0] and a[1] < b[1] and a[2] > b[2] and a[3] > b[3]
    return inside and len(other.lines) > len(one.lines)


def _touching(lines: Lines, cell: float) -> list[_Part]:
    owner = list(range(len(lines)))

    def top(i: int) -> int:
        while owner[i] != i:
            owner[i] = owner[owner[i]]
            i = owner[i]
        return i

    cells: dict[tuple[int, int], int] = {}
    for i, line in enumerate(lines):
        for at in _cells(line, cell):
            owner[top(cells.setdefault(at, i))] = top(i)
    for (x, y), i in cells.items():
        for near in ((x + 1, y), (x, y + 1), (x + 1, y + 1), (x + 1, y - 1)):
            if near in cells:
                owner[top(cells[near])] = top(i)
    groups: dict[int, Lines] = {}
    for i, line in enumerate(lines):
        groups.setdefault(top(i), []).append(line)
    return [_Part(group, _box(group)) for group in groups.values()]


def _cells(line: tuple[Point, ...], cell: float) -> Iterator[tuple[int, int]]:
    for (ax, ay), (bx, by) in pairwise(line):
        steps = int(max(abs(bx - ax), abs(by - ay)) / cell) + 1
        for i in range(steps + 1):
            t = i / steps
            yield math.floor((ax + (bx - ax) * t) / cell), math.floor((ay + (by - ay) * t) / cell)


def _joined(parts: list[_Part], near: float) -> list[_Part]:
    """Junta lo que está dentro o encima de otra parte: una perilla con el frente donde va."""
    parts = sorted(parts, key=lambda part: -_long(part.box))
    count = 0
    while count != len(parts):
        count = len(parts)
        kept: list[_Part] = []
        for part in parts:
            a = part.box
            host = next(
                (
                    one
                    for one in kept
                    if a[0] - near < one.box[2]
                    and a[2] + near > one.box[0]
                    and a[1] - near < one.box[3]
                    and a[3] + near > one.box[1]
                ),
                None,
            )
            if host is None:
                kept.append(part)
            else:
                host.join(part)
        parts = kept
    return parts


def _view(lines: Lines) -> dict[str, Any] | None:
    x0, y0, x1, y1 = _box(lines)
    x, y = (x0 + x1) / 2, (y0 + y1) / 2
    fine = DETAIL * max(x1 - x0, y1 - y0)
    # Con mucho detalle se simplifica más, y si ni así cabe, esa vista no sirve de símbolo.
    for times in (1, 3, 9):
        simple = [_simple(line, fine * times) for line in lines]
        if times > 1:
            simple = [line for line in simple if _long(_box([line])) > fine * times]
        if sum(len(line) for line in simple) <= MAX_POINTS:
            return {
                "w": x1 - x0,
                "d": y1 - y0,
                "lines": [[n for p in line for n in (p[0] - x, p[1] - y)] for line in simple],
            }
    return None


def _simple(line: tuple[Point, ...], far: float) -> tuple[Point, ...]:
    """Quita los puntos que casi no se apartan de la recta entre sus vecinos (Douglas-Peucker)."""
    keep = {0, len(line) - 1}
    todo = [(0, len(line) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        away, at = max((_away(line[i], line[a], line[b]), i) for i in range(a + 1, b))
        if away > far:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return tuple(line[i] for i in sorted(keep))


def _away(p: Point, a: Point, b: Point) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    size = dx * dx + dy * dy
    t = 0.0 if size == 0 else ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / size
    t = min(1.0, max(0.0, t))
    x, y = p[0] - a[0] - t * dx, p[1] - a[1] - t * dy
    return float((x * x + y * y) ** 0.5)
