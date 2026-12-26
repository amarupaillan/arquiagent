"""Del archivo a la respuesta del contrato (`CONTRATO.md`)."""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

from shapely import unary_union
from shapely.geometry import LineString, Polygon, box
from shapely.geometry.base import BaseGeometry

from cad_worker.plan_import import pdf_source
from cad_worker.plan_import.arcs import fit
from cad_worker.plan_import.doors import add_doors, add_passes, mark_sliding, opened
from cad_worker.plan_import.furniture import find_furniture
from cad_worker.plan_import.glass import add_glass
from cad_worker.plan_import.model import Arc, Drawing, Label, Line, Point, Refused
from cad_worker.plan_import.names import block_kind, layer_kind, plain
from cad_worker.plan_import.pieces import Found, Piece, find_pieces
from cad_worker.plan_import.scale import (
    PT_MM,
    SNAP,
    UNITS_MM,
    DimText,
    Scale,
    counts,
    find_dims,
    from_dims,
    is_one_code,
    matching_span,
    of_main_drawing,
    printed_ratios,
    ratio_of,
    usual_scale,
    without_codes,
)
from cad_worker.plan_import.table_in_plan import find_sheet
from cad_worker.plan_import.walls import SOLID_MM, THICKNESS_MM, Wall, find_walls, join, plans

VERSION = 1
SHEETS = ("pdf", "dwfx", "svg")  # hojas de papel; los demás son dibujo a tamaño real
MIN_IN_AREA = 4  # menos que eso es el borde de la lámina o un pedazo de otra cosa
MAX_TRACE_POINTS = 60_000
MAX_TEXTS = 3000
MAX_PIECES = 600
MAX_FURNITURE = 2000  # las sillas de un comedor grande no quitan lugar a los equipos
TOO_MANY = "Hay demasiadas cosas en este dibujo. Lea solo una parte."
UNREADABLE = "No encontré muros en este dibujo. Pruebe con otra página o lea solo una parte."


Tell = Callable[[dict[str, Any]], None]
"""Recibe cada aviso de avance (`docs/coordinacion/contratos/lectura-por-capas.md`)."""


def answer(request: dict[str, Any], tell: Tell | None = None) -> dict[str, Any]:
    path, kind = Path(request["path"]), str(request["kind"])
    paper = kind in SHEETS
    if kind in ("dxf", "dwg"):
        drawing = _model(path, kind)
        pages = [
            {
                "index": 0,
                "width": round(drawing.width, 2),
                "height": round(drawing.height, 2),
                "content": "vector" if drawing.trace else "empty",
                "items": len(drawing.trace),
            }
        ]
        page = 0
    elif paper:
        list_pages, read_page = _sheets(kind)
        pages = list_pages(path)
        page = _pick(pages, request.get("page"))
        drawing = read_page(path, page)
    else:
        raise Refused("No sé leer ese tipo de archivo.")
    # Una hoja que no tiene el tamaño del papel se mide solo con cotas o con una medida conocida.
    paper = paper and drawing.true_size
    out: dict[str, Any] = {
        "version": VERSION,
        "kind": kind,
        "status": "ready",
        "pages": pages,
        "page": page,
        "scale_by": "ratio" if paper else None if kind in SHEETS else "unit",
        "scale": None,
        "trace": _trace(drawing),
        "ops": [],
        "pieces": [],
        "dims": [],
        "questions": [],
        "notes": list(drawing.notes),
    }
    if pages[page]["content"] != "vector":
        out["status"] = "scanned" if pages[page]["content"] == "scan" else "empty"
        return out
    # La escala suele estar escrita en la viñeta, fuera de la zona que se pide leer.
    printed = printed_ratios(drawing.labels) if paper else []
    if request.get("area"):
        x0, y0, x1, y1 = (float(v) for v in request["area"])
        drawing = drawing.within((x0, y0, x1, y1))
        if len(drawing.lines) + len(drawing.arcs) < MIN_IN_AREA:
            out["status"] = "empty"
            return out
    dims = of_main_drawing(find_dims(drawing), printed)
    scale = _scale(
        drawing,
        dims,
        printed,
        paper,
        request.get("scale"),
        out["notes"],
        partial=bool(request.get("area")),
    )
    if scale is None:
        out["status"] = "needs_scale"
        return out
    out["scale"] = _tell(scale, kind, paper)
    out["dims"] = _dims(dims, scale)
    progress = _Progress(tell)
    progress.say("open", sheet={key: out[key] for key in ("page", "pages", "scale", "trace")})
    _recognise(drawing, scale, out, progress)
    return out


