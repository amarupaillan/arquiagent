"""Importación de un DXF a calco vectorial (SVG por capas). El calco es fondo de referencia: no
se convierte en entidades del plano. Lo que no se puede leer queda en `read_notes`."""

from __future__ import annotations

import math
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

QUOTE_ENTITIES = {'"': "&quot;", "'": "&apos;"}

from cad_worker.ezdxf_api import ezdxf

SUPPORTED = {"LINE", "LWPOLYLINE", "POLYLINE", "CIRCLE", "ARC", "INSERT"}
ARC_SEGMENTS = 48
MAX_INSERT_DEPTH = 4


@dataclass(frozen=True)
class Shape:
    """Trazo de una entidad: puntos en coordenadas del DXF y si está cerrado."""

    points: list[tuple[float, float]]
    closed: bool = False


@dataclass
class Calco:
    svg: str
    layers: list[str]
    entities: int
    read_notes: list[str] = field(default_factory=list)


def dxf_to_calco(path: Path) -> Calco:
    try:
        drawing = ezdxf.readfile(path)
    except ezdxf.DXFError as exc:
        raise ValueError(f"no se pudo leer el DXF: {exc}") from exc
    return drawing_to_calco(drawing)


def drawing_to_calco(drawing: Any) -> Calco:
    by_layer: dict[str, list[Shape]] = {}
    unsupported: dict[str, int] = {}

    def visit(entities: Iterable[Any], depth: int) -> None:
        for entity in entities:
            kind = entity.dxftype()
            if kind == "INSERT":
                if depth < MAX_INSERT_DEPTH:
                    visit(entity.virtual_entities(), depth + 1)
                else:
                    unsupported[kind] = unsupported.get(kind, 0) + 1
                continue
            shapes = _shapes(entity) if kind in SUPPORTED else []
            if not shapes:
                unsupported[kind] = unsupported.get(kind, 0) + 1
                continue
            by_layer.setdefault(str(entity.dxf.layer), []).extend(shapes)

    visit(drawing.modelspace(), 0)

    notes = [f"no importado: {n} entidades de tipo {k}" for k, n in sorted(unsupported.items())]
    units = drawing.header.get("$INSUNITS", 0)
    if units != 4:
        notes.append(
            f"$INSUNITS = {units}: el calco se muestra en las unidades del archivo, sin escalar"
        )

    xs = [x for shapes in by_layer.values() for s in shapes for x, _ in s.points]
    ys = [y for shapes in by_layer.values() for s in shapes for _, y in s.points]
    if xs:
        minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
    else:
        minx = miny = 0.0
        maxx = maxy = 1.0
    span = max(maxx - minx, maxy - miny, 1.0)
    pad = span * 0.02
    stroke = span / 800
    view_x, view_y = minx - pad, -(maxy + pad)
    view_w, view_h = (maxx - minx) + 2 * pad, (maxy - miny) + 2 * pad

    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" '
        f'viewBox="{_f(view_x)} {_f(view_y)} {_f(view_w)} {_f(view_h)}">'
    ]
    entities = 0
    for layer in sorted(by_layer):
        parts.append(
            f'<g id="layer-{_attr(layer)}" data-layer="{_attr(layer)}" '
            f'fill="none" stroke="#000" stroke-width="{_f(stroke)}">'
        )
        for shape in by_layer[layer]:
            parts.append(f'<path d="{_path_d(shape)}"/>')
            entities += 1
        parts.append("</g>")
    parts.append("</svg>")
    return Calco(
        svg="\n".join(parts) + "\n",
        layers=sorted(by_layer),
        entities=entities,
        read_notes=notes,
    )


def _attr(value: str) -> str:
    return escape(value, QUOTE_ENTITIES)


def _f(value: float) -> str:
    text = f"{value:.6f}".rstrip("0").rstrip(".")
    return "0" if text in ("", "-0") else text


def _path_d(shape: Shape) -> str:
    (x0, y0), *rest = shape.points
    body = "".join(f"L{_f(x)} {_f(-y)}" for x, y in rest)
    return f"M{_f(x0)} {_f(-y0)}{body}{'Z' if shape.closed else ''}"


def _shapes(entity: Any) -> list[Shape]:
    kind = entity.dxftype()
    if kind == "LINE":
        s, e = entity.dxf.start, entity.dxf.end
        return [Shape([(s.x, s.y), (e.x, e.y)])]
    if kind == "LWPOLYLINE":
        pts = [(float(x), float(y)) for x, y, *_ in entity.get_points("xyb")]
        return [Shape(pts, closed=bool(entity.is_closed))] if len(pts) >= 2 else []
    if kind == "POLYLINE":
        pts = [(float(v.dxf.location.x), float(v.dxf.location.y)) for v in entity.vertices]
        return [Shape(pts)] if len(pts) >= 2 else []
    if kind == "CIRCLE":
        c, r = entity.dxf.center, float(entity.dxf.radius)
        circle = [(c.x + r * math.cos(t), c.y + r * math.sin(t)) for t in _angles(0.0, 2 * math.pi)]
        return [Shape(circle, closed=True)]
    if kind == "ARC":
        c, r = entity.dxf.center, float(entity.dxf.radius)
        start = math.radians(float(entity.dxf.start_angle))
        end = math.radians(float(entity.dxf.end_angle))
        if end <= start:
            end += 2 * math.pi
        arc = [(c.x + r * math.cos(t), c.y + r * math.sin(t)) for t in _angles(start, end)]
        return [Shape(arc)]
    return []


def _angles(start: float, end: float) -> list[float]:
    steps = max(2, int(ARC_SEGMENTS * (end - start) / (2 * math.pi)) + 1)
    return [start + (end - start) * i / steps for i in range(steps + 1)]
