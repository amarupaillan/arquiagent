"""Cotización de un plano en PDF: hojas A4 con los grupos, los subtotales y el total.

La app manda los textos y los montos ya escritos (apps/web/lib/quote/pdf.ts); aquí no se suma nada.
Lee un JSON por la entrada estándar y devuelve el PDF por la salida, igual que `plan_sheet`.
"""

from __future__ import annotations

import io
import json
import os
import sys
from pathlib import Path
from typing import Any

os.environ.setdefault("MPLBACKEND", "Agg")

from matplotlib import rcParams
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.figure import Figure
from matplotlib.font_manager import FontProperties

MAX_INPUT_BYTES = 4 * 1024 * 1024
MAX_ROWS = 5000
FONTS = Path(__file__).parent / "fonts"
BODY = FontProperties(fname=FONTS / "BarlowSemiCondensed-Medium.ttf")
STRONG = FontProperties(fname=FONTS / "Barlow-SemiBold.ttf")

# Papel y columnas, en mm. Los montos se alinean a la derecha en esa posición.
WIDTH, HEIGHT = 210.0, 297.0
LEFT, RIGHT, BOTTOM = 18.0, 192.0, 22.0
NAME_X = 30.0
UNIT_X = 162.0
NAME_WIDE = 104.0
POINT = 25.4 / 72
SOFT = "#55585e"


class QuoteError(ValueError):
    """La entrada no es una cotización que se pueda dibujar."""


class Pages:
    """Hojas que se llenan de arriba hacia abajo. `y` es el borde de arriba de lo que viene."""

    def __init__(self, foot: str, width: float = WIDTH, height: float = HEIGHT) -> None:
        self.foot = foot
        self.width, self.height = width, height
        self.right = width - LEFT
        self.figures: list[Figure] = []
        self.y = 0.0
        self.new()

    def new(self) -> None:
        figure = Figure(figsize=(self.width / 25.4, self.height / 25.4))
        self.canvas = FigureCanvasAgg(figure)
        self.figures.append(figure)
        self.y = self.height - LEFT

    def need(self, height: float) -> bool:
        """Pasa de hoja si no cabe. Devuelve si pasó."""
        if self.y - height >= BOTTOM:
            return False
        self.new()
        return True

    def wide(self, text: str, font: FontProperties, size: float) -> float:
        sized = font.copy()
        sized.set_size(size)
        renderer: Any = self.canvas.get_renderer()  # type: ignore[no-untyped-call]
        width, _, _ = renderer.get_text_width_height_descent(text, sized, ismath=False)
        return float(width) / self.figures[-1].dpi * 25.4

    def wrap(self, text: str, font: FontProperties, size: float, limit: float) -> list[str]:
        """Parte por palabras; una más ancha que la columna se corta."""
        lines = [""]
        for word in text.split():
            joined = f"{lines[-1]} {word}".strip()
            if self.wide(joined, font, size) <= limit:
                lines[-1] = joined
                continue
            if lines[-1]:
                lines.append("")
            while self.wide(word, font, size) > limit:
                # La mayor parte que cabe, por mitades: hay direcciones web muy largas.
                fits, over = 1, len(word)
                while over - fits > 1:
                    half = (fits + over) // 2
                    if self.wide(word[:half], font, size) <= limit:
                        fits = half
                    else:
                        over = half
                lines[-1] = word[:fits]
                lines.append("")
                word = word[fits:]
            lines[-1] = word
        return lines

    def text(
        self,
        x: float,
        y: float,
        text: str,
        *,
        size: float = 9.5,
        font: FontProperties = BODY,
        align: str = "left",
        color: str = "black",
    ) -> None:
        # Sin `parse_math`, dos signos $ en una línea se leerían como una fórmula.
        self.figures[-1].text(
            x / self.width,
            (y - size * POINT) / self.height,
            text,
            fontproperties=font,
            fontsize=size,
            ha=align,
            va="baseline",
            color=color,
            parse_math=False,
        )

    def rule(self, start: float = LEFT, color: str = "#c9ccd1") -> None:
        from matplotlib.lines import Line2D

        self.figures[-1].add_artist(
            Line2D(
                [start / self.width, self.right / self.width],
                [self.y / self.height, self.y / self.height],
                color=color,
                linewidth=0.6,
            )
        )

    def save(self, title: str) -> bytes:
        total = len(self.figures)
        output = io.BytesIO()
        metadata = {"Title": title, "Creator": "ArquiAgent", "Producer": None}
        with (
            _embedded_fonts(),
            PdfPages(output, metadata=metadata) as pdf,
        ):
            for number, figure in enumerate(self.figures, start=1):
                for x, text, align in (
                    (LEFT, self.foot, "left"),
                    (self.right, f"{number} de {total}", "right"),
                ):
                    figure.text(
                        x / self.width,
                        12 / self.height,
                        text,
                        fontproperties=BODY,
                        fontsize=8,
                        ha=align,
                        color=SOFT,
                        parse_math=False,
                    )
                pdf.savefig(figure)
        return output.getvalue()