def _model(path: Path, kind: str) -> Drawing:
    if kind == "dwg":
        from cad_worker.plan_import.dwg_source import read_dwg

        return read_dwg(path)
    from cad_worker.plan_import.dxf_source import read_dxf

    return read_dxf(path)


def _sheets(
    kind: str,
) -> tuple[Callable[[Path], list[dict[str, Any]]], Callable[[Path, int], Drawing]]:
    if kind == "pdf":
        return pdf_source.list_pages, pdf_source.read_pdf
    from cad_worker.plan_import import xml_source

    if kind == "svg":
        return xml_source.list_svg, xml_source.read_svg
    return xml_source.list_dwfx, xml_source.read_dwfx


def _pick(pages: list[dict[str, Any]], wanted: Any) -> int:
    if wanted is not None:
        index = int(wanted)
        if not 0 <= index < len(pages):
            raise Refused(f"El archivo no tiene página {index + 1}.")
        return index
    rank = {"vector": 2, "scan": 1, "empty": 0}
    best = max(pages, key=lambda p: (rank[p["content"]], p["items"], -p["index"]))
    return int(best["index"])


def _trace(drawing: Drawing) -> dict[str, Any]:
    order = sorted(range(len(drawing.trace)), key=lambda i: -_reach(drawing.trace[i]))
    kept: list[int] = []
    points = 0
    for i in order:
        points += len(drawing.trace[i])
        if points > MAX_TRACE_POINTS:
            break
        kept.append(i)
    return {
        "width": round(drawing.width, 3),
        "height": round(drawing.height, 3),
        "paths": [[round(v, 3) for p in drawing.trace[i] for v in p] for i in sorted(kept)],
        "texts": [
            {
                "text": t.text[:200],
                "x": round(t.at[0], 3),
                "y": round(t.at[1], 3),
                "size": round(t.size, 3),
                "angle": round(t.angle, 1),
            }
            for t in drawing.labels[:MAX_TEXTS]
        ],
        "truncated": len(kept) < len(drawing.trace) or len(drawing.labels) > MAX_TEXTS,
    }


def _reach(path: tuple[Point, ...]) -> float:
    xs, ys = [p[0] for p in path], [p[1] for p in path]
    return max(max(xs) - min(xs), max(ys) - min(ys))


# ---------- Escala ----------


def _scale(
    drawing: Drawing,
    dims: list[DimText],
    printed: list[int],
    pdf: bool,
    asked: Any,
    notes: list[str],
    *,
    partial: bool = False,
) -> Scale | None:
    found = from_dims(dims, pdf=pdf, printed=printed, declared=drawing.unit_mm, partial=partial)
    if not asked and (found is None or not found.sure):
        found = _by_style(drawing, dims, printed, pdf, partial) or found
    if asked:
        if asked["kind"] == "ratio" and not pdf:
            raise Refused("Este archivo no guarda el tamaño de la hoja. Marque una medida.")
        return _checked(_asked(asked), dims)
    # Unas pocas cotas que calzan por casualidad no le ganan a lo que declara el archivo.
    chance = found is not None and not found.sure and 2 * found.agree < found.total
    if chance and drawing.unit_mm:
        found = None
    if found is not None and not found.sure and is_one_code(found, dims):
        found = None
    if found is not None:
        ratio = ratio_of(found.mm_per_unit)
        if printed and ratio not in printed:
            notes.append(
                f"La lámina dice 1:{printed[0]}, pero sus cotas dan otra escala. Usé las cotas: "
                "puede que se haya impreso en otro tamaño."
            )
        if drawing.unit_mm and abs(found.mm_per_unit / drawing.unit_mm - 1) > SNAP:
            notes.append(
                "El archivo declara otra unidad que la que parecen tener sus cotas. Compruebe una "
                "medida que conozca."
            )
        return found
    if len(printed) == 1:
        return _checked(Scale(printed[0] * PT_MM, "printed", sure=False), dims)
    if not pdf and drawing.unit_mm:
        return _checked(Scale(drawing.unit_mm, "units", sure=False), dims)
    return None


