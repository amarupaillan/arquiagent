"""Láminas de elevaciones, cortes y fabricación: un DXF con una lámina por vista, y su PDF.

Llegan páginas ya resueltas por `scene-core/drawings`: líneas a la vista, cotas, lista y dónde va
cada cosa en el papel. Aquí solo se escriben. Como en `plan_sheet`, los dibujos traen la Y hacia
abajo y `_up` es el único lugar que la invierte (D31), y el PDF sale de ese mismo DXF (D29).

En el modelo cada vista va en milímetros reales, una al lado de la otra. Capas nuevas:

- `V-CORTE`: lo que atraviesa el corte. `V-VISTA`: lo que se ve de muros, pisos y pilares.
- `V-NIVEL`: alturas y números de la lista.
"""

from __future__ import annotations

import math
import re
import tempfile
from pathlib import Path
from typing import Any

from cad_worker.dxf_export import LAYER_COLOR
from cad_worker.ezdxf_api import ezdxf
from cad_worker.model import Point
from cad_worker.plan_sheet import (
    CAP_RATIO,
    DIM_STYLE,
    LINEWEIGHT,
    SHEET_LAYER,
    TEXT_STYLE,
    TITLE_STYLE,
    VIEW_LAYER,
    SheetError,
    _angle,
    _draw_title,
    _fill,
    _text,
    _up,
    draw_ruler,
    main,
    render_layouts,
)

CUT, SEEN, LEVEL = "V-CORTE", "V-VISTA", "V-NIVEL"
LAYERS = {CUT: (7, 50), SEEN: (8, 18), LEVEL: (3, 13)}
ROLE_LAYER = {"wall": SEEN, "opening": "A-VANO", "soffit": "A-CENEFA", "equipment": "E-EQUIPO"}
MAX_PAGES = 200
# Distancia entre vistas en el modelo, para que ninguna cota pise la de al lado.
APART = 1000.0
SLACK = 0.02


def build_dxf(payload: dict[str, Any]) -> tuple[Any, list[tuple[str, tuple[float, float]]]]:
    pages = payload["pages"]
    if not pages or len(pages) > MAX_PAGES:
        raise SheetError("no hay láminas que dibujar, o son demasiadas")
    dxf = ezdxf.new("R2018", setup=False)
    dxf.header["$INSUNITS"] = 4  # milímetros
    dxf.header["$MEASUREMENT"] = 1  # métrico
    _add_resources(dxf)
    msp: Any = dxf.modelspace()
    layouts: list[tuple[str, tuple[float, float]]] = []
    x = 0.0
    for index, page in enumerate(pages):
        name = _layout_name(str(page["name"]), [name for name, _ in layouts])
        if index == 0:
            layout: Any = dxf.layout("Layout1")
            dxf.layouts.rename("Layout1", name)
        else:
            layout = dxf.layouts.new(name)
        width, height = float(page["paper"]["width"]), float(page["paper"]["height"])
        layouts.append((name, (width, height)))
        layout.page_setup(
            size=(width, height),
            margins=(0, 0, 0, 0),
            units="mm",
            scale=(1, 1),
            name=page["paper"]["name"],
        )
        for view in page["views"]:
            bounds = view["drawing"]["bounds"]
            shift = x - float(bounds["min_x"])
            _draw_view(msp, view, shift)
            _add_viewport(layout, view, shift)
            x += float(bounds["max_x"]) - float(bounds["min_x"]) + APART
        _draw_page(layout, page, payload["title"])
    return dxf, layouts


def _layout_name(name: str, taken: list[str]) -> str:
    """Sin los signos que el DXF no acepta en el nombre de una lámina, y sin repetir."""
    base = " ".join(re.sub(r'[<>/\\":;?*|=`,]', " ", name).split())[:60] or "Lámina"
    used = {other.lower() for other in taken}
    options = [base, *(f"{base} ({number})" for number in range(2, MAX_PAGES + 2))]
    return next(option for option in options if option.lower() not in used)


