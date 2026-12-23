"""PDF que compara dos versiones de un plano, para mostrárselo al cliente.

La app manda todo resuelto (`apps/web/lib/compare/sheet.ts`): las figuras de cada plano, qué se
resalta y con qué número, la lista en palabras y las fotos de la maqueta. Aquí solo se dibuja, en
hojas A4 horizontales:

1. Los dos planos lado a lado, a la misma escala, con los cambios numerados.
2. La maqueta, si vienen fotos.
3. La lista de cambios, en las hojas que haga falta.

No pasa por DXF como `plan_sheet`: no es un plano para construir, y lo dice en cada hoja.
"""

from __future__ import annotations

import base64
import binascii
import io
import json
import os
import sys
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

MAX_INPUT_BYTES = 20 * 1024 * 1024
# Una foto liviana puede declarar un tamaño enorme y llenar la memoria al abrirla.
MAX_PICTURE_PIXELS = 12_000_000
PAGE = (297.0, 210.0)
MARGIN = 12.0
FONTS = Path(__file__).parent / "fonts"
MM = 25.4
POINTS = 72 / MM

INK, SOFT, LINE = "#17181a", "#55585e", "#c9ccd1"
WARNING = "Comparación referencial, no es un plano de construcción. Medidas en metros."


class CompareError(ValueError):
    """Los datos no alcanzan para dibujar la comparación."""


Box = tuple[float, float, float, float]  # x, y (abajo a la izquierda), ancho y alto, en mm


