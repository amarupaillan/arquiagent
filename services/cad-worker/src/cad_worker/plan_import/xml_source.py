"""Hojas cuyo dibujo viene escrito en XML: DWFx (un zip XPS) y SVG.

Los trazos los interpreta `svgelements` (MIT): la geometría corta de XPS se escribe igual que un
`path` de SVG. Todo queda en puntos (1/72 de pulgada), como en un PDF, y sigue el mismo camino."""

from __future__ import annotations

import math
import re
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

import svgelements as svg

from cad_worker.plan_import.dxf_source import MAX_FILE_BYTES
from cad_worker.plan_import.model import Drawing, Label, Point, Refused
from cad_worker.plan_import.pdf_source import MIN_VECTOR_ITEMS, Matrix, Reader, _at, _times

PT = 0.75  # las dos hojas miden en 1/96 de pulgada
CAP = 0.7  # alto de la mayúscula sobre el tamaño de la letra
WIDE = 0.55  # ancho medio de una letra
CURVE_STEPS = 12
MAX_PART_BYTES = 200 * 1024 * 1024  # un zip chico puede inflarse sin fin
MAX_PAGES = 500
MAX_DEPTH = 64
IDENTITY: Matrix = (1, 0, 0, 1, 0, 0)
BROKEN_DWFX = "No pude abrir ese DWFx. Expórtelo a PDF desde su CAD."
BROKEN_SVG = "No pude abrir ese SVG: está dañado o incompleto."
_NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def _numbers(text: str | None) -> list[float]:
    return [float(v) for v in _NUMBER.findall(text or "")]


def _content(drawing: Drawing, items: int) -> str:
    if items >= MIN_VECTOR_ITEMS:
        return "vector"
    return "scan" if drawing.images else "vector" if items else "empty"


def _page(index: int, drawing: Drawing) -> dict[str, Any]:
    items = len(drawing.trace) + len(drawing.shapes)
    return {
        "index": index,
        "width": round(drawing.width, 2),
        "height": round(drawing.height, 2),
        "content": _content(drawing, items),
        "items": items,
    }


def _add_path(
    reader: Reader, path: Any, m: Matrix, layer: str, filled: bool, stroked: bool, dashed: bool
) -> None:
    """Cada subtrazo, con las curvas en tramos cortos."""
    points: list[Point] = []
    curves = False

    def flush(closed: bool) -> None:
        nonlocal curves
        if len(points) > 1:
            reader.add(list(points), curves, closed, layer, filled, stroked, dashed)
        points.clear()
        curves = False

    for seg in path:
        if isinstance(seg, svg.Move):
            flush(False)
            points.append(_at(m, float(seg.end.x), float(seg.end.y)))
        elif isinstance(seg, svg.Close):
            first = points[0] if points else None
            flush(True)
            if first:
                points.append(first)
        elif isinstance(seg, svg.Line):
            p = _at(m, float(seg.end.x), float(seg.end.y))
            if not points or math.dist(points[-1], p) > 1e-9:
                points.append(p)
        else:
            curves = True
            for k in range(1, CURVE_STEPS + 1):
                q = seg.point(k / CURVE_STEPS)
                points.append(_at(m, float(q.x), float(q.y)))
    flush(False)


def _add_text(
    reader: Reader, text: str, at: Point, em: float, m: Matrix, layer: str, anchor: str = "start"
) -> None:
    text = " ".join(text.split())
    size = em * math.hypot(m[2], m[3])
    if not text or size <= 0:
        return
    ux, uy = m[0], m[1]
    long = math.hypot(ux, uy) or 1.0
    ux, uy = ux / long, uy / long
    width = WIDE * em * math.hypot(m[0], m[1]) * len(text)
    along = {"start": 0.5, "middle": 0.0, "end": -0.5}.get(anchor, 0.5) * width
    x, y = _at(m, *at)
    up = CAP * size / 2
    center = (x + ux * along + uy * up, y + uy * along - ux * up)
    angle = math.degrees(math.atan2(uy, ux))
    reader.drawing.labels.append(Label(text, center, CAP * size, angle, width, layer))


# ---------- SVG ----------


def list_svg(path: Path) -> list[dict[str, Any]]:
    return [_page(0, read_svg(path, 0))]


def read_svg(path: Path, index: int) -> Drawing:
    if index != 0:
        raise Refused(f"El archivo no tiene página {index + 1}.")
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese archivo pesa más de 50 MB. Exporte solo la planta.")
    try:
        root = next(ElementTree.iterparse(path, events=("start",)))[1]
        sized = _is_length(root.get("width")) and _is_length(root.get("height"))
        doc = svg.SVG.parse(str(path), ppi=96.0, reify=False)
        width, height = float(doc.width) * PT, float(doc.height) * PT
    except (ElementTree.ParseError, StopIteration, ValueError, TypeError, AttributeError) as exc:
        raise Refused(BROKEN_SVG) from exc
    if not (math.isfinite(width) and math.isfinite(height) and width > 0 and height > 0):
        raise Refused(BROKEN_SVG)
    reader = Reader(Drawing(width=width, height=height, true_size=sized), IDENTITY)
    try:
        _svg_group(reader, doc, "", 0)
    except (TypeError, AttributeError, ZeroDivisionError, OverflowError) as exc:
        raise Refused(BROKEN_SVG) from exc
    reader.finish()
    return reader.drawing


