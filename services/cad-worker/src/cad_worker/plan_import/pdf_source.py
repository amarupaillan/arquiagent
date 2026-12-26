"""Lectura de una página PDF con PDFium (BSD-3 / Apache-2.0): trazos, arcos, rellenos y textos en
su posición exacta, sin rasterizar.

- Las curvas pueden venir como Bézier o como muchos tramos cortos: `arcs.py` las reconoce.
- AutoCAD dibuja las letras SHX como trazos y deja el texto en una anotación por palabra.
- Las capas vienen como contenido opcional, si se exportaron."""

from __future__ import annotations

import ctypes
import math
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium
import pypdfium2.raw as c
from shapely import prepare
from shapely.errors import ShapelyError
from shapely.geometry import LineString, Polygon, box

from cad_worker.pdf_import.extract import MAX_ENTITIES, MAX_PAGES, check_input
from cad_worker.plan_import.arcs import fit, split_curves
from cad_worker.plan_import.model import Arc, Drawing, Label, Line, Point, Refused, Shape, bounds

PAGES_COUNTED = 60  # páginas en que se cuenta el dibujo; en las demás se supone que hay
MIN_VECTOR_ITEMS = 12  # un escaneo puede traer un marco o un par de rayas
MAX_FORM_DEPTH = 8
RESIZED = "arquiagent-dwf"  # lo escribe apps/web/lib/imports/dwf.ts
Matrix = tuple[float, float, float, float, float, float]


def _times(m: Matrix, n: Matrix) -> Matrix:
    """Primero `m`, después `n` (convención de PDF)."""
    return (
        m[0] * n[0] + m[1] * n[2],
        m[0] * n[1] + m[1] * n[3],
        m[2] * n[0] + m[3] * n[2],
        m[2] * n[1] + m[3] * n[3],
        m[4] * n[0] + m[5] * n[2] + n[4],
        m[4] * n[1] + m[5] * n[3] + n[5],
    )


def _at(m: Matrix, x: float, y: float) -> Point:
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def _open(path: Path) -> Any:
    check_input(path)
    try:
        doc = pdfium.PdfDocument(str(path))
    except pdfium.PdfiumError as exc:
        if "password" in str(exc).lower():
            raise Refused("Ese PDF tiene clave. Guárdelo sin clave y vuelva a subirlo.") from exc
        raise Refused(
            "No pude abrir ese PDF: está dañado o incompleto. Expórtelo de nuevo y súbalo."
        ) from exc
    if len(doc) > MAX_PAGES:
        raise Refused(
            f"Ese PDF tiene demasiadas páginas ({len(doc)}). Leo hasta {MAX_PAGES}: "
            "guarde solo la hoja de la planta."
        )
    if len(doc) == 0:
        raise Refused("Ese PDF no trae ninguna página. Expórtelo de nuevo desde su CAD.")
    return doc


def list_pages(path: Path) -> list[dict[str, Any]]:
    """Qué hay en cada página, para que la persona elija."""
    doc = _open(path)
    try:
        pages = []
        for index in range(len(doc)):
            if index >= PAGES_COUNTED:
                width, height = doc.get_page_size(index)
                pages.append(_page(index, width, height, "vector", 0))
                continue
            page = doc[index]
            width, height = page.get_size()
            paths, images = _count(page.raw, c.FPDFPage_CountObjects, c.FPDFPage_GetObject, 0)
            content = (
                "vector"
                if paths >= MIN_VECTOR_ITEMS
                else "scan"
                if images
                else "vector"
                if paths
                else "empty"
            )
            pages.append(_page(index, width, height, content, paths))
            page.close()
        return pages
    finally:
        doc.close()


def _page(index: int, width: float, height: float, content: str, items: int) -> dict[str, Any]:
    return {
        "index": index,
        "width": round(width, 2),
        "height": round(height, 2),
        "content": content,
        "items": items,
    }