def _add_resources(dxf: Any) -> None:
    for layer in ("A-VANO", "A-CENEFA", "E-EQUIPO", "A-COTA", "A-TEXTO"):
        dxf.layers.add(layer, color=LAYER_COLOR[layer], lineweight=LINEWEIGHT[layer])
    dxf.layers.add(SHEET_LAYER, color=7, lineweight=LINEWEIGHT[SHEET_LAYER])
    dxf.layers.add(VIEW_LAYER, color=8, plot=False)
    for layer, (color, weight) in LAYERS.items():
        dxf.layers.add(layer, color=color, lineweight=weight)
    dxf.styles.add(TEXT_STYLE, font="arial.ttf", dxfattribs={"width": 0.85})
    dxf.styles.add(TITLE_STYLE, font="arialbd.ttf", dxfattribs={"width": 0.95})
    style: Any = dxf.dimstyles.duplicate_entry("Standard", DIM_STYLE)
    for key, value in {
        "dimtxsty": TEXT_STYLE,
        "dimscale": 1,
        "dimdsep": ord(","),
        "dimzin": 0,
        "dimlunit": 2,
        "dimtad": 1,
        "dimtih": 0,
        "dimtoh": 0,
        "dimtix": 1,
        "dimtofl": 1,
        "dimdle": 0,
    }.items():
        style.dxf.set(key, value)
    style.set_arrows(blk="ARCHTICK", blk1="ARCHTICK", blk2="ARCHTICK")


# ---------- Una vista, en el modelo ----------


def _draw_view(msp: Any, view: dict[str, Any], shift: float) -> None:
    drawing, scale = view["drawing"], float(view["scale"])

    def at(point: dict[str, Any]) -> Point:
        x, y = _up(point)
        return (x + shift, y)

    for cut in drawing["cuts"]:
        rings = [[at(p) for p in ring] for ring in cut["rings"]]
        _fill(msp, rings, CUT, "existing" if cut["state"] == "existing" else "new", scale)
        for ring in rings:
            msp.add_lwpolyline(ring, close=True, dxfattribs={"layer": CUT})
    for line in drawing["lines"]:
        layer = ROLE_LAYER[line["role"]]
        attribs: dict[str, Any] = {"layer": layer}
        if line.get("heavy"):
            attribs["lineweight"] = 40
        msp.add_line(at(line["a"]), at(line["b"]), dxfattribs=attribs)
    for start, end in drawing["marks"]:
        msp.add_line(at(start), at(end), dxfattribs={"layer": LEVEL})
    for text in drawing["texts"]:
        x, y = at(text["at"])
        _text(
            msp,
            text["text"],
            (x, y - float(text["size"]) * 0.35),
            size=float(text["size"]),
            align=str(text["align"]).upper(),
            layer=LEVEL,
        )
    for balloon in drawing["balloons"]:
        x, y = at(balloon["at"])
        msp.add_circle((x, y), float(balloon["r"]), dxfattribs={"layer": LEVEL})
        size = float(balloon["size"])
        _text(msp, balloon["text"], (x, y - size * 0.35), size=size, layer=LEVEL)
    for dim in drawing["dims"]:
        _draw_dim(msp, dim, str(view["unit"]), at)


def _draw_dim(msp: Any, dim: dict[str, Any], unit: str, at: Any) -> None:
    a, b, line_a = at(dim["a"]), at(dim["b"]), at(dim["line_a"])
    length = math.dist(a, b)
    if length == 0:
        return
    # Se lee desde abajo o desde la derecha: la cota va siempre en ese sentido.
    if not -89.99 < _angle(a, b) <= 90.01:
        a, b, line_a = b, a, at(dim["line_b"])
    normal = (-(b[1] - a[1]) / length, (b[0] - a[0]) / length)
    distance = (line_a[0] - a[0]) * normal[0] + (line_a[1] - a[1]) * normal[1]
    text = dim["text"]
    size = float(text["size"])
    builder = msp.add_aligned_dim(
        p1=a,
        p2=b,
        distance=distance,
        text=text["shown"],
        dimstyle=DIM_STYLE,
        override={
            "dimtxt": size * CAP_RATIO,
            "dimlfac": 0.001 if unit == "m" else 1,
            "dimdec": 2 if unit == "m" else 0,
            "dimgap": size * 0.22,
            "dimexo": size * 0.25,
            "dimexe": size * 0.3,
            "dimasz": size * 0.45,
        },
        dxfattribs={"layer": "A-COTA"},
    )
    if text["moved"]:
        builder.set_location(at(text["at"]))
    builder.render()


