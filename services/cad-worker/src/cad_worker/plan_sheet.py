"""Lámina del plano: DXF y PDF a escala para la app de croquis.

La app manda las figuras ya resueltas por `plan-core` (`planSheet`), las mismas que muestra en
pantalla, junto con el documento del plano. Aquí se escriben como un DXF limpio (contornos de muro
cortados en los vanos, cotas reales, equipos como bloques) con una lámina lista para imprimir. El
PDF se dibuja desde ese mismo DXF (D29), así los dos archivos muestran siempre lo mismo.

El modelo usa Y hacia abajo y el DXF hacia arriba (D31): `_up` es el único lugar que invierte el
eje, y `sheet_errors` compara lo exportado contra el documento para que nunca salga espejado.

El lugar y el tamaño de cada texto también vienen resueltos (`text` de cada equipo y de cada cota,
`packages/plan-core/src/labels.ts`): aquí se dibujan tal cual, no se vuelve a decidir nada.

Capas (D17), una por tipo de cosa:

- `A-MURO`, `A-MURO-NUEVO`, `A-MURO-DEMOLER`: contorno y relleno de muros, cortados en los vanos.
- `A-VANO`: todos los vanos con su símbolo: puertas (hoja y barrido), ventanas (vidrios) y pasos.
- `A-CENEFA`: cenefas. `E-EQUIPO`: equipos. `A-COTA`: cotas.
- `A-TEXTO`: nombres de equipos con su línea guía, y nombres de recintos.
- `I-AGUA-FRIA`, `I-AGUA-CALIENTE`, `I-DESAGUE`, `I-GAS`, `I-ELECTRICIDAD`, `I-EXTRACCION`: puntos
  de instalaciones, cada uno con su código. `A-NIVEL`: pisos a distinta altura, rampas y gradas.
  Estas capas solo se crean si el plano tiene algo de eso.
- `A-LAMINA`: marco, viñeta y leyenda. `A-VISTA`: borde de la vista del plano en la lámina. No se
  imprime y no tiene que ver con las ventanas del plano (antes se llamaba `A-VENTANA`).
"""

from __future__ import annotations

import io
import json
import math
import os
import re
import sys
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from shapely import Polygon, set_precision, unary_union
from shapely.geometry import LineString, MultiPolygon
from shapely.geometry import Point as ShapelyPoint
from shapely.geometry.base import BaseGeometry

from cad_worker.dxf_export import LAYER_COLOR, WALL_LAYER
from cad_worker.ezdxf_api import ezdxf
from cad_worker.model import Point, check_doc, opening_segment

MAX_INPUT_BYTES = 10 * 1024 * 1024
LAYOUT = "Lámina"
DOC_KEY = "ARQUIAGENT_DOC"
XRECORD_CHUNK = 250
GRID_MM = 0.01
SLACK_MM = 0.1  # lo que el redondeo a GRID_MM puede correr una cara: en muros largos suma área
TOL_MM2 = 100.0  # 1 cm²: muy por debajo de cualquier muro

TEXT_STYLE = "ARQ"
TITLE_STYLE = "ARQ-TITULO"
DIM_STYLE = "ARQ"
DASHED = "ARQ-SEGMENTADA"
FONTS = Path(__file__).parent / "fonts"
PDF_FONTS = {TEXT_STYLE: "BarlowSemiCondensed-Medium.ttf", TITLE_STYLE: "Barlow-SemiBold.ttf"}
CAP_RATIO = 0.7  # el DXF mide la mayúscula; la pantalla, el cuerpo de la letra
LINE_RATIO = 1.15

SHEET_LAYER = "A-LAMINA"
VIEW_LAYER = "A-VISTA"
# Grosor impreso, en centésimas de mm.
LINEWEIGHT = {
    "A-MURO": 35,
    "A-MURO-NUEVO": 35,
    "A-MURO-DEMOLER": 25,
    "A-VANO": 18,
    "A-CENEFA": 25,
    "E-EQUIPO": 25,
    "A-COTA": 13,
    "A-TEXTO": 18,
    SHEET_LAYER: 35,
}
LEVEL_LAYER = "A-NIVEL"
CODE_RATIO = 1.33  # letra del código según el radio de su círculo
# Capa, color y nombre de cada instalación, en el orden de la simbología.
SERVICE: dict[str, tuple[str, int, str]] = {
    "water_cold": ("I-AGUA-FRIA", 5, "agua fría"),
    "water_hot": ("I-AGUA-CALIENTE", 1, "agua caliente"),
    "drain": ("I-DESAGUE", 34, "desagüe"),
    "gas": ("I-GAS", 40, "gas"),
    "power": ("I-ELECTRICIDAD", 30, "electricidad"),
    "exhaust": ("I-EXTRACCION", 8, "extracción"),
}
# Un muro existente manda sobre uno nuevo, y los dos sobre lo que se va a demoler.
WALL_ORDER = ("existing", "new", "demolish")
WALL_NAME = {
    "existing": "Muro existente",
    "new": "Muro nuevo",
    "demolish": "Muro por demoler",
}