def _by_style(
    drawing: Drawing, dims: list[DimText], printed: list[int], pdf: bool, partial: bool
) -> Scale | None:
    """La escala que da un solo tipo de letra, si es segura y ningún otro dice otra cosa."""
    sure = [
        scale
        for group in without_codes(dims)
        if (
            scale := from_dims(
                group, pdf=pdf, printed=printed, declared=drawing.unit_mm, partial=partial
            )
        )
        and scale.sure
        # La planta chica de ubicación también trae números, a una escala que no es la de un local.
        and usual_scale(scale.mm_per_unit, pdf)
    ]
    best = max(sure, key=lambda s: s.agree, default=None)
    if best is None or any(abs(s.mm_per_unit / best.mm_per_unit - 1) > SNAP for s in sure):
        return None
    return best


def _asked(asked: dict[str, Any]) -> Scale:
    kind = asked["kind"]
    if kind == "ratio":
        n = float(asked["n"])
        if not 1 <= n <= 5000:
            raise Refused("Esa escala no sirve para un plano.")
        return Scale(n * PT_MM, "ratio")
    if kind == "unit":
        return Scale(UNITS_MM[asked["unit"]], "units")
    a, b = asked["a"], asked["b"]
    length = math.dist((float(a[0]), float(a[1])), (float(b[0]), float(b[1])))
    mm = float(asked["mm"])
    if length <= 0 or not math.isfinite(mm / length) or mm <= 0:
        raise Refused("Marque dos puntos distintos y escriba cuánto mide.")
    return Scale(mm / length, "measure")


def _checked(scale: Scale, dims: list[DimText]) -> Scale:
    """La misma escala, con las cotas que calzan con ella."""
    best = max(
        ("m", "cm", "mm"),
        key=lambda u: sum(matching_span(d, u, scale.mm_per_unit) is not None for d in dims),
    )
    agree = sum(matching_span(d, best, scale.mm_per_unit) is not None for d in dims)
    total = sum(counts(d, best) for d in dims)
    sure = scale.sure or (agree >= 3 and agree >= 0.5 * total)
    return replace(scale, unit=best, agree=agree, total=total, sure=sure)


def _tell(scale: Scale, kind: str, paper: bool) -> dict[str, Any]:
    ratio = ratio_of(scale.mm_per_unit) if paper else None
    if ratio:
        text = f"Escala 1:{ratio}."
    elif kind in SHEETS:
        text = "Escala sacada de las medidas del plano."
    else:
        text = "Medidas del archivo."
    if scale.total:
        text += f" {scale.agree} de {scale.total} cotas calzan."
    elif not scale.sure:
        text += " No encontré cotas para comprobarla."
    return {
        "mm_per_unit": round(scale.mm_per_unit, 8),
        "ratio": ratio,
        "source": scale.source,
        "agree": scale.agree,
        "total": scale.total,
        "sure": scale.sure,
        "text": text,
    }


def _dims(dims: list[DimText], scale: Scale) -> list[dict[str, Any]]:
    out = []
    for dim in dims:
        mm = dim.mm.get(scale.unit)
        if mm is None or not counts(dim, scale.unit):
            continue
        span = matching_span(dim, scale.unit, scale.mm_per_unit)
        shown = span or dim.spans[0]
        out.append(
            {
                "text": dim.text,
                "mm": round(mm, 1),
                "measured": round(shown.length * scale.mm_per_unit, 1),
                "ok": span is not None,
                "a": [round(v, 3) for v in shown.a],
                "b": [round(v, 3) for v in shown.b],
            }
        )
    return out


# ---------- Plano ----------


def _in_mm(drawing: Drawing, k: float) -> Drawing:
    def at(p: Point) -> Point:
        return p[0] * k, p[1] * k

    return replace(
        drawing,
        width=drawing.width * k,
        height=drawing.height * k,
        lines=[replace(ln, a=at(ln.a), b=at(ln.b)) for ln in drawing.lines],
        arcs=[
            replace(
                a,
                center=at(a.center),
                radius=a.radius * k,
                start=at(a.start),
                mid=at(a.mid),
                end=at(a.end),
            )
            for a in drawing.arcs
        ],
        circles=[replace(c, center=at(c.center), radius=c.radius * k) for c in drawing.circles],
        shapes=[replace(s, points=tuple(at(p) for p in s.points)) for s in drawing.shapes],
        labels=[
            replace(t, at=at(t.at), size=t.size * k, width=t.width * k) for t in drawing.labels
        ],
        blocks=[
            replace(
                b, corners=(at(b.corners[0]), at(b.corners[1]), at(b.corners[2]), at(b.corners[3]))
            )
            for b in drawing.blocks
        ],
        dims=[],
        trace=[],
    )