def _is_length(value: str | None) -> bool:
    """Una hoja de verdad dice cuánto mide: `420mm`. En píxeles o porcentaje no se sabe."""
    return bool(value and re.search(r"(?:mm|cm|in|pt|pc)\s*$", value.strip()))


def _svg_group(reader: Reader, group: Any, layer: str, depth: int) -> None:
    if depth > MAX_DEPTH:
        return
    for item in group:
        values = getattr(item, "values", None) or {}
        if values.get("display") == "none" or values.get("visibility") in ("hidden", "collapse"):
            continue
        if isinstance(item, svg.Group):
            own = values.get("{http://www.inkscape.org/namespaces/inkscape}label") or item.id
            _svg_group(reader, item, str(own or layer), depth + 1)
            continue
        if isinstance(item, svg.Image):
            reader.drawing.images += 1
            continue
        t = getattr(item, "transform", None)
        if t is None:
            continue
        m: Matrix = (t.a * PT, t.b * PT, t.c * PT, t.d * PT, t.e * PT, t.f * PT)
        if isinstance(item, svg.Text):
            em = float(item.font_size or 16)
            _add_text(
                reader,
                str(item.text or ""),
                (float(item.x or 0), float(item.y or 0)),
                em,
                m,
                layer,
                str(item.anchor or "start"),
            )
        elif isinstance(item, svg.Shape):
            filled, stroked = _svg_paint(item.fill), _svg_paint(item.stroke)
            if filled or stroked:
                dashed = str(values.get("stroke-dasharray") or "none").strip() not in ("none", "0")
                shape = item if isinstance(item, svg.Path) else svg.Path(item.segments(False))
                _add_path(reader, shape, m, layer, filled, stroked, dashed)


def _svg_paint(color: Any) -> bool:
    if color is None or color.value is None:
        return False
    return not (color.alpha == 0 or min(color.red, color.green, color.blue) >= 250)


# ---------- DWFx ----------


def list_dwfx(path: Path) -> list[dict[str, Any]]:
    with _open(path) as package:
        names = _page_names(package)
        return [_page(i, _fixed_page(package, name)) for i, name in enumerate(names)]


def read_dwfx(path: Path, index: int) -> Drawing:
    with _open(path) as package:
        names = _page_names(package)
        if not 0 <= index < len(names):
            raise Refused(f"El archivo no tiene página {index + 1}.")
        return _fixed_page(package, names[index])


def _open(path: Path) -> zipfile.ZipFile:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese archivo pesa más de 50 MB. Exporte solo la planta.")
    try:
        return zipfile.ZipFile(path)
    except (zipfile.BadZipFile, OSError) as exc:
        raise Refused(BROKEN_DWFX) from exc


def _part(package: zipfile.ZipFile, name: str) -> ElementTree.Element:
    try:
        with package.open(name) as part:
            data = part.read(MAX_PART_BYTES + 1)
        if len(data) > MAX_PART_BYTES:
            raise Refused("El dibujo es demasiado grande. Exporte solo la planta.")
        return ElementTree.fromstring(data)
    except (KeyError, zipfile.BadZipFile, ElementTree.ParseError, OSError, RuntimeError) as exc:
        raise Refused(BROKEN_DWFX) from exc


def _page_names(package: zipfile.ZipFile) -> list[str]:
    """Las hojas en el orden del documento; si no lo dice, por nombre."""
    names = package.namelist()
    found: list[str] = []
    for document in sorted(n for n in names if n.lower().endswith(".fdoc")):
        folder = document.rpartition("/")[0]
        for page in _part(package, document).iter():
            source = page.get("Source")
            if _tag(page) != "PageContent" or not source:
                continue
            name = source.lstrip("/") if source.startswith("/") else _join(folder, source)
            if name in names and name not in found:
                found.append(name)
    found = found or sorted(n for n in names if n.lower().endswith(".fpage"))
    if not found:
        raise Refused("Ese DWFx no trae hojas en dos dimensiones. Exporte la planta a PDF.")
    if len(found) > MAX_PAGES:
        raise Refused(
            f"Ese archivo tiene demasiadas páginas ({len(found)}). "
            "Exporte solo la hoja de la planta."
        )
    return found


def _join(folder: str, source: str) -> str:
    parts = folder.split("/") if folder else []
    for step in source.split("/"):
        if step == "..":
            parts = parts[:-1]
        elif step not in ("", "."):
            parts.append(step)
    return "/".join(parts)


def _tag(element: ElementTree.Element) -> str:
    return element.tag.rpartition("}")[2] if isinstance(element.tag, str) else ""


