"""Cuadro de instalaciones de un plano en PDF: hojas A4 apaisadas y, al final, las fuentes.

La app manda los textos ya escritos (apps/web/lib/services/export.ts); aquí solo se dibujan.
Lee un JSON por la entrada estándar y devuelve el PDF por la salida, igual que `quote_sheet`.
"""

from __future__ import annotations

import json
import sys
from typing import Any

from cad_worker.quote_sheet import (
    BODY,
    BOTTOM,
    LEFT,
    MAX_INPUT_BYTES,
    MAX_ROWS,
    SOFT,
    STRONG,
    Pages,
    QuoteError,
)

WIDTH, HEIGHT = 297.0, 210.0
NAME_X = 27.0
NAME_WIDE = 52.0
# Dónde empieza cada servicio, en mm, y cuánto queda libre antes del siguiente.
STARTS = (82.0, 121.0, 159.0, 188.0, 211.0, 238.0)
GAP = 3.0
DOUBT = "#9a4a00"
LINE = 3.8


def _header(pages: Pages, title: str, columns: list[str]) -> None:
    pages.text(LEFT, pages.y, title, size=12, font=STRONG)
    pages.y -= 7
    pages.text(LEFT, pages.y, "Cant.", size=8, color=SOFT)
    pages.text(NAME_X, pages.y, "Equipo", size=8, color=SOFT)
    for x, name in zip(STARTS, columns, strict=True):
        pages.text(x, pages.y, name, size=8, color=SOFT)
    pages.y -= 5
    pages.rule()
    pages.y -= 2


def _row(pages: Pages, row: dict[str, Any], title: str, columns: list[str]) -> None:
    """Cada columna se parte por su ancho y las líneas se dibujan juntas, aunque cambien de hoja."""
    ends = (*STARTS[1:], pages.right + GAP)
    stacks: list[tuple[float, list[tuple[str, float, Any, str]]]] = [
        (LEFT, [(row["quantity"], 9.5, BODY, "black")]),
        (
            NAME_X,
            [
                (line, size, font, color)
                for text, size, font, color in (
                    (row["name"], 9.0, STRONG, "black"),
                    (row["about"], 8.0, BODY, SOFT),
                    (row["note"], 8.0, BODY, DOUBT),
                )
                if text
                for line in pages.wrap(text, font, size, NAME_WIDE)
            ],
        ),
    ]
    for start, end, cell in zip(STARTS, ends, row["cells"], strict=True):
        color = "black" if cell["known"] else DOUBT
        lines = pages.wrap(cell["text"], BODY, 8.0, end - start - GAP)
        stacks.append((start, [(line, 8.0, BODY, color) for line in lines]))
    total = max(len(lines) for _, lines in stacks)
    # Una fila entera cabe casi siempre; la que no, sigue en la hoja siguiente.
    if pages.need(min(total, 20) * LINE + 2.4):
        _header(pages, f"{title} (sigue)", columns)
    for index in range(total):
        if pages.need(LINE):
            _header(pages, f"{title} (sigue)", columns)
        for x, stack in stacks:
            if index < len(stack):
                text, size, font, color = stack[index]
                pages.text(x, pages.y, text, size=size, font=font, color=color)
        pages.y -= LINE
    pages.y -= 1.2
    pages.rule(color="#e6e8eb")
    pages.y -= 1.2


def _paragraph(pages: Pages, text: str, *, size: float, font: Any = BODY, color: str) -> None:
    for line in pages.wrap(text, font, size, pages.right - LEFT):
        pages.need(size * 0.5)
        pages.text(LEFT, pages.y, line, size=size, font=font, color=color)
        pages.y -= size * 0.5


def render_services(payload: dict[str, Any]) -> bytes:
    title, columns, groups = payload["title"], payload["columns"], payload["groups"]
    if sum(len(group["rows"]) for group in groups) > MAX_ROWS:
        raise QuoteError("demasiadas líneas")
    pages = Pages(" · ".join(filter(None, (title["name"], title["about"]))), WIDTH, HEIGHT)
    if title["company"]:
        _paragraph(pages, title["company"], size=10, color=SOFT)
        pages.y -= 1
    _paragraph(
        pages, f"Cuadro de instalaciones · {title['name']}", size=16, font=STRONG, color="black"
    )
    _paragraph(pages, title["about"], size=9.5, color=SOFT)
    pages.y -= 2
    for index, note in enumerate(payload["notes"]):
        _paragraph(pages, note, size=9, color=SOFT if index else "black")
    pages.y -= 6
    for group in groups:
        if pages.y - 40 < BOTTOM:  # Un título nunca queda solo al pie.
            pages.new()
        _header(pages, group["title"], columns)
        for row in group["rows"]:
            _row(pages, row, group["title"], columns)
        pages.y -= 7
    if payload["sources"]:
        pages.need(26)
        _paragraph(pages, "De dónde sale cada dato", size=12, font=STRONG, color="black")
        for source in payload["sources"]:
            pages.need(12)
            pages.y -= 2
            _paragraph(pages, source["title"], size=9, font=STRONG, color="black")
            for line in source["lines"]:
                _paragraph(pages, line, size=7.5, color=SOFT)
    return pages.save(f"Cuadro de instalaciones {title['name']}")


def main() -> int:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        print("el cuadro es demasiado grande", file=sys.stderr)
        return 2
    try:
        data = render_services(json.loads(raw))
    except (ValueError, KeyError, TypeError) as exc:
        print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