# ---------- El papel ----------


def _add_viewport(layout: Any, view: dict[str, Any], shift: float) -> None:
    bounds, scale = view["drawing"]["bounds"], float(view["scale"])
    # Un milímetro de más por lado: el grosor de una línea en el borde también se ve.
    width, height = float(view["width"]) + 2, float(view["height"]) + 2
    layout.add_viewport(
        center=(
            float(view["x"]) + float(view["width"]) / 2,
            float(view["y"]) + float(view["height"]) / 2,
        ),
        size=(width, height),
        view_center_point=(
            (float(bounds["min_x"]) + float(bounds["max_x"])) / 2 + shift,
            -(float(bounds["min_y"]) + float(bounds["max_y"])) / 2,
        ),
        view_height=height * scale,
        dxfattribs={"layer": VIEW_LAYER},
    )


def _draw_page(layout: Any, page: dict[str, Any], title: dict[str, Any]) -> None:
    width, height = float(page["paper"]["width"]), float(page["paper"]["height"])
    margin, frame = float(page["margin"]), {"layer": SHEET_LAYER}
    left, right, bottom, top = margin, width - margin, margin, height - margin
    layout.add_lwpolyline(
        [(left, bottom), (right, bottom), (right, top), (left, top)], close=True, dxfattribs=frame
    )
    strip = bottom + float(page["title_height"])
    layout.add_line((left, strip), (right, strip), dxfattribs=frame)
    named = {**title, "name": f"{title['name']} · {page['name']}"}
    _draw_title(layout, page, named, left, right, bottom, strip)
    y0 = draw_ruler(layout, float(page["scale"]), left, strip)
    for index, note in enumerate(reversed(page["notes"])):
        at = (right - 4, y0 + index * 3.6 - 0.6)
        _text(layout, note, at, size=2.9, align="RIGHT", layer=SHEET_LAYER)
    if page.get("warning"):
        _text(
            layout,
            page["warning"],
            (left + 4, strip + 11),
            size=3.4,
            align="LEFT",
            style=TITLE_STYLE,
            layer=SHEET_LAYER,
        )
    for view in page["views"]:
        if view.get("title"):
            at = (
                float(view["x"]) + float(view["width"]) / 2,
                float(view["y"]) + float(view["height"]) + 2,
            )
            _text(layout, view["title"], at, size=3.5, style=TITLE_STYLE, layer=SHEET_LAYER)
    for table in page["tables"]:
        _draw_table(layout, table)


def _draw_table(layout: Any, table: dict[str, Any]) -> None:
    row, size = float(table["row_height"]), float(table["size"])
    left, top = float(table["x"]), float(table["y"])
    columns = table["columns"]
    right = left + sum(float(c["width"]) for c in columns)
    attribs = {"layer": SHEET_LAYER, "lineweight": 13}
    rows = [[c["title"] for c in columns], *table["rows"]]
    for index, cells in enumerate(rows):
        base = top - (index + 1) * row
        layout.add_line((left, base), (right, base), dxfattribs=attribs)
        x = left
        for cell, column in zip(cells, columns, strict=True):
            style = TITLE_STYLE if index == 0 else TEXT_STYLE
            at = (x + 1, base + (row - size * CAP_RATIO) / 2)
            wide = size * (0.92 if index == 0 else 1)
            _text(layout, cell, at, size=wide, align="LEFT", style=style, layer=SHEET_LAYER)
            x += float(column["width"])


# ---------- Control de lo exportado ----------