class Book:
    """Las hojas del PDF. Se dibuja en mm del papel, con el origen abajo a la izquierda."""

    def __init__(self, payload: dict[str, Any]) -> None:
        os.environ.setdefault("MPLBACKEND", "Agg")
        import matplotlib
        from matplotlib.backends.backend_pdf import PdfPages
        from matplotlib.font_manager import FontProperties

        matplotlib.rcParams["pdf.fonttype"] = 42  # letra de verdad: se puede buscar y copiar
        matplotlib.rcParams["image.composite_image"] = False  # cada foto con su resolución
        self.payload = payload
        self.plain = FontProperties(fname=str(FONTS / "BarlowSemiCondensed-Medium.ttf"))
        self.bold = FontProperties(fname=str(FONTS / "Barlow-SemiBold.ttf"))
        self.output = io.BytesIO()
        self.count = 0
        title = str(payload["title"]["name"])
        self.pdf: Any = PdfPages(
            self.output,
            metadata={"Title": f"{title}: comparación", "Creator": "ArquiAgent", "Producer": None},
        )

    @contextmanager
    def page(self, heading: str) -> Iterator[Any]:
        from matplotlib import pyplot

        figure = pyplot.figure(figsize=(PAGE[0] / MM, PAGE[1] / MM))
        try:
            axes = figure.add_axes((0, 0, 1, 1))
            axes.set_xlim(0, PAGE[0])
            axes.set_ylim(0, PAGE[1])
            axes.axis("off")
            self.count += 1
            self._frame(axes, heading)
            yield axes
            self.pdf.savefig(figure)
        finally:
            pyplot.close(figure)

    def _frame(self, axes: Any, heading: str) -> None:
        title = self.payload["title"]
        right = PAGE[0] - MARGIN
        self.text(axes, heading, (MARGIN, PAGE[1] - 17), 6.4, bold=True, wide=190)
        company = str(title.get("company") or "")
        self.text(axes, company, (right, PAGE[1] - 14), 4.2, bold=True, align="right", wide=75)
        self.text(
            axes, str(title["name"]), (right, PAGE[1] - 19), 3.6, SOFT, align="right", wide=75
        )
        self.line(axes, [(MARGIN, 13), (right, 13)], LINE, 0.2)
        self.text(axes, WARNING, (MARGIN, 8.5), 2.9, SOFT)
        self.text(axes, f"Hoja {self.count}", (right, 8.5), 2.9, SOFT, align="right")

    def width(self, text: str, size: float, *, bold: bool = False) -> float:
        from matplotlib.textpath import TextToPath

        font = self.bold if bold else self.plain
        wide, _, _ = TextToPath().get_text_width_height_descent(text, font.copy(), False)
        # Se mide con el tamaño de fábrica de la letra y se lleva al pedido.
        return float(wide) * size / float(font.get_size_in_points())

    def text(
        self,
        axes: Any,
        text: str,
        at: tuple[float, float],
        size: float,
        colour: str = INK,
        *,
        bold: bool = False,
        align: str = "left",
        angle: float = 0,
        halo: float = 0,
        wide: float | None = None,
        order: float = 5,
    ) -> None:
        """`size`: cuerpo de la letra, mm. `wide`: si no cabe, se achica y se corta."""
        from matplotlib.patheffects import Stroke

        clean = " ".join(text.split())
        if not clean:
            return
        if wide is not None:
            size = max(
                size / 2, min(size, size * wide / max(self.width(clean, size, bold=bold), 1))
            )
            while len(clean) > 1 and self.width(clean, size, bold=bold) > wide:
                clean = clean[:-2].rstrip() + "…"

        def write(order: float) -> Any:
            return axes.text(
                *at,
                clean,
                fontproperties=self.bold if bold else self.plain,
                fontsize=size * POINTS,
                color=colour,
                ha=align,
                va="baseline",
                rotation=angle,
                rotation_mode="anchor",
                zorder=order,
                parse_math=False,  # un nombre con `$` no es una fórmula
            )

        if halo:
            # El borde blanco se dibuja como figura; encima va la letra, que se puede copiar.
            outline = Stroke(linewidth=halo * POINTS, foreground="white")
            write(order - 0.1).set_path_effects([outline])
        write(order)

    def line(
        self,
        axes: Any,
        points: Sequence[tuple[float, float]],
        colour: str,
        width: float,
        *,
        dash: list[float] | None = None,
        order: float = 2,
    ) -> None:
        axes.plot(
            [p[0] for p in points],
            [p[1] for p in points],
            color=colour,
            linewidth=width * POINTS,
            linestyle=(0, dash) if dash else "-",
            solid_capstyle="round",
            zorder=order,
        )

    def shape(
        self,
        axes: Any,
        points: Sequence[tuple[float, float]],
        *,
        fill: str = "none",
        edge: str = INK,
        width: float = 0.2,
        dash: list[float] | None = None,
        alpha: float | None = None,
        hatch: str | None = None,
        order: float = 2,
    ) -> None:
        from matplotlib.patches import Polygon

        axes.add_patch(
            Polygon(
                points,
                closed=True,
                facecolor=fill,
                edgecolor=edge,
                linewidth=width * POINTS,
                linestyle=(0, dash) if dash else "-",
                alpha=alpha,
                hatch=hatch,
                joinstyle="round",
                zorder=order,
            )
        )

    def badge(self, axes: Any, number: int, colour: str, at: tuple[float, float]) -> None:
        from matplotlib.patches import Circle

        axes.add_patch(
            Circle(at, 2.3, facecolor=colour, edgecolor="white", linewidth=0.3 * POINTS, zorder=8)
        )
        size = 3.2 if number < 10 else 2.7 if number < 100 else 2.0
        self.text(
            axes,
            str(number),
            (at[0], at[1] - size * 0.35),
            size,
            "white",
            bold=True,
            align="center",
            order=9,
        )

    def close(self) -> bytes:
        self.pdf.close()
        return self.output.getvalue()


# ---------- El plano ----------