def _fill_edges(drawing: Drawing) -> list[Line]:
    """Contorno de lo relleno: un muro pintado puede venir sin líneas y en triángulos."""
    solid = [
        polygon
        for s in drawing.shapes
        if s.filled and s.block < 0 and len(s.points) >= 3
        if (polygon := Polygon(s.points)).is_valid and polygon.area > 2000
        if not _is_column(s.points)
    ]
    if not solid or len(solid) > 5000:
        return []
    union = unary_union([p.buffer(0.5, join_style="mitre") for p in solid])
    out: list[Line] = []
    for polygon in getattr(union, "geoms", [union]):
        for ring in (polygon.exterior, *polygon.interiors):
            points = list(ring.simplify(1.0).coords)
            out.extend(Line(a, b) for a, b in zip(points, points[1:], strict=False))
    return out


def _whole_squares(drawing: Drawing) -> Drawing:
    """AutoCAD pinta un pilar con dos triángulos: aquí vuelven a ser un cuadrado."""
    halves: dict[tuple[int, int, int, int], tuple[int, Point]] = {}
    shapes = list(drawing.shapes)
    gone: set[int] = set()
    for i, shape in enumerate(drawing.shapes):
        if not shape.filled or len(shape.points) != 3:
            continue
        p = shape.points
        # El lado más largo es la diagonal; la otra punta es una esquina.
        k = max(range(3), key=lambda n: math.dist(p[n], p[(n + 1) % 3]))
        a, b, corner = p[k], p[(k + 1) % 3], p[(k + 2) % 3]
        other = halves.setdefault(_key(a, b), (i, corner))
        if other[0] == i or other[0] in gone or math.dist(other[1], corner) < 5:
            continue
        square = (a, corner, b, other[1])
        if _is_column(square):
            gone.update((i, other[0]))
            shapes.append(replace(shape, points=square, layer=""))
    if not gone:
        return drawing
    return replace(drawing, shapes=[s for i, s in enumerate(shapes) if i not in gone])


DASH_MM = 150.0  # la raya más larga del arco segmentado de una puerta


def _whole_leaves(drawing: Drawing) -> Drawing:
    """El giro de una puerta con línea segmentada llega como rayitas sueltas: vuelven a ser un arco.
    Solo en capas de puertas; en otra parte, unas rayas en curva pueden ser cualquier cosa."""
    arcs: list[Arc] = []
    run: list[Point] = []
    turn = 0.0

    def close() -> None:
        nonlocal turn
        if len(run) >= 10:  # cinco rayas
            found = fit([p for i, p in enumerate(run) if i == 0 or math.dist(p, run[i - 1]) > 0.5])
            if isinstance(found, Arc) and found.sweep_deg >= 30:
                arcs.append(replace(found, layer=last.layer, block=last.block))
        run.clear()
        turn = 0.0

    last = Line((0.0, 0.0), (0.0, 0.0))
    for ln in drawing.lines:
        # Una raya de pocos milímetros viene redondeada y apunta a cualquier lado.
        if not 10.0 <= ln.length <= DASH_MM or layer_kind(ln.layer) != "door":
            continue
        if run:
            bend = _bend(last, ln)
            follows = (
                math.dist(last.b, ln.a) <= DASH_MM
                and ln.block == last.block
                and abs(bend) <= 25.0
                and (bend * turn >= 0 or abs(bend) <= 5.0)
            )
            if follows:
                turn += bend
            else:
                close()
        run.extend((ln.a, ln.b))
        last = ln
    close()
    return replace(drawing, arcs=[*drawing.arcs, *arcs]) if arcs else drawing


def _bend(p: Line, q: Line) -> float:
    """Cuánto dobla `q` respecto de `p`, en grados."""
    ux, uy, vx, vy = p.b[0] - p.a[0], p.b[1] - p.a[1], q.b[0] - q.a[0], q.b[1] - q.a[1]
    return math.degrees(math.atan2(ux * vy - uy * vx, ux * vx + uy * vy))


def _is_column(points: tuple[Point, ...]) -> bool:
    if len(points) != 4:
        return False
    w, d = math.dist(points[0], points[1]), math.dist(points[1], points[2])
    square = abs(math.dist(points[0], points[2]) - math.hypot(w, d)) < 5
    return square and min(w, d) >= 200 and max(w, d) <= min(900.0, 1.6 * min(w, d))