class SheetError(ValueError):
    """Los datos no alcanzan para dibujar la lámina, o lo dibujado no calza con el plano."""


# ---------- Geometría ----------


def _up(point: dict[str, Any]) -> Point:
    return (float(point["x"]), -float(point["y"]))


def _polygon(points: list[Point]) -> BaseGeometry:
    return set_precision(Polygon(points), GRID_MM)


def _opening_cut(gap: list[dict[str, Any]]) -> BaseGeometry:
    """Corte del vano, un poco más ancho que el muro para no dejar restos en sus caras."""
    a, b, c, d = (_up(p) for p in gap)
    middle_start = ((a[0] + d[0]) / 2, (a[1] + d[1]) / 2)
    middle_end = ((b[0] + c[0]) / 2, (b[1] + c[1]) / 2)
    half = math.dist(a, d) / 2 + 1
    cut = LineString([middle_start, middle_end]).buffer(half, cap_style="flat")
    return set_precision(cut, GRID_MM)


def _wall_regions(drawing: dict[str, Any]) -> dict[str, BaseGeometry]:
    cuts = unary_union([_opening_cut(item["gap"]) for item in drawing["openings"]])
    regions: dict[str, BaseGeometry] = {}
    taken: BaseGeometry = Polygon()
    for kind in WALL_ORDER:
        shapes = [
            _polygon([_up(p) for p in shape])
            for wall in drawing["walls"]
            if wall["kind"] == kind
            for shape in [wall["polygon"], *([] if kind == "demolish" else wall["joints"])]
        ]
        if not shapes:
            continue
        region = unary_union(shapes, grid_size=GRID_MM).difference(taken, grid_size=GRID_MM)
        taken = unary_union([taken, region], grid_size=GRID_MM)
        regions[kind] = region.difference(cuts, grid_size=GRID_MM)
    return regions


def _polygons(region: BaseGeometry) -> list[Polygon]:
    parts = region.geoms if isinstance(region, MultiPolygon) else [region]
    return [p for p in parts if isinstance(p, Polygon) and p.area > 1]


def _ring(coords: Any) -> list[Point]:
    """Vértices sin el cierre repetido y sin puntos intermedios en una misma recta."""
    points = [(float(x), float(y)) for x, y in coords][:-1]
    kept: list[Point] = []
    for index, point in enumerate(points):
        before, after = points[index - 1], points[(index + 1) % len(points)]
        turn = (point[0] - before[0]) * (after[1] - point[1]) - (point[1] - before[1]) * (
            after[0] - point[0]
        )
        if abs(turn) > 1e-6 * max(math.dist(before, point) * math.dist(point, after), 1):
            kept.append(point)
    return kept


# ---------- DXF ----------


def build_dxf(payload: dict[str, Any]) -> Any:
    doc, sheet = payload["doc"], payload["sheet"]
    check_doc(doc)
    drawing, scale = sheet["drawing"], float(sheet["scale"])
    dxf = ezdxf.new("R2018", setup=False)
    dxf.header["$INSUNITS"] = 4  # milímetros
    dxf.header["$MEASUREMENT"] = 1  # métrico
    dxf.header["$PSLTSCALE"] = 0  # los segmentos ya vienen medidos para esta escala
    _add_resources(dxf, scale, float(drawing["text_mm"]))
    msp: Any = dxf.modelspace()
    regions = _wall_regions(drawing)
    _draw_levels(dxf, msp, drawing)
    _draw_walls(msp, regions, scale)
    _draw_openings(msp, drawing, regions)
    _draw_soffits(msp, drawing)
    _draw_equipment(dxf, msp, drawing)
    _draw_services(dxf, msp, drawing)
    _draw_dims(msp, drawing)
    _draw_notes(msp, drawing)
    _draw_sheet(dxf, payload)
    _embed(dxf, doc)
    return dxf


def _add_resources(dxf: Any, scale: float, text_mm: float) -> None:
    for layer, color in {**LAYER_COLOR, SHEET_LAYER: 7}.items():
        dxf.layers.add(layer, color=color, lineweight=LINEWEIGHT[layer])
    dxf.layers.add(VIEW_LAYER, color=8, plot=False)
    dash, gap = 2.5 * scale, 1.25 * scale
    dxf.linetypes.add(DASHED, [dash + gap, dash, -gap], description="Segmentada __ __ __")
    for name in ("A-MURO-DEMOLER", "A-CENEFA"):
        dxf.layers.get(name).dxf.linetype = DASHED
    # Arial está en casi todos los computadores; angosta ocupa lo mismo que la letra del PDF.
    dxf.styles.add(TEXT_STYLE, font="arial.ttf", dxfattribs={"width": 0.85})
    dxf.styles.add(TITLE_STYLE, font="arialbd.ttf", dxfattribs={"width": 0.95})
    style: Any = dxf.dimstyles.duplicate_entry("Standard", DIM_STYLE)
    style.dxf.dimtxsty = TEXT_STYLE
    style.dxf.dimtxt = text_mm * CAP_RATIO
    style.dxf.dimscale = 1
    style.dxf.dimlfac = 0.001  # el dibujo está en mm y las cotas se leen en metros
    style.dxf.dimdec = 2
    style.dxf.dimdsep = ord(",")
    style.dxf.dimzin = 0
    style.dxf.dimlunit = 2
    style.dxf.dimtad = 1
    style.dxf.dimgap = text_mm * 0.22
    style.dxf.dimtih = 0
    style.dxf.dimtoh = 0
    style.dxf.dimtix = 1
    style.dxf.dimtofl = 1
    style.dxf.dimexo = text_mm * 0.25
    style.dxf.dimexe = text_mm * 0.3
    style.dxf.dimdle = 0
    style.dxf.dimasz = text_mm * 0.45
    style.set_arrows(blk="ARCHTICK", blk1="ARCHTICK", blk2="ARCHTICK")