class Placed:
    """Lleva los mm del plano (Y hacia abajo) a su lugar en la hoja (Y hacia arriba)."""

    def __init__(self, view: dict[str, Any], box: Box) -> None:
        x, y, width, height = box
        wide = float(view["max_x"]) - float(view["min_x"])
        high = float(view["max_y"]) - float(view["min_y"])
        self.k = min(width / max(wide, 1), height / max(high, 1))
        self.x = x + (width - wide * self.k) / 2 - float(view["min_x"]) * self.k
        self.y = y + (height + high * self.k) / 2 + float(view["min_y"]) * self.k

    def at(self, point: dict[str, Any]) -> tuple[float, float]:
        return (self.x + float(point["x"]) * self.k, self.y - float(point["y"]) * self.k)

    def all(self, points: list[dict[str, Any]]) -> list[tuple[float, float]]:
        return [self.at(p) for p in points]


def draw_plan(book: Book, axes: Any, side: dict[str, Any], place: Placed) -> None:
    drawing, looks = side["drawing"], book.payload["looks"]
    for soffit in drawing["soffits"]:
        book.shape(axes, place.all(soffit["polygon"]), dash=[6, 3])
    for item in sorted(drawing["equipment"], key=lambda item: bool(item["overhead"])):
        over = bool(item["overhead"])
        book.shape(
            axes,
            place.all(item["polygon"]),
            fill="none" if over else "white",
            dash=[6, 3] if over else None,
        )
    for wall in drawing["walls"]:
        _wall(book, axes, wall, place)
    for element in side["elements"]:
        gone = element["state"] == "demolish"
        for shape in element["shapes"]:
            book.shape(
                axes,
                place.all(shape),
                fill="white",
                edge=INK,
                hatch=None if gone else "////",
                dash=[3, 2] if gone else None,
                order=3,
            )
    for opening in drawing["openings"]:
        book.shape(axes, place.all(opening["gap"]), fill="white", edge="white", order=3)
        for line in opening["lines"]:
            book.line(axes, place.all(line), INK, 0.18, order=3)
        for arc in opening["arcs"]:
            book.line(axes, _arc(arc, place), INK, 0.12, order=3)
    for mark in side["marks"]:
        look = looks[mark["kind"]]
        for shape in mark["shapes"]:
            points = place.all(shape)
            book.shape(axes, points, fill=look["colour"], edge="none", alpha=0.22, order=4)
            book.shape(
                axes,
                points,
                edge=look["colour"],
                width=0.6,
                dash=look["dash"] or None,
                order=4,
            )
    _texts(book, axes, side, place)
    for mark in side["marks"]:
        colour = looks[mark["kind"]]["colour"]
        book.badge(axes, int(mark["n"]), colour, place.at(mark["at"]))


def _wall(book: Book, axes: Any, wall: dict[str, Any], place: Placed) -> None:
    kind = wall["kind"]
    if kind == "demolish":
        book.shape(axes, place.all(wall["polygon"]), dash=[3, 2], edge=SOFT, order=3)
        return
    for shape in [wall["polygon"], *wall["joints"]]:
        book.shape(
            axes,
            place.all(shape),
            fill=INK if kind == "existing" else "white",
            hatch=None if kind == "existing" else "////",
            width=0.12,
            order=3,
        )


def _arc(arc: dict[str, Any], place: Placed) -> list[tuple[float, float]]:
    """Un cuarto de círculo, de la hoja abierta al muro."""
    import math

    cx, cy = place.at(arc["center"])
    x0, y0 = place.at(arc["from"])
    x1, y1 = place.at(arc["to"])
    start, end = math.atan2(y0 - cy, x0 - cx), math.atan2(y1 - cy, x1 - cx)
    sweep = (end - start + math.pi) % (2 * math.pi) - math.pi
    radius = math.hypot(x0 - cx, y0 - cy)
    return [
        (
            cx + radius * math.cos(start + sweep * i / 16),
            cy + radius * math.sin(start + sweep * i / 16),
        )
        for i in range(17)
    ]