def _furniture(drawing: Drawing) -> set[tuple[int, int, int, int]]:
    """Lados de los rectángulos del porte de un equipo: no son cara de muro."""
    sides = set()
    for shape in drawing.shapes:
        if len(shape.points) != 4 or shape.filled or layer_kind(shape.layer) == "wall":
            continue
        p = shape.points
        w, d = math.dist(p[0], p[1]), math.dist(p[1], p[2])
        if abs(math.dist(p[0], p[2]) - math.hypot(w, d)) > 5:
            continue
        if _is_column(p) or (430 <= min(w, d) <= 1300 and max(w, d) <= 3500):
            for a, b in zip(p, (*p[1:], p[0]), strict=True):
                sides.add(_key(a, b))
    return sides


def _key(a: Point, b: Point) -> tuple[int, int, int, int]:
    p, q = (round(a[0]), round(a[1])), (round(b[0]), round(b[1]))
    return (*p, *q) if p <= q else (*q, *p)


PAINTED_MM = 40_000.0  # contorno de lo pintado desde el que se entiende que son los muros
NOT_WALL = ("dim", "axis", "hatch", "title", "door", "window", "building", "plant")


def _faces(
    drawing: Drawing, dims: list[DimText], unit: str, k: float
) -> tuple[list[Line], list[Line], bool]:
    """(líneas que pueden ser cara de muro, las que pueden ser vidrio o jamba, ¿muros pintados?)."""
    other = _furniture(drawing) | {
        _key((s.a[0] * k, s.a[1] * k), (s.b[0] * k, s.b[1] * k))
        for d in dims
        for s in d.spans
        if (span := matching_span(d, unit, k)) and s.length >= 0.98 * span.length
    }

    openings = [
        block_kind(b.name) in ("door", "window") or layer_kind(b.layer) in ("door", "window")
        for b in drawing.blocks
    ]
    faces, inner = [], []
    for ln in drawing.lines:
        kind = layer_kind(ln.layer)
        if ln.block >= 0:
            if openings[ln.block] or kind in ("door", "window"):
                inner.append(ln)
            continue
        if kind in ("door", "window"):
            inner.append(ln)
        elif kind not in NOT_WALL and not ln.dashed and _key(ln.a, ln.b) not in other:
            faces.append(ln)
    on_layer = [ln for ln in faces if layer_kind(ln.layer) == "wall"]
    if sum(ln.length for ln in on_layer) >= 6000.0:
        # Un muro de hormigón suele ir en la capa de la estructura, con los pilares.
        solid_kinds = ("wall", "column")
        inner.extend(ln for ln in faces if layer_kind(ln.layer) not in solid_kinds)
        faces = [ln for ln in faces if layer_kind(ln.layer) in solid_kinds]
    painted = _fill_edges(drawing)
    solid = sum(ln.length for ln in painted) >= PAINTED_MM
    return [*faces, *painted], inner, solid


def _part_of(line: Line, drawing: Drawing) -> str:
    """De qué es esta línea según su capa o su bloque: "door", "window"…"""
    kind = layer_kind(line.layer)
    if kind not in ("door", "window") and line.block >= 0:
        block = drawing.blocks[line.block]
        kind = block_kind(block.name) or layer_kind(block.layer)
    return kind


def _without_frame(lines: list[Line], drawing: Drawing) -> list[Line]:
    """Saca el marco de la lámina: líneas casi del largo de la hoja, cerca del borde."""
    if not lines:
        return lines
    xs = [v for ln in lines for v in (ln.a[0], ln.b[0])]
    ys = [v for ln in lines for v in (ln.a[1], ln.b[1])]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    w, h = max(x1 - x0, 1.0), max(y1 - y0, 1.0)

    def frame(ln: Line) -> bool:
        dx, dy = abs(ln.a[0] - ln.b[0]), abs(ln.a[1] - ln.b[1])
        if dx > 0.88 * w and dy < 1:
            return min(ln.a[1] - y0, y1 - ln.a[1]) < 0.06 * h
        if dy > 0.88 * h and dx < 1:
            return min(ln.a[0] - x0, x1 - ln.a[0]) < 0.06 * w
        return False

    framed = [ln for ln in lines if frame(ln)]
    # Sin lámina alrededor, lo más grande del dibujo son los propios muros.
    return [ln for ln in lines if not frame(ln)] if _nested(framed, x0, y0, x1, y1) else lines


