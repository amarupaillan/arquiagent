"""Las mismas muestras en DWG, SVG y DWFx, para probar que cada formato lee lo mismo.

Ninguna salió del programa de verdad: el DWG lo escribe la misma biblioteca que lo lee, y el SVG y
el DWFx se arman aquí con los trazos del PDF. Prueban el camino, no las rarezas de cada CAD."""

from __future__ import annotations

import ctypes
import math
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from xml.sax.saxutils import quoteattr

import ezdwg
import pypdfium2 as pdfium
import pypdfium2.raw as c
from cad_worker.ezdxf_api import ezdxf
from cad_worker.plan_import import pdf_source
from cad_worker.plan_import.model import Label


def dxf_to_dwg(source: Path, target: Path) -> Path:
    doc = ezdxf.readfile(source)
    out = ezdwg.new("AC1015")
    out.header["insunits"] = int(doc.header.get("$INSUNITS", 0))
    for layer in doc.layers:
        out.layers[layer.dxf.name] = {
            "color_index": abs(layer.color) or 7,
            "off": layer.is_off(),
            "frozen": layer.is_frozen(),
        }
    for block in doc.blocks:
        if not block.name.startswith("*"):
            copy = out.blocks.new(block.name)
            for entity in block:
                _copy(copy, entity)
    for entity in doc.modelspace():
        _copy(out.modelspace(), entity)
    out.save(str(target))
    return target


def _copy(space: Any, e: Any) -> None:
    layer = {"layer": e.dxf.layer}
    match e.dxftype():
        case "LINE":
            space.add_line(tuple(e.dxf.start), tuple(e.dxf.end), **layer)
        case "ARC":
            space.add_arc(
                tuple(e.dxf.center), e.dxf.radius, e.dxf.start_angle, e.dxf.end_angle, **layer
            )
        case "CIRCLE":
            space.add_circle(tuple(e.dxf.center), e.dxf.radius, **layer)
        case "LWPOLYLINE":
            space.add_lwpolyline(list(e.get_points("xy")), closed=bool(e.closed), **layer)
        case "HATCH" if e.dxf.solid_fill:
            space.add_hatch([[(v[0], v[1]) for v in p.vertices] for p in e.paths], **layer)
        case "MTEXT":
            turn = math.radians(e.get_rotation())
            space.add_mtext(
                e.text,
                tuple(e.dxf.insert),
                e.dxf.char_height,
                attachment_point=e.dxf.attachment_point,
                text_direction=(math.cos(turn), math.sin(turn), 0.0),
                **layer,
            )
        case "TEXT":
            # AutoCAD guarda también dónde parte la línea de base, aunque el texto vaya centrado.
            turn, half = math.radians(e.dxf.rotation), 0.425 * e.dxf.height * len(e.dxf.text)
            (x, y), up = tuple(e.dxf.align_point)[:2], e.dxf.height / 2
            start = (
                x - half * math.cos(turn) + up * math.sin(turn),
                y - half * math.sin(turn) - up * math.cos(turn),
                0.0,
            )
            space.add_text(
                e.dxf.text,
                start,
                e.dxf.height,
                rotation=e.dxf.rotation,
                align_point=tuple(e.dxf.align_point)[:2],
                halign=e.dxf.halign,
                valign=e.dxf.valign,
                **layer,
            )
        case "INSERT":
            scale = (e.dxf.xscale, e.dxf.yscale, e.dxf.zscale)
            space.add_blockref(
                e.dxf.name, tuple(e.dxf.insert), scale=scale, rotation=e.dxf.rotation, **layer
            )
        case "DIMENSION":
            p1, p2 = tuple(e.dxf.defpoint2), tuple(e.dxf.defpoint3)
            factor = float(e.override().get("dimlfac", 1.0))
            decimals = int(e.override().get("dimdec", 2))
            shown = f"{e.get_measurement() * factor:.{decimals}f}".replace(".", ",")
            text = {"text": e.dxf.text if e.dxf.text not in ("", "<>") else shown}
            if e.dimtype == 1:
                space.add_dimension(
                    "aligned",
                    defpoint=tuple(e.dxf.defpoint),
                    defpoint2=p1,
                    defpoint3=p2,
                    **text,
                    **layer,
                )
            else:
                space.add_linear_dim(tuple(e.dxf.defpoint), p1, p2, e.dxf.angle, **text, **layer)


# ---------- Hojas escritas en XML ----------


@dataclass(frozen=True)
class Stroke:
    layer: str
    data: str
    filled: bool
    stroked: bool
    dashed: bool


@dataclass(frozen=True)
class Sheet:
    width: float
    height: float
    strokes: list[Stroke]
    labels: list[Label]
    images: int


def _sheets(source: Path) -> Iterator[Sheet]:
    """Las páginas de un PDF, con sus trazos en puntos y la Y hacia abajo."""
    doc = pdfium.PdfDocument(str(source))
    for index in range(len(doc)):
        page = doc[index]
        width, height = page.get_size()
        screen = pdf_source._to_screen(page)
        strokes, images = [], 0
        for obj in page.get_objects(max_depth=1):
            if obj.type == c.FPDF_PAGEOBJ_IMAGE:
                images += 1
            if obj.type != c.FPDF_PAGEOBJ_PATH:
                continue
            m = pdf_source._times(pdf_source._matrix(obj.raw), screen)
            fill, stroke = ctypes.c_int(), ctypes.c_int()
            c.FPDFPath_GetDrawMode(obj.raw, fill, stroke)
            white = pdf_source._is_white
            strokes.append(
                Stroke(
                    pdf_source._layer(obj.raw) or "planta",
                    _data(obj.raw, m),
                    fill.value != 0 and not white(obj.raw, c.FPDFPageObj_GetFillColor),
                    stroke.value != 0 and not white(obj.raw, c.FPDFPageObj_GetStrokeColor),
                    c.FPDFPageObj_GetDashCount(obj.raw) > 0,
                )
            )
        labels = pdf_source.read_pdf(source, index).labels
        yield Sheet(width, height, strokes, labels, images)