def views_errors(dxf: Any, pages: list[dict[str, Any]]) -> list[str]:
    """Compara el DXF ya escrito con lo que se pidió dibujar: ni falta, ni sobra, ni se espejó."""
    errors: list[str] = []
    auditor = dxf.audit()
    if auditor.has_errors:
        errors.append(f"el DXF tiene {len(auditor.errors)} errores de formato")
    wanted: list[tuple[float, ...]] = []
    dims: list[float] = []
    x = 0.0
    for view in (view for page in pages for view in page["views"]):
        drawing = view["drawing"]
        shift = x - float(drawing["bounds"]["min_x"])
        for line in drawing["lines"]:
            a, b = _up(line["a"]), _up(line["b"])
            wanted.append((a[0] + shift, a[1], b[0] + shift, b[1]))
        dims += [math.dist(_up(d["a"]), _up(d["b"])) for d in drawing["dims"]]
        x += float(drawing["bounds"]["max_x"]) - float(drawing["bounds"]["min_x"]) + APART
    msp = dxf.modelspace()
    found: list[tuple[float, ...]] = [
        (e.dxf.start.x, e.dxf.start.y, e.dxf.end.x, e.dxf.end.y)
        for layer in ROLE_LAYER.values()
        for e in msp.query(f'LINE[layer=="{layer}"]')
    ]
    if not _same(wanted, found):
        errors.append("las líneas del DXF no son las de la lámina")
    measured: list[tuple[float, ...]] = [
        ((e.dxf.defpoint2 - e.dxf.defpoint3).magnitude,) for e in msp.query("DIMENSION")
    ]
    if not _same([(length,) for length in dims if length > 0], measured):
        errors.append("las cotas del DXF no son las de la lámina")
    if not _windows_fit(dxf, pages):
        errors.append("una ventana de la lámina no muestra su vista entera o a escala")
    return errors


def _windows_fit(dxf: Any, pages: list[dict[str, Any]]) -> bool:
    """Cada ventana del papel, en orden, contra su vista: qué parte muestra y a qué escala."""
    layouts = [dxf.layout(name) for name in dxf.layout_names_in_taborder() if name != "Model"]
    if len(layouts) != len(pages):
        return False
    x = 0.0
    for layout, page in zip(layouts, pages, strict=True):
        # La ventana 1 es la propia lámina, no una vista.
        windows = [v for v in layout.query("VIEWPORT") if v.dxf.id != 1]
        if len(windows) != len(page["views"]):
            return False
        for window, view in zip(windows, page["views"], strict=True):
            bounds, scale = view["drawing"]["bounds"], float(view["scale"])
            wide = float(bounds["max_x"]) - float(bounds["min_x"])
            tall = float(bounds["max_y"]) - float(bounds["min_y"])
            if abs(window.dxf.view_height / window.dxf.height / scale - 1) > 1e-6:
                return False
            center = window.dxf.view_center_point
            expected = (x + wide / 2, -(float(bounds["min_y"]) + float(bounds["max_y"])) / 2)
            if math.dist((center.x, center.y), expected) > SLACK:
                return False
            if window.dxf.width * scale < wide or window.dxf.height * scale < tall:
                return False
            x += wide + APART
    return True


def _same(wanted: list[tuple[float, ...]], found: list[tuple[float, ...]]) -> bool:
    if len(wanted) != len(found):
        return False
    pairs = zip(sorted(wanted), sorted(found), strict=True)
    return all(abs(p - q) <= SLACK for a, b in pairs for p, q in zip(a, b, strict=True))


def export_views(payload: dict[str, Any]) -> bytes:
    kind = payload.get("format")
    if kind not in ("dxf", "pdf"):
        raise SheetError("formato desconocido")
    with tempfile.TemporaryDirectory(prefix="arquiagent-vistas-") as folder:
        path = Path(folder) / "laminas.dxf"
        dxf, layouts = build_dxf(payload)
        dxf.saveas(path)
        written = ezdxf.readfile(path)
        errors = views_errors(written, payload["pages"])
        if errors:
            raise SheetError("; ".join(errors))
        if kind == "dxf":
            return path.read_bytes()
        return render_layouts(written, layouts, str(payload["title"]["name"]))


if __name__ == "__main__":
    raise SystemExit(main(export_views))
