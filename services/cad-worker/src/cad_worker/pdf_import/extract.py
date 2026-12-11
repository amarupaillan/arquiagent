"""Lectura de un PDF con pdfplumber (MIT): líneas, rectángulos, curvas (arcos de puerta), palabras
con su tamaño y, si no hay vectores, la imagen de la página rasterizada con pypdfium2
(BSD-3 / Apache-2.0), con licencias permisivas (D30).

Convención de salida (D31): puntos PDF con Y hacia ABAJO y origen arriba a la izquierda, como
plan-core y el SVG. El PDF guarda Y hacia arriba; pdfplumber ya invierte Y en `pts`, `path`, `top`
y `bottom`, y solo se usan esos campos. Las líneas se leen de `pts`, no de `x0, y0, x1, y1`: esa
caja ordena las coordenadas, pierde el sentido del trazo y espeja las diagonales. Se supone que
la MediaBox empieza en (0, 0); si no, se avisa en `notes`."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
from typing import Any

import pdfplumber
import pypdfium2 as pdfium

from cad_worker.pdf_import.scale import DimensionText, Line, parse_dimension_mm

SCAN_DPI = 150
# Límites defensivos de entrada (se rechaza con mensaje claro, sin reintento; D30, D35).
MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_PAGES = 500
MAX_ENTITIES = 200_000  # trazos + rectángulos + curvas + palabras de la página
MAX_RASTER_PIXELS = 80_000_000  # un A0 a 150 dpi son ~35 MP; el doble cabe
PDF_HEADER = b"%PDF-"
HEADER_WINDOW = 1024  # la cabecera puede venir tras basura inicial (PDF 32000, anexo H)
BEZIER_OPS = frozenset({"c", "v", "y"})  # `v` e `y` son Bézier abreviadas (PDF 8.5.2.2)


@dataclass(frozen=True)
class TextItem:
    text: str
    cx: float
    cy: float
    size: float
    dir: tuple[float, float]


@dataclass
class PageData:
    index: int
    width_pt: float
    height_pt: float
    lines: list[Line] = field(default_factory=list)
    arc_boxes: list[tuple[float, float, float, float]] = field(default_factory=list)
    texts: list[TextItem] = field(default_factory=list)
    images: int = 0
    vector_items: int = 0
    notes: list[str] = field(default_factory=list)

    @property
    def is_scan(self) -> bool:
        """Sin trazos vectoriales pero con imagen: un escaneo o una foto."""
        return self.vector_items == 0 and self.images > 0

    def dimension_texts(self) -> list[DimensionText]:
        out: list[DimensionText] = []
        for t in self.texts:
            mm = parse_dimension_mm(t.text)
            if mm is not None:
                out.append(DimensionText(t.text, t.cx, t.cy, t.size, t.dir, mm))
        return out


def check_input(path: Path) -> None:
    """Tamaño (≤ 50 MB) y tipo (cabecera `%PDF-`) antes de abrir el archivo (D35)."""
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise ValueError(
            f"PDF demasiado grande: {size} bytes > límite {MAX_FILE_BYTES} bytes "
            f"({MAX_FILE_BYTES // (1024 * 1024)} MB)"
        )
    with path.open("rb") as fh:
        head = fh.read(HEADER_WINDOW)
    if PDF_HEADER not in head:
        raise ValueError("no es un PDF legible: falta la cabecera %PDF-")


def _point(raw: Any) -> tuple[float, float]:
    return float(raw[0]), float(raw[1])


def _add_rect_edges(lines: list[Line], x0: float, y0: float, x1: float, y1: float) -> None:
    lines.append(Line(x0, y0, x1, y0))
    lines.append(Line(x1, y0, x1, y1))
    lines.append(Line(x1, y1, x0, y1))
    lines.append(Line(x0, y1, x0, y0))


def _curve_geometry(curve: dict[str, Any], data: PageData) -> None:
    """Una curva de pdfplumber: con Bézier se guarda su caja (puertas); sin Bézier, es una
    poligonal y cada tramo se convierte en línea. Coordenadas ya en Y hacia abajo."""
    path = curve.get("path") or []
    if any(seg[0] in BEZIER_OPS for seg in path):
        pts = [_point(pt) for seg in path for pt in seg[1:]]
        if pts:
            xs = [x for x, _ in pts]
            ys = [y for _, y in pts]
            data.arc_boxes.append((min(xs), min(ys), max(xs), max(ys)))
        return
    subpaths: list[list[tuple[float, float]]] = []
    closed: list[bool] = []
    for seg in path:
        if seg[0] == "m" and len(seg) > 1:
            subpaths.append([_point(seg[1])])
            closed.append(False)
        elif seg[0] == "l" and len(seg) > 1 and subpaths:
            subpaths[-1].append(_point(seg[1]))
        elif seg[0] == "h" and subpaths:
            closed[-1] = True
    for pts, is_closed in zip(subpaths, closed, strict=True):
        for (x0, y0), (x1, y1) in zip(pts, pts[1:], strict=False):
            data.lines.append(Line(x0, y0, x1, y1))
        if is_closed and len(pts) > 2:
            data.lines.append(Line(pts[-1][0], pts[-1][1], pts[0][0], pts[0][1]))


def _line_from_pts(raw: dict[str, Any]) -> Line:
    """Extremos en el orden en que se dibujó el trazo (y ya con Y hacia abajo)."""
    (x0, y0), (x1, y1) = _point(raw["pts"][0]), _point(raw["pts"][-1])
    return Line(x0, y0, x1, y1)


def read_page(path: Path, index: int = 0) -> PageData:
    check_input(path)
    try:
        pdf = pdfplumber.open(path)
    except Exception as exc:  # pdfminer lanza varias clases de error para PDF dañados
        raise ValueError(f"no es un PDF legible: {exc}") from exc
    try:
        n_pages = len(pdf.pages)
        if n_pages > MAX_PAGES:
            raise ValueError(f"demasiadas páginas ({n_pages} > {MAX_PAGES})")
        if index < 0 or index >= n_pages:
            raise ValueError(f"la página {index} no existe (el PDF tiene {n_pages})")
        page = pdf.pages[index]
        data = PageData(
            index=index,
            width_pt=float(page.width),
            height_pt=float(page.height),
        )
        if float(page.mediabox[0]) != 0.0 or float(page.mediabox[1]) != 0.0:
            data.notes.append("MediaBox con origen distinto de cero: coordenadas sin verificar")
        raw_lines = page.lines
        rects = page.rects
        curves = page.curves
        words = page.extract_words(
            extra_attrs=["size", "upright"], keep_blank_chars=False, use_text_flow=False
        )
        entities = len(raw_lines) + len(rects) + len(curves) + len(words)
        if entities > MAX_ENTITIES:
            raise ValueError(f"demasiadas entidades en la página ({entities} > {MAX_ENTITIES})")
        data.vector_items = len(raw_lines) + len(rects) + len(curves)
        data.images = len(page.images)
        for ln in raw_lines:
            data.lines.append(_line_from_pts(ln))
        for rc in rects:
            _add_rect_edges(
                data.lines, float(rc["x0"]), float(rc["top"]), float(rc["x1"]), float(rc["bottom"])
            )
        for curve in curves:
            _curve_geometry(curve, data)
        for w in words:
            data.texts.append(
                TextItem(
                    text=str(w["text"]).strip(),
                    cx=(float(w["x0"]) + float(w["x1"])) / 2,
                    cy=(float(w["top"]) + float(w["bottom"])) / 2,
                    size=float(w.get("size", 8.0)),
                    dir=(1.0, 0.0) if w.get("upright", True) else (0.0, 1.0),
                )
            )
        return data
    finally:
        pdf.close()


@dataclass(frozen=True)
class RenderedPage:
    png: bytes
    width_px: int
    height_px: int


def render_page_png(path: Path, index: int, dpi: int = SCAN_DPI) -> RenderedPage:
    """PNG de la página a `dpi` y su tamaño real. PDFium redondea cada lado hacia arriba; el tope
    de px se revisa con ese mismo cálculo, antes de reservar memoria."""
    check_input(path)
    doc = pdfium.PdfDocument(str(path))
    try:
        page = doc[index]
        width_pt, height_pt = page.get_size()
        scale = dpi / 72
        pixels = math.ceil(float(width_pt) * scale) * math.ceil(float(height_pt) * scale)
        if pixels > MAX_RASTER_PIXELS:
            raise ValueError(
                f"página demasiado grande para rasterizar a {dpi} dpi "
                f"({pixels} px > {MAX_RASTER_PIXELS} px)"
            )
        bitmap = page.render(scale=scale)
        buf = BytesIO()
        bitmap.to_pil().save(buf, format="PNG")
        return RenderedPage(png=buf.getvalue(), width_px=bitmap.width, height_px=bitmap.height)
    finally:
        doc.close()