def _data(obj: Any, m: pdf_source.Matrix) -> str:
    out, curve = [], 0
    x, y = ctypes.c_float(), ctypes.c_float()
    for i in range(c.FPDFPath_CountSegments(obj)):
        seg = c.FPDFPath_GetPathSegment(obj, i)
        kind = c.FPDFPathSegment_GetType(seg)
        c.FPDFPathSegment_GetPoint(seg, x, y)
        px, py = pdf_source._at(m, x.value, y.value)
        letter = "M" if kind == c.FPDF_SEGMENT_MOVETO else "L"
        if kind == c.FPDF_SEGMENT_BEZIERTO:
            letter = "C" if curve % 3 == 0 else " "
            curve += 1
        # En 1/96 de pulgada, como las dos hojas.
        out.append(f"{letter}{px / 0.75:.4f},{py / 0.75:.4f}")
        if c.FPDFPathSegment_GetClose(seg):
            out.append("Z")
    return "".join(out)


def _origin(label: Label) -> tuple[float, float]:
    """Donde parte el renglón, sobre su línea de base."""
    t = math.radians(label.angle)
    ux, uy = math.cos(t), math.sin(t)
    x = label.at[0] - ux * label.width / 2 - uy * label.size / 2
    y = label.at[1] - uy * label.width / 2 + ux * label.size / 2
    return x / 0.75, y / 0.75


def pdf_to_svg(source: Path, target: Path, page: int = 0, sized: bool = True) -> Path:
    sheet = list(_sheets(source))[page]
    w, h = sheet.width / 0.75, sheet.height / 0.75
    size = f'width="{w * 25.4 / 96:.4f}mm" height="{h * 25.4 / 96:.4f}mm"' if sized else ""
    body = [
        f'<g id={quoteattr(s.layer)}><path d="{s.data}" fill="{"#000" if s.filled else "none"}" '
        f'stroke="{"#000" if s.stroked else "none"}"'
        f"{' stroke-dasharray="4 2"' if s.dashed else ''}/></g>"
        for s in sheet.strokes
    ]
    for label in sheet.labels:
        x, y = _origin(label)
        text = quoteattr(label.text)[1:-1]
        body.append(
            f'<text transform="translate({x:.4f} {y:.4f}) rotate({label.angle:.3f})" '
            f'font-size="{label.size / 0.7 / 0.75:.3f}">{text}</text>'
        )
    target.write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" {size} viewBox="0 0 {w:.4f} {h:.4f}">'
        f"{''.join(body)}</svg>",
        "utf-8",
    )
    return target


def pdf_to_dwfx(source: Path, target: Path) -> Path:
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as package:
        names = []
        for index, sheet in enumerate(_sheets(source)):
            names.append(f"dwf/documents/x/sections/hoja{index}/page.fpage")
            package.writestr(names[-1], _fixed_page(sheet))
        # Al revés en el zip y en orden en el documento: manda el documento.
        pages = "".join(f'<PageContent Source="/{name}"/>' for name in names)
        package.writestr(
            "dwf/documents/x/FixedDocument.fdoc",
            f'<FixedDocument xmlns="http://schemas.microsoft.com/xps/2005/06">{pages}'
            "</FixedDocument>",
        )
    return target


def _fixed_page(sheet: Sheet) -> str:
    # Como lo deja un CAD: coordenadas grandes y una matriz que las lleva a la hoja.
    body = [
        f'<Canvas Name={quoteattr(s.layer)}><Path Data="F1 {s.data}"'
        f"{' Fill="#FF000000"' if s.filled else ''}"
        f"{' Stroke="#FF000000" StrokeThickness="1"' if s.stroked else ''}"
        f"{' StrokeDashArray="4 2"' if s.dashed else ''}/></Canvas>"
        for s in sheet.strokes
    ]
    if sheet.images:
        body.append('<Path Data="M0,0L9,0L9,9Z"><Path.Fill><ImageBrush/></Path.Fill></Path>')
    for label in sheet.labels:
        x, y = _origin(label)
        t = math.radians(label.angle)
        turn = f"{math.cos(t):.6f},{math.sin(t):.6f},{-math.sin(t):.6f},{math.cos(t):.6f}"
        body.append(
            f'<Glyphs RenderTransform="{turn},{x:.4f},{y:.4f}" OriginX="0" OriginY="0" '
            f'FontRenderingEmSize="{label.size / 0.7 / 0.75:.3f}" Fill="#FF000000" '
            f"UnicodeString={quoteattr(label.text)}/>"
        )
    return (
        '<FixedPage xmlns="http://schemas.microsoft.com/xps/2005/06" '
        f'Width="{sheet.width / 0.75:.4f}" Height="{sheet.height / 0.75:.4f}">'
        f'<Canvas RenderTransform="0.01,0,0,0.01,0,0">'
        f'<Canvas RenderTransform="100,0,0,100,0,0">{"".join(body)}</Canvas></Canvas></FixedPage>'
    )