def _embedded_fonts() -> Any:
    """TrueType completo: el texto del PDF se puede buscar y copiar."""
    from matplotlib import rc_context

    return rc_context({**rcParams, "pdf.fonttype": 42})


def _header(pages: Pages, title: str) -> None:
    pages.text(LEFT, pages.y, title, size=12, font=STRONG)
    pages.y -= 7
    for x, text, align in (
        (LEFT, "Cant.", "left"),
        (NAME_X, "Detalle", "left"),
        (UNIT_X, "Unitario", "right"),
        (RIGHT, "Total", "right"),
    ):
        pages.text(x, pages.y, text, size=8, align=align, color=SOFT)
    pages.y -= 5
    pages.rule()
    pages.y -= 2


def _row(pages: Pages, row: dict[str, str], title: str) -> None:
    name = pages.wrap(row["name"], BODY, 9.5, NAME_WIDE)
    about = pages.wrap(row["about"], BODY, 8, NAME_WIDE) if row["about"] else []
    height = 4.4 * len(name) + 3.8 * len(about) + 2.4
    if pages.need(height):
        _header(pages, f"{title} (sigue)")
    top = pages.y
    pages.text(LEFT, top, row["quantity"])
    pages.text(UNIT_X, top, row["unit"], align="right")
    pages.text(RIGHT, top, row["total"], align="right")
    for line in name:
        pages.text(NAME_X, pages.y, line)
        pages.y -= 4.4
    for line in about:
        pages.text(NAME_X, pages.y, line, size=8, color=SOFT)
        pages.y -= 3.8
    pages.y -= 1.2
    pages.rule(color="#e6e8eb")
    pages.y -= 1.2


def render_quote(payload: dict[str, Any]) -> bytes:
    title = payload["title"]
    groups = payload["groups"]
    if sum(len(group["rows"]) for group in groups) > MAX_ROWS:
        raise QuoteError("demasiadas líneas")
    pages = Pages(" · ".join(filter(None, (title["name"], title["about"]))))
    if title["company"]:
        pages.text(LEFT, pages.y, title["company"], size=10, color=SOFT)
        pages.y -= 6
    for line in pages.wrap(f"Cotización · {title['name']}", STRONG, 16, RIGHT - LEFT):
        pages.text(LEFT, pages.y, line, size=16, font=STRONG)
        pages.y -= 7.4
    pages.text(LEFT, pages.y, title["about"], color=SOFT)
    pages.y -= 12
    for group in groups:
        pages.need(32)  # Un título nunca queda solo al pie.
        _header(pages, group["title"])
        for row in group["rows"]:
            _row(pages, row, group["title"])
        pages.need(8)
        pages.y -= 1
        pages.text(UNIT_X, pages.y, "Subtotal", align="right", font=STRONG)
        pages.text(RIGHT, pages.y, group["subtotal"], align="right", font=STRONG)
        pages.y -= 13
    pages.need(7 * len(payload["totals"]) + 4)
    pages.rule(120, "#17181a")
    pages.y -= 2.5
    for index, (label, amount) in enumerate(payload["totals"]):
        last = index == len(payload["totals"]) - 1
        size, font = (12.0, STRONG) if last else (9.5, BODY)
        pages.text(UNIT_X, pages.y, label, align="right", size=size, font=font)
        pages.text(RIGHT, pages.y, amount, align="right", size=size, font=font)
        pages.y -= 6
    pages.y -= 5
    for note in payload["notes"]:
        for line in pages.wrap(note, BODY, 8.5, RIGHT - LEFT):
            pages.need(4.2)
            pages.text(LEFT, pages.y, line, size=8.5, color=SOFT)
            pages.y -= 4.2
    return pages.save(f"Cotización {title['name']}")


def main() -> int:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        print("la cotización es demasiado grande", file=sys.stderr)
        return 2
    try:
        data = render_quote(json.loads(raw))
    except (ValueError, KeyError, TypeError) as exc:
        print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