def _draw_walls(msp: Any, regions: dict[str, BaseGeometry], scale: float) -> None:
    for kind, region in regions.items():
        layer = WALL_LAYER[kind]
        for polygon in _polygons(region):
            rings = [_ring(polygon.exterior.coords)]
            rings += [_ring(hole.coords) for hole in polygon.interiors]
            if kind != "demolish":
                _fill(msp, rings, layer, kind, scale)
            for ring in rings:
                msp.add_lwpolyline(ring, close=True, dxfattribs={"layer": layer})


def _fill(space: Any, rings: list[list[Point]], layer: str, kind: str, scale: float) -> None:
    hatch = space.add_hatch(dxfattribs={"layer": layer, "lineweight": 13})
    if kind == "existing":
        hatch.set_solid_fill(color=256, style=0)
    else:
        # Líneas a 45° separadas 1,5 mm en el papel.
        step = 1.5 * scale * math.sqrt(0.5)
        hatch.set_pattern_fill(
            "ARQ_NUEVO", color=256, definition=[[45.0, (0.0, 0.0), (-step, step), []]], style=0
        )
    for index, ring in enumerate(rings):
        hatch.paths.add_polyline_path(ring, is_closed=True, flags=1 if index == 0 else 0)


def _draw_openings(msp: Any, drawing: dict[str, Any], regions: dict[str, BaseGeometry]) -> None:
    outline = unary_union([region.boundary for region in regions.values()]).buffer(0.1)
    attribs = {"layer": "A-VANO"}
    for opening in drawing["openings"]:
        for start, end in opening["lines"]:
            a, b = _up(start), _up(end)
            # Las jambas ya las dibuja el contorno del muro.
            if not outline.covers(LineString([a, b])):
                msp.add_line(a, b, dxfattribs=attribs)
        for arc in opening["arcs"]:
            center = _up(arc["center"])
            start_angle = _angle(center, _up(arc["from"]))
            end_angle = _angle(center, _up(arc["to"]))
            if (end_angle - start_angle) % 360 > 180:
                start_angle, end_angle = end_angle, start_angle
            msp.add_arc(center, float(arc["radius"]), start_angle, end_angle, dxfattribs=attribs)


def _angle(center: Point, point: Point) -> float:
    return math.degrees(math.atan2(point[1] - center[1], point[0] - center[0]))


def _draw_soffits(msp: Any, drawing: dict[str, Any]) -> None:
    for soffit in drawing["soffits"]:
        points = [_up(p) for p in soffit["polygon"]]
        msp.add_lwpolyline(points, close=True, dxfattribs={"layer": "A-CENEFA"})


def _draw_equipment(dxf: Any, msp: Any, drawing: dict[str, Any]) -> None:
    """Cada equipo es un bloque con su nombre adentro: se mueve o se copia como una sola pieza."""
    for index, item in enumerate(drawing["equipment"], start=1):
        block = dxf.blocks.new(f"EQ-{index:02d}-{_slug(item['label'])}")
        hw, hd = float(item["w"]) / 2, float(item["d"]) / 2
        attribs = {"layer": "E-EQUIPO"}
        if item["overhead"]:
            attribs["linetype"] = DASHED
        block.add_lwpolyline(
            [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)], close=True, dxfattribs=attribs
        )
        rotation = -float(item["rotation"])
        center, text = _up(item["center"]), item["text"]
        _add_lines(
            block,
            text["lines"],
            _turn(_minus(_up(text["at"]), center), -rotation),
            size=float(text["size"]),
            angle=-float(text["angle"]) - rotation,
        )
        if text.get("leader"):
            start, end = (_turn(_minus(_up(p), center), -rotation) for p in text["leader"])
            _add_leader(block, start, end, size=float(text["size"]))
        msp.add_blockref(block.name, center, dxfattribs={"layer": "E-EQUIPO", "rotation": rotation})