def _count(owner: Any, count: Any, get: Any, depth: int) -> tuple[int, int]:
    paths = images = 0
    for i in range(count(owner)):
        obj = get(owner, i)
        kind = c.FPDFPageObj_GetType(obj)
        if kind == c.FPDF_PAGEOBJ_PATH:
            # Un solo trazo puede traer el dibujo entero: cuentan sus tramos, con tope.
            paths += min(20, 1 + c.FPDFPath_CountSegments(obj) // 4)
        elif kind == c.FPDF_PAGEOBJ_IMAGE:
            images += 1
        elif kind == c.FPDF_PAGEOBJ_FORM and depth < MAX_FORM_DEPTH:
            more = _count(obj, c.FPDFFormObj_CountObjects, c.FPDFFormObj_GetObject, depth + 1)
            paths, images = paths + more[0], images + more[1]
    return paths, images


def read_pdf(path: Path, index: int) -> Drawing:
    doc = _open(path)
    try:
        if not 0 <= index < len(doc):
            raise Refused(f"El PDF no tiene página {index + 1}.")
        page = doc[index]
        width, height = page.get_size()
        # El conversor de DWF no respeta el tamaño de la hoja: su escala impresa no sirve.
        real = doc.get_metadata_value("Creator") != RESIZED
        drawing = Drawing(width=width, height=height, true_size=real)
        reader = Reader(drawing, _to_screen(page))
        reader.walk(page.raw, c.FPDFPage_CountObjects, c.FPDFPage_GetObject, reader.screen, "", 0)
        reader.finish()
        _read_text(page, reader)
        _read_shx(page, reader)
        return reader.drawing
    finally:
        doc.close()


def _to_screen(page: Any) -> Matrix:
    """De coordenadas del PDF a pantalla (Y hacia abajo), con el giro de la página aplicado."""
    left, bottom, right, top = page.get_bbox()
    turn = c.FPDFPage_GetRotation(page.raw)
    if turn == 1:
        return (0, 1, 1, 0, -bottom, -left)
    if turn == 2:
        return (-1, 0, 0, 1, right, -bottom)
    if turn == 3:
        return (0, -1, -1, 0, top, right)
    return (1, 0, 0, -1, -left, top)


class Clip:
    """Zona visible de un trazo. Una referencia recortada en el CAD viaja entera en el PDF: lo que
    queda afuera no se ve ni se imprime, y no es parte del plano."""

    def __init__(self, shape: Any) -> None:
        self.shape = shape
        prepare(shape)

    def has(self, p: Point) -> bool:
        return bool(self.shape.intersects(box(p[0], p[1], p[0], p[1])))

    def cut(
        self, points: list[Point], closed: bool, filled: bool, stroked: bool
    ) -> list[tuple[list[Point], bool]] | None:
        """Las partes que se ven, como (puntos, relleno). None: se ve entero."""
        if not points:
            return []
        if self.shape.covers(box(*bounds(points))):
            return None
        out: list[tuple[list[Point], bool]] = []
        ring = [*points, points[0]] if closed and points[0] != points[-1] else points
        try:
            if filled and len(points) >= 3:
                seen = Polygon(points).buffer(0).intersection(self.shape)
                out += [(list(g.exterior.coords), True) for g in _parts(seen, "Polygon")]
            if stroked and len(ring) >= 2:
                seen = LineString(ring).intersection(self.shape)
                out += [(list(g.coords), False) for g in _parts(seen, "LineString")]
        except ShapelyError:
            return None
        return out


def _parts(shape: Any, kind: str) -> list[Any]:
    return [g for g in getattr(shape, "geoms", [shape]) if g.geom_type == kind and not g.is_empty]


class _Clips:
    """Los recortes de la hoja. Miles de trazos comparten el mismo, y leerlo entero es lento."""

    SAMPLES = 8

    def __init__(self) -> None:
        self.known: dict[tuple[Any, ...], Clip | None] = {}

    def of(self, obj: Any, m: Matrix) -> Clip | None:
        path = c.FPDFPageObj_GetClipPath(obj)
        count = c.FPDFClipPath_CountPaths(path) if path else 0
        if count <= 0:
            return None
        sizes = [c.FPDFClipPath_CountPathSegments(path, i) for i in range(count)]
        key: list[Any] = [m, *sizes]
        for i, size in enumerate(sizes):
            step = max(1, size // self.SAMPLES)
            key.extend(_clip_point(path, i, j)[1] for j in range(0, size, step))
        found = tuple(key)
        if found not in self.known:
            self.known[found] = self._read(path, sizes, m)
        return self.known[found]

    @staticmethod
    def _read(path: Any, sizes: list[int], m: Matrix) -> Clip | None:
        shape: Any = None
        for i, size in enumerate(sizes):
            rings: list[list[Point]] = []
            for j in range(size):
                kind, (x, y) = _clip_point(path, i, j)
                if kind == c.FPDF_SEGMENT_MOVETO or not rings:
                    rings.append([])
                rings[-1].append(_at(m, x, y))
            one: Any = Polygon()
            for ring in rings:
                if len(ring) >= 3:
                    one = one.union(Polygon(ring).buffer(0))
            shape = one if shape is None else shape.intersection(one)
        # Sin área no se entiende el recorte: mejor mostrar de más que esconder el plano.
        return Clip(shape) if shape is not None and shape.area > 0 else None


def _clip_point(path: Any, i: int, j: int) -> tuple[int, Point]:
    seg = c.FPDFClipPath_GetPathSegment(path, i, j)
    x, y = ctypes.c_float(), ctypes.c_float()
    c.FPDFPathSegment_GetPoint(seg, x, y)
    return c.FPDFPathSegment_GetType(seg), (x.value, y.value)


class Reader:
    """Arma el dibujo de una hoja a partir de sus trazos."""

    def __init__(self, drawing: Drawing, screen: Matrix) -> None:
        self.drawing = drawing
        self.screen = screen
        self.items = 0
        self.clips = _Clips()
        # Miles de trazos comparten la misma marca: su capa se lee una sola vez.
        self.layers: dict[int, str | None] = {}
        # Tramos seguidos que vinieron como trazos aparte: un arco puede venir así.
        self.chain: list[Point] = []
        self.chain_layer = ""
        self.chain_dashed = False

    # ---------- Objetos ----------

    def walk(self, owner: Any, count: Any, get: Any, m: Matrix, layer: str, depth: int) -> None:
        for i in range(count(owner)):
            obj = get(owner, i)
            kind = c.FPDFPageObj_GetType(obj)
            if kind == c.FPDF_PAGEOBJ_PATH:
                clip = self.clips.of(obj, m)
                self._path(obj, _times(_matrix(obj), m), _layer(obj, self.layers) or layer, clip)
            elif kind == c.FPDF_PAGEOBJ_IMAGE:
                self.drawing.images += 1
            elif kind == c.FPDF_PAGEOBJ_FORM and depth < MAX_FORM_DEPTH:
                self.walk(
                    obj,
                    c.FPDFFormObj_CountObjects,
                    c.FPDFFormObj_GetObject,
                    _times(_matrix(obj), m),
                    _layer(obj, self.layers) or layer,
                    depth + 1,
                )

    def _path(self, obj: Any, m: Matrix, layer: str, clip: Clip | None) -> None:
        fill, stroke = ctypes.c_int(), ctypes.c_int()
        c.FPDFPath_GetDrawMode(obj, fill, stroke)
        filled = fill.value != 0 and not _is_white(obj, c.FPDFPageObj_GetFillColor)
        stroked = stroke.value != 0 and not _is_white(obj, c.FPDFPageObj_GetStrokeColor)
        if not filled and not stroked:
            return
        dashed = stroked and c.FPDFPageObj_GetDashCount(obj) > 0
        for points, curves, closed in _subpaths(obj, m):
            if clip is None:
                self.add(points, curves, closed, layer, filled, stroked, dashed)
                continue
            shown = clip.cut(points, closed, filled, stroked)
            if shown is None:
                self.add(points, curves, closed, layer, filled, stroked, dashed)
                continue
            for part, solid in shown:
                self.add(part, False, solid, layer, solid, not solid, dashed and not solid)

    def add(
        self,
        points: list[Point],
        curves: bool,
        closed: bool,
        layer: str,
        filled: bool,
        stroked: bool,
        dashed: bool,
    ) -> None:
        """Un subtrazo ya en coordenadas de pantalla. También lo usan DWFx y SVG (`xml_source`)."""
        self.items += len(points)
        if self.items > MAX_ENTITIES * 15:
            raise Refused("El dibujo es demasiado grande. Exporte solo la planta.")
        if points and self._on_page(points):
            self._subpath(points, curves, closed, layer, filled, stroked, dashed)

    def _on_page(self, points: list[Point]) -> bool:
        x0, y0, x1, y1 = bounds(points)
        return x1 >= 0 and y1 >= 0 and x0 <= self.drawing.width and y0 <= self.drawing.height

    def _subpath(
        self,
        points: list[Point],
        curves: bool,
        closed: bool,
        layer: str,
        filled: bool,
        stroked: bool,
        dashed: bool,
    ) -> None:
        out = self.drawing
        if len(points) < 2:
            return
        if closed and math.dist(points[0], points[-1]) > 1e-6:
            points = [*points, points[0]]
        if stroked:
            out.trace.append(tuple(points))
        # Un trazo abierto y corto puede ser parte de un arco que sigue en el trazo siguiente.
        if stroked and not closed and not curves and len(points) <= 3:
            if self.chain and not (
                math.dist(self.chain[-1], points[0]) < 0.02
                and self.chain_layer == layer
                and self.chain_dashed == dashed
            ):
                self.finish()
            self.chain.extend(points[1:] if self.chain else points)
            self.chain_layer, self.chain_dashed = layer, dashed
            return
        self.finish()
        round_shape = fit(points, layer) if len(points) >= 5 else None
        if round_shape is not None:
            if isinstance(round_shape, Arc):
                out.arcs.append(round_shape)
            else:
                out.circles.append(round_shape)
            return
        whole = math.dist(points[0], points[-1]) < 0.02 and len(points) >= 4
        if whole:
            out.shapes.append(Shape(tuple(points[:-1]), layer, filled=filled))
        if stroked:
            self._strokes(points, layer, dashed)

    def _strokes(self, points: list[Point], layer: str, dashed: bool) -> None:
        straight, curved = split_curves(points)
        for run in curved:
            found = fit(run, layer)
            if isinstance(found, Arc):
                self.drawing.arcs.append(found)
            elif found is not None:
                self.drawing.circles.append(found)
        for run in straight:
            self.drawing.lines.extend(
                Line(a, b, layer, dashed=dashed) for a, b in zip(run, run[1:], strict=False)
            )

    def finish(self) -> None:
        if self.chain:
            chain, self.chain = self.chain, []
            if len(chain) >= 4 and math.dist(chain[0], chain[-1]) < 0.02:
                self.drawing.shapes.append(Shape(tuple(chain[:-1]), self.chain_layer))
            self._strokes(chain, self.chain_layer, self.chain_dashed)


def _matrix(obj: Any) -> Matrix:
    m = c.FS_MATRIX()
    if not c.FPDFPageObj_GetMatrix(obj, m):
        return (1, 0, 0, 1, 0, 0)
    return (m.a, m.b, m.c, m.d, m.e, m.f)


def _is_white(obj: Any, getter: Any) -> bool:
    r, g, b, a = (ctypes.c_uint() for _ in range(4))
    if not getter(obj, r, g, b, a):
        return False
    return a.value == 0 or min(r.value, g.value, b.value) >= 250


def _subpaths(obj: Any, m: Matrix) -> list[tuple[list[Point], bool, bool]]:
    """(puntos en pantalla, trae Bézier, cerrado) de cada subtrazo."""
    out: list[tuple[list[Point], bool, bool]] = []
    points: list[Point] = []
    controls: list[Point] = []
    curves = False
    x, y = ctypes.c_float(), ctypes.c_float()
    for i in range(c.FPDFPath_CountSegments(obj)):
        seg = c.FPDFPath_GetPathSegment(obj, i)
        kind = c.FPDFPathSegment_GetType(seg)
        c.FPDFPathSegment_GetPoint(seg, x, y)
        p = _at(m, x.value, y.value)
        if kind == c.FPDF_SEGMENT_MOVETO:
            if len(points) > 1:
                out.append((points, curves, False))
            points, controls, curves = [p], [], False
        elif kind == c.FPDF_SEGMENT_LINETO:
            if not points or math.dist(points[-1], p) > 1e-9:
                points.append(p)
        else:
            controls.append(p)
            if len(controls) == 3:
                curves = True
                points.extend(_bezier(points[-1], controls))
                controls = []
        if c.FPDFPathSegment_GetClose(seg) and points:
            out.append((points, curves, True))
            points, controls, curves = [points[0]], [], False
    if len(points) > 1:
        out.append((points, curves, False))
    return out


def _bezier(p0: Point, controls: list[Point], steps: int = 6) -> list[Point]:
    p1, p2, p3 = controls
    out = []
    for k in range(1, steps + 1):
        t = k / steps
        s = 1 - t
        w = (s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t)
        out.append(
            (
                w[0] * p0[0] + w[1] * p1[0] + w[2] * p2[0] + w[3] * p3[0],
                w[0] * p0[1] + w[1] * p1[1] + w[2] * p2[1] + w[3] * p3[1],
            )
        )
    return out


def _layer(obj: Any, known: dict[int, str | None] | None = None) -> str:
    """Capa del CAD, si el PDF las trae (contenido opcional marcado con /OC). `known`: lo ya leído
    de cada marca de la hoja, por su dirección; None si la marca no es de capa."""
    known = {} if known is None else known
    for i in range(c.FPDFPageObj_CountMarks(obj)):
        mark = c.FPDFPageObj_GetMark(obj, i)
        address = ctypes.addressof(mark.contents)
        if address not in known:
            known[address] = _layer_of(mark)
        found = known[address]
        if found is not None:
            return found
    return ""


def _layer_of(mark: Any) -> str | None:
    name = _utf16(lambda buf, n, out: c.FPDFPageObjMark_GetName(mark, buf, n, out))
    if name != "OC":
        return None
    name = _utf16(
        lambda buf, n, out: c.FPDFPageObjMark_GetParamStringValue(mark, b"Name", buf, n, out)
    )
    # Si el CAD la escribió en UTF-16, PDFium la entrega letra por letra con un cero al medio.
    return name.replace("\0", "").removeprefix("þÿ")


def _utf16(read: Any) -> str:
    size = ctypes.c_ulong()
    if not read(None, 0, size) or size.value < 2:
        return ""
    buf = ctypes.create_string_buffer(size.value)
    if not read(ctypes.cast(buf, ctypes.POINTER(c.FPDF_WCHAR)), size.value, size):
        return ""
    return buf.raw.decode("utf-16-le", "replace").rstrip("\0")


# ---------- Textos ----------


def _read_text(page: Any, reader: Reader) -> None:
    """Junta las letras en renglones según su lugar y su giro, no según cómo las cortó el CAD."""
    text = page.get_textpage()
    run: list[tuple[str, Point, float, float, tuple[float, float, float, float]]] = []

    def close() -> None:
        if run:
            label = _label(run)
            if label is not None:
                reader.drawing.labels.append(label)
            run.clear()

    left, right, bottom, top = (ctypes.c_double() for _ in range(4))
    ox, oy = ctypes.c_double(), ctypes.c_double()
    for i in range(c.FPDFText_CountChars(text.raw)):
        code = c.FPDFText_GetUnicode(text.raw, i)
        char = chr(code) if code else ""
        if not char.strip() or char == "\ufffe":
            continue
        c.FPDFText_GetCharOrigin(text.raw, i, ox, oy)
        c.FPDFText_GetCharBox(text.raw, i, left, right, bottom, top)
        angle = _screen_angle(c.FPDFText_GetCharAngle(text.raw, i), reader.screen)
        p, q = (
            _at(reader.screen, left.value, bottom.value),
            _at(reader.screen, right.value, top.value),
        )
        box = (min(p[0], q[0]), min(p[1], q[1]), max(p[0], q[0]), max(p[1], q[1]))
        size = c.FPDFText_GetFontSize(text.raw, i) * _text_scale(text.raw, i)
        origin = _at(reader.screen, ox.value, oy.value)
        if run and not _follows(run[-1], origin, angle, size):
            close()
        elif run and _spaced(
            run[-1], box, angle, size, run[-1][0][-1].isdigit() and char.isdigit()
        ):
            char = " " + char
        run.append((char, origin, angle, size, box))
    close()


def _text_scale(textpage: Any, i: int) -> float:
    m = c.FS_MATRIX()
    if not c.FPDFText_GetMatrix(textpage, i, m):
        return 1.0
    return math.hypot(m.c, m.d) or 1.0


def _screen_angle(angle: float, screen: Matrix) -> float:
    """PDFium entrega el giro en sentido horario visto en el PDF; aquí, visto en la pantalla."""
    x, y = math.cos(angle), -math.sin(angle)
    dx, dy = screen[0] * x + screen[2] * y, screen[1] * x + screen[3] * y
    return math.degrees(math.atan2(dy, dx))


_Char = tuple[str, Point, float, float, tuple[float, float, float, float]]


def _follows(last: _Char, origin: Point, angle: float, size: float) -> bool:
    if abs((last[2] - angle + 180) % 360 - 180) > 2 or abs(size / max(last[3], 1e-9) - 1) > 0.3:
        return False
    ux, uy = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    dx, dy = origin[0] - last[1][0], origin[1] - last[1][1]
    along, off = dx * ux + dy * uy, abs(-dx * uy + dy * ux)
    return off <= 0.25 * size and -0.2 * size <= along <= 2.0 * size


def _spaced(last: _Char, box: Any, angle: float, size: float, digits: bool = False) -> bool:
    """El 1 es angosto: entre cifras hace falta un hueco mayor para que sean dos números."""
    ux, uy = math.cos(math.radians(angle)), math.sin(math.radians(angle))

    def span(b: Any) -> tuple[float, float]:
        values = [x * ux + y * uy for x in (b[0], b[2]) for y in (b[1], b[3])]
        return min(values), max(values)

    return span(box)[0] - span(last[4])[1] > (0.45 if digits else 0.2) * size


def _label(run: list[_Char]) -> Label | None:
    text = " ".join("".join(ch[0] for ch in run).split())
    if not text:
        return None
    x0 = min(ch[4][0] for ch in run)
    y0 = min(ch[4][1] for ch in run)
    x1 = max(ch[4][2] for ch in run)
    y1 = max(ch[4][3] for ch in run)
    upright = abs(math.cos(math.radians(run[0][2]))) >= math.sqrt(0.5)
    return Label(
        text,
        ((x0 + x1) / 2, (y0 + y1) / 2),
        run[0][3] * 0.7,
        run[0][2],
        width=(x1 - x0) if upright else (y1 - y0),
    )


def _read_shx(page: Any, reader: Reader) -> None:
    seen = {(t.text, round(t.at[0]), round(t.at[1])) for t in reader.drawing.labels}
    for i in range(c.FPDFPage_GetAnnotCount(page.raw)):
        annot = c.FPDFPage_GetAnnot(page.raw, i)
        try:
            if "SHX" not in _annot_text(annot, b"T"):
                continue
            text = " ".join(_annot_text(annot, b"Contents").split())
            rect = c.FS_RECTF()
            if not text or not c.FPDFAnnot_GetRect(annot, rect):
                continue
        finally:
            c.FPDFPage_CloseAnnot(annot)
        p = _at(reader.screen, rect.left, rect.bottom)
        q = _at(reader.screen, rect.right, rect.top)
        w, h = abs(q[0] - p[0]), abs(q[1] - p[1])
        at = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if (text, round(at[0]), round(at[1])) in seen:
            continue
        vertical = len(text) > 1 and h > 1.3 * w
        reader.drawing.labels.append(
            Label(text, at, w if vertical else h, -90.0 if vertical else 0.0, max(w, h))
        )


def _annot_text(annot: Any, key: bytes) -> str:
    size = c.FPDFAnnot_GetStringValue(annot, key, None, 0)
    if size < 2:
        return ""
    buf = ctypes.create_string_buffer(size)
    c.FPDFAnnot_GetStringValue(annot, key, ctypes.cast(buf, ctypes.POINTER(c.FPDF_WCHAR)), size)
    return buf.raw.decode("utf-16-le", "replace").rstrip("\0")
