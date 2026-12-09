"""Lectura de un PDF con PyMuPDF: líneas vectoriales, arcos (puertas), textos y, si no hay
vectores, la imagen de la página. Todas las coordenadas quedan en puntos PDF."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from cad_worker.pdf_import.scale import DimensionText, Line, parse_dimension_mm

SCAN_DPI = 150
# Límites defensivos de entrada (se rechaza sin reintento). get_drawings() de PyMuPDF materializa
# la página antes de contar: el tope de trazos corta al recorrer, no evita ese paso inicial.
MAX_FILE_BYTES = 50 * 1024 * 1024
MAX_PAGES = 500
MAX_LINES = 200_000
MAX_ITEMS = 500_000
MAX_TEXTS = 50_000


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


def _add_rect_edges(lines: list[Line], x0: float, y0: float, x1: float, y1: float) -> None:
    lines.append(Line(x0, y0, x1, y0))
    lines.append(Line(x1, y0, x1, y1))
    lines.append(Line(x1, y1, x0, y1))
    lines.append(Line(x0, y1, x0, y0))


def _open(path: Path) -> pymupdf.Document:
    size = path.stat().st_size
    if size > MAX_FILE_BYTES:
        raise ValueError(f"PDF demasiado grande ({size} bytes > {MAX_FILE_BYTES})")
    try:
        return pymupdf.open(path)
    except (pymupdf.FileDataError, RuntimeError) as exc:
        raise ValueError(f"no es un PDF legible: {exc}") from exc


def read_page(path: Path, index: int = 0) -> PageData:
    doc = _open(path)
    try:
        if doc.page_count > MAX_PAGES:
            raise ValueError(f"demasiadas páginas ({doc.page_count} > {MAX_PAGES})")
        if index < 0 or index >= doc.page_count:
            raise ValueError(f"la página {index} no existe (el PDF tiene {doc.page_count})")
        page = doc[index]
        data = PageData(
            index=index,
            width_pt=float(page.rect.width),
            height_pt=float(page.rect.height),
            images=len(page.get_images()),
        )
        for path_item in page.get_drawings():
            for item in path_item["items"]:
                data.vector_items += 1
                if data.vector_items > MAX_ITEMS or len(data.lines) > MAX_LINES:
                    raise ValueError(
                        f"demasiados trazos (> {MAX_LINES} líneas o {MAX_ITEMS} items)"
                    )
                kind = item[0]
                if kind == "l":
                    p1, p2 = item[1], item[2]
                    data.lines.append(Line(p1.x, p1.y, p2.x, p2.y))
                elif kind == "re":
                    r = item[1]
                    _add_rect_edges(data.lines, r.x0, r.y0, r.x1, r.y1)
                elif kind == "qu":
                    q = item[1]
                    pts = [q.ul, q.ur, q.lr, q.ll]
                    for a, b in zip(pts, pts[1:] + pts[:1], strict=True):
                        data.lines.append(Line(a.x, a.y, b.x, b.y))
                elif kind == "c":
                    pts = [item[1], item[2], item[3], item[4]]
                    xs = [p.x for p in pts]
                    ys = [p.y for p in pts]
                    data.arc_boxes.append((min(xs), min(ys), max(xs), max(ys)))
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                ldir = line.get("dir", (1.0, 0.0))
                for span in line.get("spans", []):
                    text = str(span.get("text", "")).strip()
                    if not text:
                        continue
                    if len(data.texts) >= MAX_TEXTS:
                        raise ValueError(f"demasiados textos (> {MAX_TEXTS})")
                    x0, y0, x1, y1 = span["bbox"]
                    data.texts.append(
                        TextItem(
                            text=text,
                            cx=(x0 + x1) / 2,
                            cy=(y0 + y1) / 2,
                            size=float(span.get("size", 8.0)),
                            dir=(float(ldir[0]), float(ldir[1])),
                        )
                    )
        return data
    finally:
        doc.close()


def render_page_png(path: Path, index: int, dpi: int = SCAN_DPI) -> bytes:
    doc = _open(path)
    try:
        pix = doc[index].get_pixmap(dpi=dpi, alpha=False)
        return bytes(pix.tobytes("png"))
    finally:
        doc.close()