def _draw_levels(dxf: Any, msp: Any, drawing: dict[str, Any]) -> None:
    """Contorno de cada piso a distinta altura, con sus gradas, hacia dónde baja y cuánto."""
    levels = drawing.get("levels", [])
    if not levels:
        return
    dxf.layers.add(LEVEL_LAYER, color=9, lineweight=18)
    attribs = {"layer": LEVEL_LAYER}
    for level in levels:
        msp.add_lwpolyline([_up(p) for p in level["polygon"]], close=True, dxfattribs=attribs)
        for start, end in level["lines"]:
            msp.add_line(_up(start), _up(end), dxfattribs=attribs)
        text = level["text"]
        size = float(text["size"])
        for start, end in level["arrows"]:
            _add_arrow(msp, _up(start), _up(end), size=size, layer=LEVEL_LAYER)
        _add_lines(msp, [text["value"]], _up(text["at"]), size=size, layer=LEVEL_LAYER)


def _add_arrow(space: Any, start: Point, end: Point, *, size: float, layer: str) -> None:
    attribs = {"layer": layer, "lineweight": 13}
    space.add_line(start, end, dxfattribs=attribs)
    back = math.radians(_angle(end, start))
    for side in (-0.4, 0.4):
        tip = (
            end[0] + math.cos(back + side) * size * 0.7,
            end[1] + math.sin(back + side) * size * 0.7,
        )
        space.add_line(end, tip, dxfattribs=attribs)


def _draw_services(dxf: Any, msp: Any, drawing: dict[str, Any]) -> None:
    """Un punto donde está de verdad y, al lado, un círculo con su código.

    No son bloques: en este archivo un bloque es siempre un equipo (`sheet_errors`).
    """
    services = drawing.get("services", [])
    used = {item["service"] for item in services}
    for layer, color, _ in (SERVICE[kind] for kind in SERVICE if kind in used):
        dxf.layers.add(layer, color=color, lineweight=25)
    for item in services:
        layer = SERVICE[item["service"]][0]
        attribs: dict[str, Any] = {"layer": layer}
        if item["state"] == "demolish":
            attribs["linetype"] = DASHED
        at, center, radius = _up(item["at"]), _up(item["center"]), float(item["radius"])
        if item.get("run"):
            msp.add_lwpolyline([_up(p) for p in item["run"]], close=True, dxfattribs=attribs)
        elif math.dist(at, center) > 1:
            _add_dot(msp, at, radius * 0.2, attribs)
            msp.add_point(at, dxfattribs={"layer": layer})
            _line_out(msp, center, at, radius, attribs)
        for start, end in item["links"]:
            _line_out(msp, _up(start), _up(end), radius, {**attribs, "lineweight": 13})
        msp.add_circle(center, radius, dxfattribs=attribs)
        _add_lines(msp, [item["code"]], center, size=radius * CODE_RATIO, layer=layer)


def _line_out(space: Any, center: Point, to: Point, radius: float, attribs: dict[str, Any]) -> None:
    """Línea que parte en el borde del círculo, para no tachar su código."""
    length = math.dist(center, to)
    if length <= radius:
        return
    part = radius / length
    start = (center[0] + (to[0] - center[0]) * part, center[1] + (to[1] - center[1]) * part)
    space.add_line(start, to, dxfattribs=attribs)


def _add_dot(space: Any, at: Point, radius: float, attribs: dict[str, Any]) -> None:
    dot = space.add_hatch(dxfattribs={"layer": attribs["layer"]})
    dot.set_solid_fill(color=256, style=0)
    dot.paths.add_edge_path().add_arc(at, radius=radius, start_angle=0, end_angle=360)


def _add_leader(space: Any, start: Point, end: Point, *, size: float) -> None:
    """Línea guía del equipo a su nombre, con un punto en el lado del equipo."""
    attribs = {"layer": "A-TEXTO", "lineweight": 13}
    space.add_line(start, end, dxfattribs=attribs)
    dot = space.add_hatch(dxfattribs=attribs)
    dot.set_solid_fill(color=256, style=0)
    dot.paths.add_edge_path().add_arc(start, radius=size * 0.12, start_angle=0, end_angle=360)


def _minus(p: Point, q: Point) -> Point:
    return (p[0] - q[0], p[1] - q[1])


def _turn(point: Point, degrees: float) -> Point:
    cos, sin = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    return (point[0] * cos - point[1] * sin, point[0] * sin + point[1] * cos)


def _add_lines(
    space: Any,
    lines: list[str],
    center: Point,
    *,
    size: float,
    angle: float = 0.0,
    layer: str = "A-TEXTO",
) -> None:
    """Renglones centrados en un punto, con el mismo reparto que usa la pantalla."""
    across = math.radians(angle - 90)
    for index, line in enumerate(lines):
        down = size * (0.35 + LINE_RATIO * (index - (len(lines) - 1) / 2))
        at = (center[0] + math.cos(across) * down, center[1] + math.sin(across) * down)
        _text(space, line, at, size=size, angle=angle, layer=layer)


def _text(
    space: Any,
    text: str,
    at: Point,
    *,
    size: float,
    angle: float = 0.0,
    align: str = "CENTER",
    style: str = TEXT_STYLE,
    layer: str = "A-TEXTO",
) -> None:
    entity = space.add_text(
        " ".join(text.split()),
        height=size * CAP_RATIO,
        rotation=angle,
        dxfattribs={"layer": layer, "style": style},
    )
    entity.set_placement(at, align=ezdxf.enums.TextEntityAlignment[align])