def _fixed_page(package: zipfile.ZipFile, name: str) -> Drawing:
    root = _part(package, name)
    try:
        width, height = float(root.get("Width", 0)) * PT, float(root.get("Height", 0)) * PT
        if not (0 < width < 1e6 and 0 < height < 1e6):
            raise Refused("tamaño de hoja")
        reader = Reader(Drawing(width=width, height=height), IDENTITY)
        _xps(reader, root, (PT, 0, 0, PT, 0, 0), "", 0)
    except (ValueError, TypeError, AttributeError, ZeroDivisionError, OverflowError) as exc:
        if "demasiado grande" in str(exc):
            raise
        raise Refused(BROKEN_DWFX) from exc
    reader.finish()
    return reader.drawing


def _xps(reader: Reader, parent: ElementTree.Element, m: Matrix, layer: str, depth: int) -> None:
    if depth > MAX_DEPTH:
        return
    for item in parent:
        kind = _tag(item)
        if kind not in ("Canvas", "Path", "Glyphs") or item.get("Opacity") == "0":
            continue
        own = _times(_xps_matrix(item), m)
        if kind == "Canvas":
            name = item.get("AutomationProperties.Name") or item.get("Name") or layer
            _xps(reader, item, own, name, depth + 1)
        elif kind == "Glyphs":
            text = (item.get("UnicodeString") or "").removeprefix("{}")
            at = float(item.get("OriginX", 0)), float(item.get("OriginY", 0))
            _add_text(reader, text, at, float(item.get("FontRenderingEmSize", 0)), own, layer)
        else:
            _xps_path(reader, item, own, layer)


def _xps_matrix(item: ElementTree.Element) -> Matrix:
    text = item.get("RenderTransform")
    if text is None:
        child = _child(item, "RenderTransform")
        text = (
            next((e.get("Matrix") for e in child.iter() if e.get("Matrix")), None)
            if (child is not None)
            else None
        )
    v = _numbers(text) if text and not text.startswith("{") else []
    return (v[0], v[1], v[2], v[3], v[4], v[5]) if len(v) == 6 else IDENTITY


def _child(item: ElementTree.Element, name: str) -> ElementTree.Element | None:
    """`<Path.Fill>`: una propiedad escrita como elemento."""
    return next((e for e in item if _tag(e).endswith("." + name)), None)


def _xps_path(reader: Reader, item: ElementTree.Element, m: Matrix, layer: str) -> None:
    fill = _child(item, "Fill")
    if fill is not None and any(_tag(e) == "ImageBrush" for e in fill):
        reader.drawing.images += 1
        return
    filled = _xps_paint(item, "Fill")
    stroked = _xps_paint(item, "Stroke")
    if not filled and not stroked:
        return
    dashed = bool(_numbers(item.get("StrokeDashArray")))
    data = item.get("Data")
    if data and not data.startswith("{"):
        # "F1" (cómo se rellena) no existe en SVG.
        path = svg.Path(re.sub(r"^\s*F\s*[01]\s*", "", data))
        _add_path(reader, path, m, layer, filled, stroked, dashed)
        return
    child = _child(item, "Data")
    for figure in child.iter() if child is not None else ():
        if _tag(figure) == "PathFigure":
            path = svg.Path(" ".join(_figure(figure)))
            _add_path(reader, path, m, layer, filled, stroked, dashed)


def _figure(figure: ElementTree.Element) -> Iterator[str]:
    """Una figura escrita con elementos, como trazo de SVG."""
    yield "M" + (figure.get("StartPoint") or "0,0")
    for part in figure:
        kind = _tag(part)
        if kind == "ArcSegment":
            large = "1" if part.get("IsLargeArc", "").lower() == "true" else "0"
            sweep = "1" if part.get("SweepDirection") == "Clockwise" else "0"
            size, turn = part.get("Size", "0,0"), part.get("RotationAngle", "0")
            yield f"A{size} {turn} {large} {sweep} {part.get('Point', '0,0')}"
        elif part.get("Points"):
            letter = {"PolyBezierSegment": "C", "PolyQuadraticBezierSegment": "Q"}.get(kind, "L")
            yield letter + str(part.get("Points"))
    if figure.get("IsClosed", "").lower() == "true":
        yield "Z"


def _xps_paint(item: ElementTree.Element, name: str) -> bool:
    color = item.get(name)
    if color is None:
        child = _child(item, name)
        if child is None:
            return False
        color = next((e.get("Color") for e in child.iter() if e.get("Color")), None)
    hexed = re.fullmatch(r"#([0-9a-fA-F]{2})?([0-9a-fA-F]{6})", (color or "").strip())
    if not hexed:
        return True  # un color de otro tipo también se ve
    rgb = hexed.group(2)
    light = min(int(rgb[i : i + 2], 16) for i in (0, 2, 4)) >= 250
    return not light and (hexed.group(1) or "ff").lower() != "00"