def _nested(framed: list[Line], x0: float, y0: float, x1: float, y1: float) -> bool:
    """¿Es un marco? Toca los cuatro bordes del dibujo y es fino: no lleva muro al lado."""
    sides = [
        any(abs(ln.a[0] - x0) < 1 and abs(ln.b[0] - x0) < 1 for ln in framed),
        any(abs(ln.a[0] - x1) < 1 and abs(ln.b[0] - x1) < 1 for ln in framed),
        any(abs(ln.a[1] - y0) < 1 and abs(ln.b[1] - y0) < 1 for ln in framed),
        any(abs(ln.a[1] - y1) < 1 and abs(ln.b[1] - y1) < 1 for ln in framed),
    ]
    return all(sides)


class _Progress:
    """Cuenta qué pasada terminó, cuánto lleva encontrado y lo nuevo, para ir dibujándolo."""

    def __init__(self, tell: Tell | None) -> None:
        self.tell = tell
        self.found = {"walls": 0, "openings": 0, "equipment": 0, "furniture": 0}

    def say(
        self, step: str, out: dict[str, Any] | None = None, since: int = 0, **more: Any
    ) -> None:
        new = out["pieces"][since:] if out else []
        for piece in new:
            key = COUNTED.get(piece["kind"])
            if key:
                self.found[key] += 1
        if self.tell is not None:
            ids = {piece["id"] for piece in new}
            self.tell(
                {
                    "step": step,
                    "zone": None,
                    "zones": None,
                    "found": dict(self.found),
                    "ops": [op for op in out["ops"] if op["id"] in ids] if out else [],
                    "pieces": new,
                    **more,
                }
            )


COUNTED = {
    "wall": "walls",
    "door": "openings",
    "window": "openings",
    "pass": "openings",
    "equipment": "equipment",
    "furniture": "furniture",
    "plant": "furniture",
}


def _recognise(raw: Drawing, scale: Scale, out: dict[str, Any], progress: _Progress) -> None:
    k = scale.mm_per_unit
    drawing = _whole_leaves(_whole_squares(_in_mm(raw, k)))
    dims = find_dims(raw)
    faces, inner, solid = _faces(drawing, dims, scale.unit, k)
    if out["kind"] in SHEETS or raw.unit_mm is None:
        faces = _without_frame(faces, drawing)
    tol = min(8.0, max(2.0, k * 0.17))
    layered = any(layer_kind(ln.layer) == "wall" for ln in faces)
    thickest = SOLID_MM if solid else THICKNESS_MM[1]
    panes = [ln for ln in inner if _part_of(ln, drawing) == "window"]
    leaves = [ln for ln in inner if _part_of(ln, drawing) == "door"]
    swings = opened(drawing.arcs, leaves)
    found_walls = find_walls(faces, swings, tol, inner, thickest, lined=layered, panes=panes)
    if layered:
        found_walls = add_glass(found_walls, [ln for ln in panes if ln.block < 0])
        found_walls = add_doors(found_walls, swings)
        curtains = [ln for ln in drawing.lines if "cortina" in plain(ln.layer) and ln.block < 0]
        found_walls = add_passes(found_walls, curtains)
        join(found_walls)
    mark_sliding(found_walls, leaves, swings)
    groups = plans(found_walls)
    groups = [g for g in groups if len(g) > 1 or g[0].length > 1500]
    if not groups:
        out["notes"].append(UNREADABLE)
        return
    walls = _main(groups, out["notes"], layered)
    for wall in walls:
        wall.openings.sort(key=lambda o: o.lo)
    _write_walls(walls, out)
    # Los muros ya no cambian: se muestran mientras se buscan los equipos, que demora lo mismo.
    progress.say("structure", out)
    done = len(out["pieces"])
    # Dentro de un equipo no se acota menos que esto: un "10" ahí es su código y no 10 cm.
    measured = {
        (round(d.at[0] * k), round(d.at[1] * k))
        for d in dims
        if (span := matching_span(d, scale.unit, k)) and span.length * k >= 200.0
    }
    found = find_pieces(drawing, walls, _opening_blocks(drawing, walls), measured)
    found.pieces = find_furniture(drawing, _body(walls), found.pieces)
    _write_pieces(found, out)
    progress.say("equipment", out, done)
    done = len(out["pieces"])
    _write_furniture(found, out)
    progress.say("furniture", out, done)
    out["questions"] = _questions(found, k)
    sheet = find_sheet([t for t in drawing.labels if t.block < 0], _body(walls))
    if sheet is not None:
        out["sheet"] = sheet