def _draw_dims(msp: Any, drawing: dict[str, Any]) -> None:
    for dim in drawing["dims"]:
        a, b, line_a = _up(dim["a"]), _up(dim["b"]), _up(dim["line_a"])
        length = math.dist(a, b)
        if length == 0:
            continue
        # Se lee desde abajo o desde la derecha: la cota va siempre en ese sentido.
        if not -89.99 < _angle(a, b) <= 90.01:
            a, b, line_a = b, a, _up(dim["line_b"])
        normal = (-(b[1] - a[1]) / length, (b[0] - a[0]) / length)
        distance = (line_a[0] - a[0]) * normal[0] + (line_a[1] - a[1]) * normal[1]
        value = float(dim["value"])
        shown = metres(value)
        text = dim["text"]
        override: dict[str, Any] = {"dimtxt": float(text["size"]) * CAP_RATIO}
        if len(shown.partition(",")[2]) == 3:
            override["dimdec"] = 3
        builder = msp.add_aligned_dim(
            p1=a,
            p2=b,
            distance=distance,
            # Una cota escrita a mano que no sale del dibujo se muestra tal cual.
            text="<>" if abs(value - length) < 0.5 else shown,
            dimstyle=DIM_STYLE,
            override=override,
            dxfattribs={"layer": "A-COTA"},
        )
        if text["moved"]:
            # En un tramo corto el número va corrido, para no pisar al de al lado.
            builder.set_location(_up(text["at"]))
        builder.render()


def _draw_notes(msp: Any, drawing: dict[str, Any]) -> None:
    size = float(drawing["text_mm"])
    for note in drawing["notes"]:
        x, y = _up(note["at"])
        _text(msp, note["text"], (x, y), size=size * 1.15)
        if "area_m2" in note:
            _text(msp, square_metres(float(note["area_m2"])), (x, y - size * 1.2), size=size)


def metres(mm: float) -> str:
    """Metros con coma, como se anotan en el croquis: 5,20. Con milímetros sueltos, 3 decimales."""
    digits = 2 if abs(mm / 10 - round(mm / 10)) < 0.05 else 3
    return f"{mm / 1000:.{digits}f}".replace(".", ",")


def square_metres(value: float) -> str:
    return f"{value:.1f} m²".replace(".", ",")


def _slug(text: str) -> str:
    plain = text.upper().translate(str.maketrans("ÁÉÍÓÚÜÑ", "AEIOUUN"))
    return re.sub(r"[^A-Z0-9]+", "-", plain).strip("-")[:40] or "EQUIPO"


# ---------- Lámina ----------


def _draw_sheet(dxf: Any, payload: dict[str, Any]) -> None:
    sheet, title = payload["sheet"], payload["title"]
    paper, window, scale = sheet["paper"], sheet["window"], float(sheet["scale"])
    width, height, margin = float(paper["width"]), float(paper["height"]), float(sheet["margin"])
    layout: Any = dxf.layout("Layout1")
    dxf.layouts.rename("Layout1", LAYOUT)
    layout.page_setup(
        size=(width, height), margins=(0, 0, 0, 0), units="mm", scale=(1, 1), name=paper["name"]
    )
    bounds = sheet["drawing"]["bounds"]
    center = (
        (float(bounds["min_x"]) + float(bounds["max_x"])) / 2,
        -(float(bounds["min_y"]) + float(bounds["max_y"])) / 2,
    )
    layout.add_viewport(
        center=(
            float(window["x"]) + float(window["width"]) / 2,
            float(window["y"]) + float(window["height"]) / 2,
        ),
        size=(float(window["width"]), float(window["height"])),
        view_center_point=center,
        view_height=float(window["height"]) * scale,
        dxfattribs={"layer": VIEW_LAYER},
    )
    frame = {"layer": SHEET_LAYER}
    left, right, bottom, top = margin, width - margin, margin, height - margin
    layout.add_lwpolyline(
        [(left, bottom), (right, bottom), (right, top), (left, top)], close=True, dxfattribs=frame
    )
    strip = bottom + float(sheet["title_height"])
    layout.add_line((left, strip), (right, strip), dxfattribs=frame)
    _draw_title(layout, sheet, title, left, right, bottom, strip)
    _draw_legend(layout, sheet, left, right, strip)


def _draw_title(
    layout: Any,
    sheet: dict[str, Any],
    title: dict[str, Any],
    left: float,
    right: float,
    bottom: float,
    top: float,
) -> None:
    cells = [
        ("Escala", f"1:{sheet['scale']:g}", 24.0),
        ("Papel", str(sheet["paper"]["name"]), 20.0),
        ("Versión", str(title["version"]), 20.0),
        ("Fecha", str(title["date"]), 30.0),
        ("Estado", str(title["status"]), 30.0),
    ]
    company = str(title.get("company") or "")
    x = left
    if company:
        wide = min(70.0, 12 + len(company) * 3.4)
        _fitted(layout, company, (x + 5, bottom + 7), wide - 10, 6.0, TITLE_STYLE)
        x += wide
        layout.add_line((x, bottom), (x, top), dxfattribs={"layer": SHEET_LAYER})
    edge = right
    for name, value, wide in reversed(cells):
        edge -= wide
        layout.add_line((edge, bottom), (edge, top), dxfattribs={"layer": SHEET_LAYER})
        _cell(layout, name, value, edge, wide, bottom, top, 4.6)
    _cell(layout, "Plano", str(title["name"]), x, edge - x, bottom, top, 6.0)