def _texts(book: Book, axes: Any, side: dict[str, Any], place: Placed) -> None:
    drawing = side["drawing"]
    for dim in drawing["dims"]:
        a, b = place.at(dim["line_a"]), place.at(dim["line_b"])
        book.line(axes, [a, b], SOFT, 0.1, order=3)
        for end, near in ((a, dim["a"]), (b, dim["b"])):
            book.line(axes, [place.at(near), end], LINE, 0.1, order=1)
            book.line(axes, [(end[0] - 0.6, end[1] - 0.6), (end[0] + 0.6, end[1] + 0.6)], SOFT, 0.2)
        text = dim["text"]
        size = float(text["size"]) * place.k
        _centred(book, axes, [metres(float(dim["value"]))], place.at(text["at"]), size, text)
    for item in drawing["equipment"]:
        text = item["text"]
        size = float(text["size"]) * place.k
        if text.get("leader"):
            book.line(axes, place.all(text["leader"]), INK, 0.12, order=5)
        _centred(book, axes, text["lines"], place.at(text["at"]), size, text)
    size = float(drawing["text_mm"]) * place.k
    named = [(n["at"], n["text"], n.get("area_m2")) for n in drawing["notes"]]
    named += [(r["at"], r["name"], r.get("area_m2")) for r in side["rooms"]]
    for at, name, area in named:
        x, y = place.at(at)
        book.text(axes, name, (x, y), size * 1.15, align="center", halo=size * 0.3)
        if area is not None:
            shown = f"{float(area):.1f} m²".replace(".", ",")
            book.text(axes, shown, (x, y - size * 1.2), size, SOFT, align="center", halo=size * 0.3)


def _centred(
    book: Book,
    axes: Any,
    lines: list[str],
    at: tuple[float, float],
    size: float,
    text: dict[str, Any],
) -> None:
    import math

    # En el plano el giro es horario; en la hoja, al revés.
    angle = -float(text.get("angle") or 0)
    across = math.radians(angle - 90)
    for index, line in enumerate(lines):
        down = size * (0.35 + 1.15 * (index - (len(lines) - 1) / 2))
        spot = (at[0] + math.cos(across) * down, at[1] + math.sin(across) * down)
        book.text(axes, line, spot, size, align="center", angle=angle, halo=size * 0.24)


def metres(mm: float) -> str:
    digits = 2 if abs(mm / 10 - round(mm / 10)) < 0.05 else 3
    return f"{mm / 1000:.{digits}f}".replace(".", ",")


# ---------- Las hojas ----------


def plans_page(book: Book) -> None:
    payload = book.payload
    with book.page("Qué cambió en el plano") as axes:
        book.text(axes, str(payload["headline"]), (MARGIN, PAGE[1] - 25), 4.2, wide=200)
        half = (PAGE[0] - 2 * MARGIN - 6) / 2
        for index, side in enumerate(payload["sides"]):
            x = MARGIN + index * (half + 6)
            book.text(axes, side["caption"], (x + 2, 172), 4.2, bold=True)
            frame = [(x, 24), (x + half, 24), (x + half, 170), (x, 170)]
            book.shape(axes, frame, edge=LINE, order=0)
            drawing = side["drawing"]
            if not drawing["walls"] and not drawing["equipment"]:
                book.text(axes, "En blanco", (x + half / 2, 96), 4.2, SOFT, align="center")
                continue
            place = Placed(payload["view"], (x + 2, 26, half - 4, 142))
            draw_plan(book, axes, side, place)
        x = MARGIN
        for kind in payload["legend"]:
            look = payload["looks"][kind]
            colour = look["colour"]
            corners = [(x, 17), (x + 8, 17), (x + 8, 20), (x, 20)]
            book.shape(axes, corners, fill=colour, edge="none", alpha=0.22)
            book.shape(axes, corners, edge=colour, width=0.6, dash=look["dash"] or None)
            name = LEGEND.get(kind, look["one"])
            book.text(axes, name, (x + 10, 17.4), 3.2)
            x += 16 + book.width(name, 3.2)


LEGEND = {
    "added": "Agregado",
    "removed": "Quitado",
    "moved": "Movido",
    "changed": "Cambiado",
    "material": "Otro material",
}