SAME_PLAN_MM = 2500.0  # un pasillo o un pilar separa muros de un mismo dibujo; más, puede ser otro


def _main(groups: list[list[Wall]], notes: list[str], layered: bool) -> list[Wall]:
    """La planta principal: el grupo más grande y los que están al lado o adentro de lo que ya se
    tomó. Los muros de una planta grande casi nunca se tocan todos. `layered`: el archivo dice
    cuáles son los muros; si no, uno solo puede ser el subrayado de un título."""
    main = list(groups[0])
    taken = _body(main)
    waiting = [(g, _body(g)) for g in groups[1:]]
    while True:
        plan = box(*taken.bounds).buffer(50.0, join_style="mitre")
        near = [
            (g, b)
            for g, b in waiting
            if plan.intersects(b)
            or (_solid(g) and (len(g) > 1 or layered) and b.distance(taken) <= SAME_PLAN_MM)
        ]
        if not near:
            break
        waiting = [item for item in waiting if not any(item[0] is g for g, _ in near)]
        for group, body in near:
            if _solid(group):
                main.extend(w for w in group if w.length >= 600 or w.openings)
                taken = taken.union(body)
    if any(sum(w.length for w in g) > 4000 for g, _ in waiting):
        notes.append(
            "En la hoja hay más de un dibujo. Leí el más grande: si quiere otro, use "
            "“Leer solo una parte”."
        )
    return [w for w in main if w.length >= 1.2 * w.thickness or w.openings or all(w.joined)]


def _body(group: list[Wall]) -> BaseGeometry:
    return unary_union([LineString([w.a, w.b]) for w in group])


def _solid(group: list[Wall]) -> bool:
    return any(w.openings for w in group) or max(w.length for w in group) >= 1200


def _opening_blocks(drawing: Drawing, walls: list[Wall]) -> set[int]:
    """Bloques que quedaron como puerta o ventana: no son equipos."""
    used = set()
    for index, block in enumerate(drawing.blocks):
        cx = sum(p[0] for p in block.corners) / 4
        cy = sum(p[1] for p in block.corners) / 4
        for wall in walls:
            along, off = wall.local((cx, cy))
            if any(o.lo - 100 <= along <= o.hi + 100 for o in wall.openings) and abs(off) <= (
                wall.thickness / 2 + 80
            ):
                used.add(index)
            for o in wall.openings:
                if (
                    o.kind == "door"
                    and o.lo - 50 <= along <= o.hi + 50
                    and any(a.block == index for a in drawing.arcs)
                    and abs(off) < (o.hi - o.lo) * 0.75
                ):
                    used.add(index)
    return used


def _pt(p: Point) -> dict[str, float]:
    return {"x": round(p[0], 1), "y": round(p[1], 1)}


def _say(
    out: dict[str, Any],
    ident: str,
    kind: str,
    name: str = "",
    sure: bool = True,
    why: str = "",
    clues: Sequence[str] = (),
) -> None:
    out["pieces"].append(
        {
            "id": ident,
            "kind": kind,
            "name": name,
            "sure": "read" if sure else "assumed",
            "why": why,
            "clues": list(dict.fromkeys(str(c)[:120] for c in clues))[:6],
        }
    )


def _write_walls(walls: list[Wall], out: dict[str, Any]) -> None:
    ops = out["ops"]
    # De arriba hacia abajo y de izquierda a derecha: los ids no dependen del orden del archivo.
    walls.sort(key=lambda w: (round(min(w.a[1], w.b[1])), round(min(w.a[0], w.b[0])), w.length))
    if len(walls) > MAX_PIECES:
        raise Refused(TOO_MANY)
    opening_id = 0
    for number, wall in enumerate(walls, start=1):
        ident = f"w{number}"
        ops.append(
            {
                "op": "wall.add",
                "id": ident,
                "a": _pt(wall.a),
                "b": _pt(wall.b),
                "thickness": _thickness(wall.thickness),
                "kind": "existing",
            }
        )
        loose = not any(wall.joined)
        why = wall.why or ("Este muro no toca a ningún otro." if loose else "")
        _say(out, ident, "wall", "", not why, why)
        a, b = ops[-1]["a"], ops[-1]["b"]
        length = math.dist((a["x"], a["y"]), (b["x"], b["y"]))
        end = 0.0
        for opening in wall.openings:
            lo = max(opening.lo - wall.lo, end, 0.0)
            hi = min(opening.hi - wall.lo, length)
            lo, width = round(lo, 1), math.floor((hi - round(lo, 1)) * 10) / 10
            if not 300 <= width <= 6000:
                continue
            end = lo + width
            opening_id += 1
            op: dict[str, Any] = {
                "op": "opening.add",
                "id": f"o{opening_id}",
                "wall_id": ident,
                "offset": lo,
                "width": width,
                "type": opening.kind,
            }
            if opening.swing:
                op["swing"] = opening.swing
            if opening.hinge:
                op["hinge"] = opening.hinge
            if opening.leaf:
                op["leaf"] = opening.leaf
            ops.append(op)
            _say(out, op["id"], opening.kind, "", opening.sure, opening.why)