def _cell(
    layout: Any,
    name: str,
    value: str,
    x: float,
    wide: float,
    bottom: float,
    top: float,
    size: float,
) -> None:
    _text(layout, name, (x + 3, top - 5), size=2.9, align="LEFT", layer=SHEET_LAYER)
    _fitted(layout, value, (x + 3, bottom + 5), wide - 6, size, TITLE_STYLE)


def _fitted(layout: Any, text: str, at: Point, wide: float, size: float, style: str) -> None:
    fits = min(size, wide / (max(len(text), 1) * 0.56))
    _text(layout, text, at, size=fits, align="LEFT", style=style, layer=SHEET_LAYER)


def draw_ruler(layout: Any, scale: float, left: float, strip: float) -> float:
    """Regla gráfica: sirve aunque impriman el PDF a otro tamaño. Devuelve su altura en el papel."""
    attribs = {"layer": SHEET_LAYER, "lineweight": 18}
    small = (0.05, 0.1, 0.2, 0.25, 0.5) if scale < 50 else ()
    sizes = (*small, 1, 2, 5, 10, 20, 50)
    step = next(m for m in sizes if m * 1000 / scale >= 10) * 1000 / scale
    x0, y0 = left + 4, strip + 3
    for index in range(4):
        x = x0 + index * step
        corners = [(x, y0), (x + step, y0), (x + step, y0 + 1.4), (x, y0 + 1.4)]
        layout.add_lwpolyline(corners, close=True, dxfattribs=attribs)
        if index % 2 == 0:
            hatch = layout.add_hatch(dxfattribs=attribs)
            hatch.set_solid_fill(color=256, style=0)
            hatch.paths.add_polyline_path(corners, is_closed=True)
    for index in (0, 2, 4):
        label = f"{index * step * scale / 1000:g}".replace(".", ",")
        if index == 4:
            label += " m"
        x = x0 + index * step
        _text(layout, label, (x, y0 + 2.6), size=2.9, layer=SHEET_LAYER)
    return y0


def _draw_legend(
    layout: Any, sheet: dict[str, Any], left: float, right: float, strip: float
) -> None:
    """La regla y qué es cada muro."""
    scale = float(sheet["scale"])
    attribs = {"layer": SHEET_LAYER, "lineweight": 18}
    y0 = draw_ruler(layout, scale, left, strip)

    kinds = {wall["kind"] for wall in sheet["drawing"]["walls"]}
    kinds = set() if kinds == {"existing"} else kinds
    x = right - 4
    for kind in reversed([k for k in WALL_ORDER if k in kinds]):
        _text(layout, WALL_NAME[kind], (x, y0), size=2.9, align="RIGHT", layer=SHEET_LAYER)
        x -= len(WALL_NAME[kind]) * 1.35 + 10
        corners = [(x, y0 - 0.4), (x + 9, y0 - 0.4), (x + 9, y0 + 2.4), (x, y0 + 2.4)]
        if kind == "demolish":
            _dashes(layout, corners, attribs)
        else:
            layout.add_lwpolyline(corners, close=True, dxfattribs=attribs)
            _fill(layout, [corners], SHEET_LAYER, kind, 1.0)
        x -= 5
    _text(
        layout,
        "Cotas en metros. Equipos referenciales, por confirmar con ficha técnica.",
        (right - 4, y0 + (4.5 if kinds else 0)),
        size=2.9,
        align="RIGHT",
        layer=SHEET_LAYER,
    )

    codes = {item["service"]: item["code"] for item in sheet["drawing"].get("services", [])}
    if codes:
        # Va en una línea propia, justo debajo del plano (`planSheet` le deja el lugar).
        names = [f"{codes[kind]} {SERVICE[kind][2]}" for kind in SERVICE if kind in codes]
        _text(
            layout,
            "Instalaciones referenciales: " + "  ·  ".join(names),
            (right - 4, float(sheet["window"]["y"]) - 4.6),
            size=2.9,
            align="RIGHT",
            layer=SHEET_LAYER,
        )


def _dashes(layout: Any, corners: list[Point], attribs: dict[str, Any]) -> None:
    """Borde segmentado en el papel: la línea del plano está medida para el modelo, no para aquí."""
    for index, start in enumerate(corners):
        end = corners[(index + 1) % len(corners)]
        length = math.dist(start, end)
        count = max(1, round(length / 2))
        for part in range(count):
            a, b = part / count, (part + 0.6) / count
            layout.add_line(
                (start[0] + (end[0] - start[0]) * a, start[1] + (end[1] - start[1]) * a),
                (start[0] + (end[0] - start[0]) * b, start[1] + (end[1] - start[1]) * b),
                dxfattribs=attribs,
            )