def pictures_page(book: Book) -> None:
    from PIL import Image

    pictures = book.payload["pictures"]
    if not pictures:
        return
    with book.page("Cómo se ve la maqueta") as axes:
        gap = 6.0
        wide = (PAGE[0] - 2 * MARGIN - gap * (len(pictures) - 1)) / len(pictures)
        for index, picture in enumerate(pictures):
            try:
                raw = base64.b64decode(picture["jpeg"], validate=True)
                image = Image.open(io.BytesIO(raw), formats=["JPEG"])
                if image.width * image.height > MAX_PICTURE_PIXELS:
                    raise CompareError("una foto de la maqueta es demasiado grande")
                image.load()
            except (binascii.Error, OSError, Image.DecompressionBombError) as exc:
                raise CompareError("una foto de la maqueta no se puede abrir") from exc
            x = MARGIN + index * (wide + gap)
            k = min(wide / image.width, 146 / image.height)
            w, h = image.width * k, image.height * k
            left, bottom = x + (wide - w) / 2, 24 + (146 - h) / 2
            axes.imshow(
                image.convert("RGB"),
                extent=(left, left + w, bottom, bottom + h),
                aspect="auto",
                interpolation="lanczos",
                zorder=1,
            )
            # imshow ajusta los ejes a la foto: se vuelve a la hoja entera.
            axes.set_xlim(0, PAGE[0])
            axes.set_ylim(0, PAGE[1])
            book.text(axes, picture["caption"], (x + 2, 174), 4.2, bold=True, wide=wide - 4)


def wrap(book: Book, text: str, size: float, wide: float) -> list[str]:
    lines: list[str] = []
    line = ""
    for word in text.split():
        longer = f"{line} {word}".strip()
        if book.width(longer, size) <= wide:
            line = longer
            continue
        if line:
            lines.append(line)
        # Una palabra más larga que el renglón se corta donde quepa.
        while book.width(word, size) > wide:
            cut = next(i for i in range(len(word) - 1, 0, -1) if book.width(word[:i], size) <= wide)
            lines.append(word[:cut])
            word = word[cut:]
        line = word
    return [*lines, line] if line else lines


def list_pages(book: Book) -> None:
    size, step = 4.2, 5.8
    top, bottom = PAGE[1] - 30, 20.0
    looks = book.payload["looks"]
    rows: list[tuple[dict[str, Any] | None, list[str]]] = [
        (change, wrap(book, str(change["text"]), size, PAGE[0] - 2 * MARGIN - 10))
        for change in book.payload["changes"]
    ]
    rows += [
        (None, wrap(book, str(note), size, PAGE[0] - 2 * MARGIN - 10))
        for note in book.payload["notes"]
    ]
    if not rows:
        rows = [(None, [str(book.payload["headline"])])]
    first = True
    while rows:
        with book.page("Los cambios, uno por uno" if first else "Los cambios (sigue)") as axes:
            first = False
            y = top
            while rows and (y == top or y - step * (len(rows[0][1]) - 1) >= bottom):
                change, lines = rows.pop(0)
                if change is not None:
                    colour = looks[change["kind"]]["colour"]
                    book.badge(axes, int(change["n"]), colour, (MARGIN + 3, y + 1.4))
                for line in lines:
                    book.text(axes, line, (MARGIN + 10, y), size, INK if change else SOFT)
                    y -= step
                y -= 2.4


def export_comparison(payload: dict[str, Any]) -> bytes:
    if len(payload.get("sides", [])) != 2:
        raise CompareError("faltan las dos versiones")
    if len(payload["pictures"]) > 2:
        raise CompareError("sobran fotos de la maqueta")
    book = Book(payload)
    plans_page(book)
    pictures_page(book)
    list_pages(book)
    return book.close()


def main() -> int:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        print("la comparación es demasiado grande", file=sys.stderr)
        return 2
    try:
        data = export_comparison(json.loads(raw))
    except (ValueError, KeyError) as exc:
        print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    sys.exit(main())