def _in_order(pieces: Sequence[Piece], kind: str) -> list[Piece]:
    return sorted(
        (p for p in pieces if p.kind == kind),
        key=lambda p: (round(p.center[1]), round(p.center[0])),
    )


def _place(ident: str, piece: Piece) -> dict[str, Any]:
    return {
        "op": "equipment.place",
        "id": ident,
        "label": piece.name,
        "position": _pt(piece.center),
        "rotation": round(piece.angle, 1),
        "footprint": {
            "w": round(min(5000.0, max(50.0, piece.w)), 1),
            "d": round(min(5000.0, max(50.0, piece.d)), 1),
        },
    }


def _write_furniture(found: Found, out: dict[str, Any]) -> None:
    """Lo que no es de la cocina: va marcado con su grupo, para no contarlo como equipo."""
    for kind, letter in (("furniture", "f"), ("plant", "p")):
        for number, piece in enumerate(_in_order(found.pieces, kind), start=1):
            ident = f"{letter}{number}"
            out["ops"].append({**_place(ident, piece), "group": kind})
            _say(out, ident, kind, piece.name, piece.sure, piece.why, piece.clues)


def _write_pieces(found: Found, out: dict[str, Any]) -> None:
    ops, notes = out["ops"], out["notes"]
    furniture = sum(p.kind in ("furniture", "plant") for p in found.pieces)
    if len(found.pieces) - furniture > MAX_PIECES or furniture > MAX_FURNITURE:
        raise Refused(TOO_MANY)
    for number, piece in enumerate(_in_order(found.pieces, "equipment"), start=1):
        ident = f"e{number}"
        ops.append(_place(ident, piece))
        _say(out, ident, "equipment", piece.name, piece.sure, piece.why, piece.clues)
    columns = [p for p in found.pieces if p.kind == "column"]
    for number, piece in enumerate(columns, start=1):
        x, y = piece.center
        across = round(piece.angle / 90) % 2 == 1
        w, d = (piece.d, piece.w) if across else (piece.w, piece.d)
        ops.append(
            {
                "op": "element.add",
                "id": f"k{number}",
                "type": "column",
                "path": [_pt((x, y))],
                "section": {"kind": "rect", "w": round(w, 1), "d": round(d, 1)},
                "base_z": 0,
            }
        )
        _say(out, f"k{number}", "column")
    for number, room in enumerate(found.rooms, start=1):
        ops.append(
            {"op": "note.add", "id": f"n{number}", "position": _pt(room.at), "text": room.name}
        )
        _say(out, f"n{number}", "room", room.name)
    if found.skipped:
        notes.append(f"No puse {found.skipped} figuras chicas sin nombre.")


def _questions(found: Found, k: float) -> list[dict[str, Any]]:
    """Lo escrito en la planta que no se pudo unir a nada. Lo repetido se pregunta una vez."""
    asked: dict[tuple[str, str], list[Label]] = {}
    for mark in found.loose_codes:
        asked.setdefault(("code", mark.text), []).append(mark.label)
    for label in found.unused:
        asked.setdefault(("text", label.text[:80]), []).append(label)
    return [
        {
            "kind": kind,
            "subject": subject,
            "text": f"No encontré la pieza del código {subject}. ¿Cuál es?"
            if kind == "code"
            else f"¿A qué se refiere “{subject}”?",
            "at": [[round(v / k, 3) for v in t.at] for t in labels],
        }
        for (kind, subject), labels in asked.items()
    ]


def _thickness(mm: float) -> float:
    """El dibujo trae fracciones de milímetro: un muro de 149,6 es de 150."""
    whole = round(mm / 5) * 5
    return float(whole if abs(whole - mm) <= 2.0 else round(mm, 1))