# ---------- Documento original dentro del DXF ----------


def _embed(dxf: Any, doc: dict[str, Any]) -> None:
    """Guarda el plano completo en el archivo: al volver a importarlo no se pierde nada."""
    text = json.dumps(doc, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    record = dxf.rootdict.add_xrecord(DOC_KEY)
    record.reset([(1, text[i : i + XRECORD_CHUNK]) for i in range(0, len(text), XRECORD_CHUNK)])


def embedded_doc(dxf: Any) -> dict[str, Any] | None:
    record = dxf.rootdict.get(DOC_KEY)
    if record is None:
        return None
    doc: dict[str, Any] = json.loads("".join(str(tag.value) for tag in record.tags))
    return doc


# ---------- Control de lo exportado ----------


def sheet_errors(dxf: Any, doc: dict[str, Any]) -> list[str]:
    """Compara el DXF ya escrito con el documento, sin usar las figuras que mandó la app."""
    errors: list[str] = []
    auditor = dxf.audit()
    if auditor.has_errors:
        errors.append(f"el DXF tiene {len(auditor.errors)} errores de formato")
    if embedded_doc(dxf) != doc:
        errors.append("el plano guardado dentro del DXF no es el mismo")
    collections = check_doc(doc)
    msp = dxf.modelspace()
    walls = collections["walls"].values()
    expected = unary_union([_wall_shape(wall) for wall in walls])
    ends = [ShapelyPoint(_up(wall[end])) for wall in walls for end in ("a", "b")]
    thickest = max((float(wall["thickness"]) for wall in walls), default=0.0)
    corners = unary_union([end.buffer(thickest * 2.1) for end in ends])
    cuts = []
    for opening in collections["openings"].values():
        (x1, y1), (x2, y2) = opening_segment(collections, opening)
        half = float(collections["walls"][opening["wall_id"]]["thickness"]) / 2 + 1
        cuts.append(LineString([(x1, -y1), (x2, -y2)]).buffer(half, cap_style="flat"))
    expected = expected.difference(unary_union(cuts))
    drawn = _drawn_walls(msp)
    if expected.difference(drawn.buffer(SLACK_MM)).area > TOL_MM2:
        errors.append("faltan muros en el DXF")
    if drawn.difference(expected.buffer(SLACK_MM)).difference(corners).area > TOL_MM2:
        errors.append("sobran muros en el DXF")
    inserts = [entity.dxf.insert for entity in msp.query("INSERT")]
    placed = sorted((round(at.x, 2), round(at.y, 2)) for at in inserts)
    wanted = sorted(
        (round(x, 2), round(y, 2))
        for x, y in (_up(item["position"]) for item in collections["equipment"].values())
    )
    if placed != wanted:
        errors.append("los equipos del DXF no están donde dice el plano")
    if not _services_match(msp, collections["walls"], doc.get("services", {})):
        errors.append("las instalaciones del DXF no están donde dice el plano")
    if not _levels_match(msp, doc.get("floor_levels", {})):
        errors.append("faltan desniveles en el DXF")
    return errors


def _services_match(msp: Any, walls: dict[str, Any], services: dict[str, Any]) -> bool:
    wanted: list[tuple[str, Point]] = []
    for item in services.values():
        layer, host = SERVICE[item["service"]][0], item["host"]
        if item.get("run"):
            a, b = _up(host["at"]), _up(item["run"]["to"])
            wanted.append((layer, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)))
        elif host["on"] == "wall":
            wanted.append((layer, _on_wall(walls[host["wall_id"]], host)))
        else:
            wanted.append((layer, _up(host["at"])))
    layers = {layer for layer, _, _ in SERVICE.values()}
    circles: list[str] = []
    marks: list[tuple[str, Point]] = []
    for entity in msp.query("POINT CIRCLE LWPOLYLINE"):
        if entity.dxf.layer not in layers:
            continue
        kind = entity.dxftype()
        if kind == "CIRCLE":
            circles.append(entity.dxf.layer)
        at = (
            entity.dxf.location
            if kind == "POINT"
            else entity.dxf.center
            if kind == "CIRCLE"
            else Polygon([(float(x), float(y)) for x, y in entity.get_points("xy")]).centroid
        )
        marks.append((entity.dxf.layer, (float(at.x), float(at.y))))
    return sorted(circles) == sorted(layer for layer, _ in wanted) and all(
        any(found == layer and math.dist(at, place) < 1 for found, at in marks)
        for layer, place in wanted
    )


def _on_wall(wall: dict[str, Any], host: dict[str, Any]) -> Point:
    """Punto en la cara de un muro. `left` se mira con la Y del plano, que baja."""
    ax, ay, bx, by = (float(wall[end][axis]) for end in ("a", "b") for axis in ("x", "y"))
    length = math.hypot(bx - ax, by - ay)
    ux, uy = (bx - ax) / length, (by - ay) / length
    out = float(wall["thickness"]) / 2 * (1 if host["side"] == "left" else -1)
    along = float(host["offset"])
    return (ax + ux * along - uy * out, -(ay + uy * along + ux * out))


def _levels_match(msp: Any, levels: dict[str, Any]) -> bool:
    drawn = [
        Polygon([(float(x), float(y)) for x, y in line.get_points("xy")])
        for line in msp.query(f'LWPOLYLINE[layer=="{LEVEL_LAYER}"]')
    ]
    return all(
        any(
            shape.symmetric_difference(Polygon([_up(p) for p in level["polygon"]])).area < TOL_MM2
            for shape in drawn
        )
        for level in levels.values()
    )


def _wall_shape(wall: dict[str, Any]) -> BaseGeometry:
    axis = LineString([_up(wall["a"]), _up(wall["b"])])
    return axis.buffer(float(wall["thickness"]) / 2, cap_style="flat")


def _drawn_walls(msp: Any) -> BaseGeometry:
    region: BaseGeometry = Polygon()
    for layer in WALL_LAYER.values():
        # Cada contorno interior quita área: los anillos se combinan por diferencia simétrica.
        part: BaseGeometry = Polygon()
        for line in msp.query(f'LWPOLYLINE[layer=="{layer}"]'):
            ring = Polygon([(float(x), float(y)) for x, y in line.get_points("xy")])
            part = part.symmetric_difference(ring)
        region = region.union(part)
    return region


# ---------- PDF ----------


def render_pdf(dxf: Any, sheet: dict[str, Any], title: dict[str, Any]) -> bytes:
    """Dibuja la lámina del DXF en una página del tamaño exacto del papel."""
    # Los segmentos vienen en mm del modelo. ezdxf los aplica sobre el papel y además los agranda
    # por la escala de la ventana: se compensan las dos cosas.
    dxf.header["$LTSCALE"] = 1 / float(sheet["scale"]) ** 2
    paper = (float(sheet["paper"]["width"]), float(sheet["paper"]["height"]))
    return render_layouts(dxf, [(LAYOUT, paper)], str(title["name"]))


def render_layouts(dxf: Any, layouts: list[tuple[str, tuple[float, float]]], name: str) -> bytes:
    """Una página por lámina, cada una del tamaño exacto de su papel."""
    os.environ.setdefault("MPLBACKEND", "Agg")
    from ezdxf.addons.drawing.config import (
        BackgroundPolicy,
        ColorPolicy,
        Configuration,
    )
    from ezdxf.addons.drawing.frontend import Frontend
    from ezdxf.addons.drawing.matplotlib import MatplotlibBackend
    from ezdxf.addons.drawing.properties import RenderContext
    from ezdxf.fonts.fonts import font_manager
    from matplotlib import pyplot
    from matplotlib.backends.backend_pdf import PdfPages

    font_manager.scan_folder(FONTS)
    for style, font in PDF_FONTS.items():
        dxf.styles.get(style).dxf.font = font
        dxf.styles.get(style).dxf.width = 1.0
    config = Configuration(
        background_policy=BackgroundPolicy.WHITE,
        color_policy=ColorPolicy.BLACK,
        lineweight_scaling=72 / 25.4,  # matplotlib mide en puntos; el DXF, en mm
        min_lineweight=0.3,
        min_dash_length=1e-4,
    )
    output = io.BytesIO()
    metadata = {"Title": name, "Creator": "ArquiAgent", "Producer": None}
    with PdfPages(output, metadata=metadata) as pdf:
        for layout, (width, height) in layouts:
            figure = pyplot.figure(figsize=(width / 25.4, height / 25.4))
            try:
                axes = figure.add_axes((0, 0, 1, 1))
                backend = MatplotlibBackend(axes, adjust_figure=False)
                Frontend(RenderContext(dxf), backend, config=config).draw_layout(
                    dxf.layout(layout), finalize=True
                )
                axes.set_xlim(0, width)
                axes.set_ylim(0, height)
                pdf.savefig(figure)
            finally:
                pyplot.close(figure)
    return output.getvalue()


# ---------- Entrada ----------


def export_sheet(payload: dict[str, Any]) -> bytes:
    """Devuelve los bytes del archivo pedido. Falla antes de entregar algo que no calce."""
    kind = payload.get("format")
    if kind not in ("dxf", "pdf"):
        raise SheetError("formato desconocido")
    with tempfile.TemporaryDirectory(prefix="arquiagent-lamina-") as folder:
        path = Path(folder) / "plano.dxf"
        build_dxf(payload).saveas(path)
        written = ezdxf.readfile(path)
        errors = sheet_errors(written, payload["doc"])
        if errors:
            raise SheetError("; ".join(errors))
        if kind == "dxf":
            return path.read_bytes()
        return render_pdf(written, payload["sheet"], payload["title"])


def main(export: Callable[[dict[str, Any]], bytes] = export_sheet) -> int:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        print("el plano es demasiado grande", file=sys.stderr)
        return 2
    try:
        data = export(json.loads(raw))
    except (SheetError, ValueError, KeyError) as exc:
        print(f"{type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
