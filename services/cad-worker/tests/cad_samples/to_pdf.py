"""Escritor de PDF que imita el de "DWG To PDF.pc3" y sus parientes, sin dependencias nuevas.

Cada objeto del CAD sale como un trazo aparte, con su grosor y color; las coordenadas son enteros
en la resolución del trazador y se achican con `cm`. Las costumbres de cada oficina van en
`PdfStyle`. La misma entrada produce siempre los mismos bytes."""

from __future__ import annotations

import functools
import io
import math
import zlib
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

import matplotlib
import numpy as np
import pypdfium2 as pdfium
import shapely
from shapely.geometry import MultiLineString, Polygon

from tests.cad_samples import stroke_font
from tests.cad_samples.draw import (
    Arc,
    Circle,
    Dim,
    Drawing,
    Entity,
    Fill,
    Hatch,
    Insert,
    Line,
    LineType,
    Poly,
    Text,
)
from tests.cad_samples.spec import Placement, Pt

PT_PER_MM = 72 / 25.4
NARROW = 0.82  # factor de ancho del texto, como en los estilos de CAD

# Patrones de línea en mm de papel: trazo, espacio, trazo, espacio…
DASHES: dict[LineType, tuple[float, ...]] = {
    "solid": (),
    "hidden": (2.0, 1.0),
    "center": (8.0, 1.5, 1.5, 1.5),
}

# Grosor en mm de papel y color por tipo de objeto.
PENS: dict[str, tuple[float, tuple[float, float, float]]] = {
    "wall": (0.5, (0, 0, 0)),
    "column": (0.5, (0, 0, 0)),
    "partition": (0.35, (0, 0, 0)),
    "wall_hatch": (0.09, (0.5, 0.5, 0.5)),
    "door": (0.2, (0, 0.5, 0)),
    "window": (0.2, (0, 0.5, 0.5)),
    "equipment": (0.25, (0, 0, 1)),
    "equipment_detail": (0.13, (0.35, 0.35, 0.35)),
    "hood": (0.18, (1, 0, 1)),
    "furniture": (0.18, (0.6, 0.3, 0)),
    "duct": (0.25, (1, 0, 1)),
    "dim": (0.13, (1, 0, 0)),
    "axis": (0.13, (1, 0, 0)),
    "tile": (0.05, (0.7, 0.7, 0.7)),
    "frame": (0.5, (0, 0, 0)),
}
_THIN = (0.18, (0.0, 0.0, 0.0))


@dataclass(frozen=True)
class PdfStyle:
    unit: float = 0.12  # puntos por unidad de usuario (0.12 = 600 dpi); 1.0: sin `cm`
    arcs: Literal["bezier", "segments"] = "bezier"
    # truetype: WinAnsi; cid: Identity-H; shx: trazos + anotación; strokes: trazos sin nada legible
    text: Literal["truetype", "cid", "shx", "strokes"] = "truetype"
    rotate: Literal[0, 90] = 0
    layers: dict[str, str] | None = None  # tipo de objeto → capa (contenido opcional)
    dashes: Literal["operator", "pieces"] = "operator"
    triangles: bool = False  # rellenos sólidos partidos en triángulos
    color: bool = True
    chain_lines: bool = False  # líneas seguidas del mismo lápiz en un solo trazo
    reduce: float = 1.0  # "ajustar a la hoja": cuánto se achicó el papel
    scan: bool = False  # la página es una foto


def placement(d: Drawing, style: PdfStyle) -> Placement:
    k = d.denominator * style.reduce / PT_PER_MM
    x0, y0, _, _ = d.sheet
    return Placement(k, -x0 / k, -y0 / k)


Affine = tuple[float, float, float, float, float, float]
IDENTITY: Affine = (1, 0, 0, 1, 0, 0)


def _apply(m: Affine, p: Pt) -> Pt:
    return m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]


def _compose(outer: Affine, inner: Affine) -> Affine:
    a, b = _apply(outer, (inner[4], inner[5]))
    o = outer
    i = inner
    return (
        o[0] * i[0] + o[2] * i[1],
        o[1] * i[0] + o[3] * i[1],
        o[0] * i[2] + o[2] * i[3],
        o[1] * i[2] + o[3] * i[3],
        a,
        b,
    )


def _insert_matrix(e: Insert) -> Affine:
    t = math.radians(e.rotation)
    c, s = math.cos(t), math.sin(t)
    return (c * e.sx, s * e.sx, -s * e.sy, c * e.sy, e.at[0], e.at[1])


def hatch_lines(h: Hatch) -> list[tuple[Pt, Pt]]:
    """Las líneas de un achurado, cortadas en el borde. Parten del 0,0 del dibujo."""
    shape = Polygon(h.rings[0], h.rings[1:])
    x0, y0, x1, y1 = shape.bounds
    out: list[tuple[Pt, Pt]] = []
    for angle in h.angles:
        t = math.radians(angle)
        u, n = (math.cos(t), -math.sin(t)), (math.sin(t), math.cos(t))
        corners = [(x, y) for x in (x0, x1) for y in (y0, y1)]
        along = [x * u[0] + y * u[1] for x, y in corners]
        across = [x * n[0] + y * n[1] for x, y in corners]
        rays = [
            tuple(
                (u[0] * s + n[0] * i * h.spacing, u[1] * s + n[1] * i * h.spacing)
                for s in (min(along) - 1, max(along) + 1)
            )
            for i in range(
                math.ceil(min(across) / h.spacing), math.floor(max(across) / h.spacing) + 1
            )
        ]
        if not rays:
            continue
        cut = MultiLineString(rays).intersection(shape)
        for part in getattr(cut, "geoms", [cut]):
            if part.geom_type == "LineString" and part.length > 1:
                out.append((part.coords[0], part.coords[-1]))
    return out


def text_axes(angle: float) -> tuple[Pt, Pt]:
    """Dirección de lectura y dirección hacia arriba del texto, con Y hacia abajo."""
    t = math.radians(angle)
    return (math.cos(t), -math.sin(t)), (-math.sin(t), -math.cos(t))


def explode_dim(d: Dim, drawing: Drawing) -> list[Entity]:
    """Líneas, ticks o flechas y texto de una cota, como la deja el CAD al imprimir."""
    k = drawing.denominator
    h = drawing.style.text_height * k
    if d.axis == "x":
        u = (1.0 if d.b[0] > d.a[0] else -1.0, 0.0)
    elif d.axis == "y":
        u = (0.0, 1.0 if d.b[1] > d.a[1] else -1.0)
    else:
        size = math.dist(d.a, d.b)
        u = (d.b[0] - d.a[0]) / size, (d.b[1] - d.a[1]) / size
    n = (-u[1], u[0])
    ends: list[Pt] = []
    out: list[Entity] = []
    for p in (d.a, d.b):
        off = (d.line_at[0] - p[0]) * n[0] + (d.line_at[1] - p[1]) * n[1]
        way = 1.0 if off > 0 else -1.0
        end = (p[0] + n[0] * off, p[1] + n[1] * off)
        ends.append(end)
        if abs(off) > 1.5 * k:
            start = (p[0] + n[0] * way * k, p[1] + n[1] * way * k)
            out.append(Line(start, (end[0] + n[0] * way * k, end[1] + n[1] * way * k), "dim"))
    pa, pb = ends
    length = math.dist(pa, pb)
    angle = math.degrees(math.atan2(-u[1], u[0]))
    while angle > 90.01:
        angle -= 180
    while angle <= -89.99:
        angle += 180
    _, up = text_axes(angle)
    width = stroke_font.text_width(d.text, h)
    mid = ((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2)
    outside = width + h > length
    split = drawing.style.dim_split

    def on(t: float, lift: float = 0.0) -> Pt:
        return pa[0] + u[0] * t + up[0] * lift, pa[1] + u[1] * t + up[1] * lift

    if outside:
        reach = length + h + width
        out.append(Line(pa, on(reach if not split else length + h * 0.5), "dim"))
        at = on(length + h * 0.7 + width / 2, (1.6 if split else 2.4) * h)
    elif split:
        gap = width / 2 + 0.4 * h
        out += [Line(pa, on(length / 2 - gap), "dim"), Line(on(length / 2 + gap), pb, "dim")]
        at = mid
    else:
        out.append(Line(pa, pb, "dim"))
        at = on(length / 2, 0.9 * h)
    for p, way in ((pa, 1.0), (pb, -1.0)):
        if drawing.style.dim_arrow:
            tail = (p[0] + u[0] * way * h, p[1] + u[1] * way * h)
            side = (n[0] * h / 6, n[1] * h / 6)
            tip = (
                p,
                (tail[0] + side[0], tail[1] + side[1]),
                (tail[0] - side[0], tail[1] - side[1]),
            )
            out.append(Fill((tip,), "dim"))
        else:
            q = 0.45 * h
            tick = ((u[0] + up[0]) * q, (u[1] + up[1]) * q)
            out.append(
                Line((p[0] - tick[0], p[1] - tick[1]), (p[0] + tick[0], p[1] + tick[1]), "dim_tick")
            )
    out.append(Text(d.text, at, h, "dim_text", angle))
    return out


# --- Fuente ----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Font:
    data: bytes
    gids: dict[str, int]
    widths: dict[str, float]  # milésimas de em
    cap_height: float  # em


@functools.lru_cache(maxsize=16)
def load_font(chars: str) -> Font:
    """DejaVu Sans (viene con matplotlib) recortada a las letras que se usan."""
    # Aquí y no arriba: fontTools.subset demora en cargar y no todas las muestras lo usan.
    from fontTools import subset  # type: ignore[import-untyped]
    from fontTools.ttLib import TTFont  # type: ignore[import-untyped]

    source = Path(matplotlib.get_data_path()) / "fonts" / "ttf" / "DejaVuSans.ttf"
    ttf = TTFont(source, recalcTimestamp=False)
    options = subset.Options()
    options.layout_features = []
    options.hinting = False
    options.name_IDs = [1, 2, 4, 6]
    options.drop_tables += ["DSIG", "GSUB", "GPOS", "GDEF", "kern", "FFTM"]
    cutter = subset.Subsetter(options)
    cutter.populate(text=chars)
    cutter.subset(ttf)
    names = ttf.getBestCmap()
    em = ttf["head"].unitsPerEm
    out = io.BytesIO()
    ttf.save(out)
    return Font(
        out.getvalue(),
        {c: ttf.getGlyphID(names[ord(c)]) for c in chars},
        {c: ttf["hmtx"][names[ord(c)]][0] * 1000 / em for c in chars},
        0.729,
    )


def _all_text(drawing: Drawing) -> str:
    texts = [e.text if isinstance(e, Dim) else e.content for e in _texts(drawing)]
    return "".join(texts)


def _texts(drawing: Drawing) -> list[Text | Dim]:
    every = [*drawing.entities, *(e for b in drawing.blocks.values() for e in b)]
    return [e for e in every if isinstance(e, Text | Dim)]


# --- Página ----------------------------------------------------------------------------------


@dataclass
class Page:
    media: tuple[float, float]
    rotate: int
    content: bytes
    annotations: list[tuple[str, tuple[float, float, float, float]]] = field(default_factory=list)
    layers: list[str] = field(default_factory=list)
    image: tuple[int, int, bytes] | None = None


class _Painter:
    def __init__(self, drawing: Drawing, style: PdfStyle, font: Font | None) -> None:
        self.d = drawing
        self.style = style
        self.font = font
        self.place = placement(drawing, style)
        self.width = drawing.paper[0] * PT_PER_MM / style.reduce
        self.height = drawing.paper[1] * PT_PER_MM / style.reduce
        self.ops: list[str] = []
        self.pen: tuple[Any, ...] = ()
        self.layer = ""
        self.layers: list[str] = []
        self.annotations: list[tuple[str, tuple[float, float, float, float]]] = []
        self.last: Pt | None = None

    # Coordenadas: mm del plano → puntos de la página sin girar → unidades de usuario

    def page_pt(self, p: Pt) -> Pt:
        x, y = self.place.apply(p)
        return (y, x) if self.style.rotate == 90 else (x, self.height - y)

    def num(self, value: float) -> str:
        if self.style.unit == 1.0:
            return f"{value:.3f}".rstrip("0").rstrip(".") if value % 1 else f"{value:.0f}"
        return f"{round(value / self.style.unit)}"

    def xy(self, p: Pt) -> str:
        x, y = self.page_pt(p)
        return f"{self.num(x)} {self.num(y)}"

    # Estado gráfico

    def use(self, role: str, ltype: LineType) -> None:
        if self.style.layers is not None:
            layer = self.style.layers.get(role, "0")
            if layer != self.layer:
                self.close_layer()
                if layer not in self.layers:
                    self.layers.append(layer)
                self.ops.append(f"/OC /MC{self.layers.index(layer)} BDC")
                self.layer = layer
        mm, color = PENS.get(role, _THIN)
        if not self.style.color:
            color = (0, 0, 0) if role not in ("wall_hatch", "tile") else color
        dash = DASHES[ltype] if self.style.dashes == "operator" else ()
        if (mm, color, dash) == self.pen:
            return
        self.pen = (mm, color, dash)
        self.last = None
        rgb = " ".join(f"{c:g}" for c in color)
        width = mm * PT_PER_MM / self.style.reduce
        pattern = " ".join(self.num(max(m * PT_PER_MM / self.style.reduce, 0.2)) for m in dash)
        size = width / self.style.unit
        self.ops.append(f"{size:.3g} w {rgb} RG {rgb} rg [{pattern}] 0 d")

    def close_layer(self) -> None:
        self.last = None
        if self.layer:
            self.ops.append("EMC")
            self.layer = ""

    # Trazos

    def segment(self, a: Pt, b: Pt, ltype: LineType) -> None:
        if ltype != "solid" and self.style.dashes == "pieces":
            for p, q in self._pieces(a, b, ltype):
                self.ops.append(f"{self.xy(p)} m {self.xy(q)} l S")
            return
        if self.style.chain_lines and self.last == a and self.ops[-1].endswith(" l S"):
            self.ops[-1] = f"{self.ops[-1][:-2]} {self.xy(b)} l S"
        else:
            self.ops.append(f"{self.xy(a)} m {self.xy(b)} l S")
        self.last = b

    def _pieces(self, a: Pt, b: Pt, ltype: LineType) -> list[tuple[Pt, Pt]]:
        length = math.dist(a, b)
        u = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        out: list[tuple[Pt, Pt]] = []
        pattern = [m * self.d.denominator for m in DASHES[ltype]]
        t, i = 0.0, 0
        while t < length:
            end = min(t + pattern[i % len(pattern)], length)
            if i % 2 == 0:
                out.append(
                    ((a[0] + u[0] * t, a[1] + u[1] * t), (a[0] + u[0] * end, a[1] + u[1] * end))
                )
            t, i = end, i + 1
        return out

    def path(self, points: Sequence[Pt], closed: bool, paint: str = "S") -> None:
        self.last = None
        parts = [f"{self.xy(points[0])} m", *(f"{self.xy(p)} l" for p in points[1:])]
        self.ops.append(" ".join([*parts, *(["h"] if closed else []), paint]))

    def arc(self, m: Affine, c: Pt, r: float, start: float, end: float) -> None:
        self.last = None
        full = end - start >= 359.9

        def at(deg: float, rx: float = 0.0) -> Pt:
            t = math.radians(deg)
            # rx: cuánto avanzar por la tangente (puntos de control de Bézier).
            x = c[0] + r * math.cos(t) - rx * math.sin(t)
            y = c[1] + r * math.sin(t) + rx * math.cos(t)
            return _apply(m, (x, y))

        if self.style.arcs == "segments":
            size = r * math.hypot(m[0], m[1]) / self.place.mm_per_unit
            step = max(4.0, min(15.0, math.degrees(1.6 / max(size, 0.1))))
            count = max(2, math.ceil((end - start) / step))
            points = [at(start + (end - start) * i / count) for i in range(count + 1)]
            self.path(points[:-1] if full else points, full)
            return
        count = max(1, math.ceil((end - start) / 90 - 1e-6))
        sweep = (end - start) / count
        k = 4 / 3 * math.tan(math.radians(sweep) / 4) * r
        parts = [f"{self.xy(at(start))} m"]
        for i in range(count):
            a, b = start + i * sweep, start + (i + 1) * sweep
            parts.append(f"{self.xy(at(a, k))} {self.xy(at(b, -k))} {self.xy(at(b))} c")
        self.ops.append(" ".join([*parts, "S"]))

    # Texto

    def text(self, t: Text) -> None:
        self.last = None
        along, up = text_axes(t.angle)
        if self.style.text in ("shx", "strokes"):
            self._stroke_text(t, along, up)
            return
        assert self.font is not None
        size = t.height / self.font.cap_height
        width = sum(self.font.widths[c] for c in t.content) / 1000 * size * NARROW
        start = (
            t.at[0] - along[0] * width / 2 - up[0] * t.height / 2,
            t.at[1] - along[1] * width / 2 - up[1] * t.height / 2,
        )
        zero = self.page_pt((0, 0))

        def way(v: Pt, scale: float) -> str:
            x, y = self.page_pt(v)
            k = self.place.mm_per_unit * scale
            return f"{(x - zero[0]) * k:.4g} {(y - zero[1]) * k:.4g}"

        points = size / self.place.mm_per_unit / self.style.unit
        if self.style.text == "cid":
            shown = "<" + "".join(f"{self.font.gids[c]:04X}" for c in t.content) + ">"
        else:
            shown = "<" + t.content.encode("cp1252").hex().upper() + ">"
        matrix = f"{way(along, NARROW)} {way(up, 1)} {self.xy(start)}"
        self.ops.append(f"BT /F1 {points:.4g} Tf {matrix} Tm {shown} Tj ET")

    def _stroke_text(self, t: Text, along: Pt, up: Pt) -> None:
        k = t.height / stroke_font.HEIGHT
        width = stroke_font.text_width(t.content, t.height)

        def at(x: float, y: float) -> Pt:
            dx, dy = x * k - width / 2, y * k - t.height / 2
            return (
                t.at[0] + along[0] * dx + up[0] * dy,
                t.at[1] + along[1] * dx + up[1] * dy,
            )

        for i, char in enumerate(t.content):
            for stroke in stroke_font.glyph(char):
                self.path([at(i * stroke_font.ADVANCE + x, y) for x, y in stroke], False)
        if self.style.text == "shx":
            wide = width / k
            corners = [self.page_pt(at(x, y)) for x in (0.0, wide) for y in (0.0, 6.0)]
            xs, ys = [c[0] for c in corners], [c[1] for c in corners]
            self.annotations.append((t.content, (min(xs), min(ys), max(xs), max(ys))))

    # Entidades

    def draw(self, e: Entity, m: Affine = IDENTITY) -> None:
        match e:
            case Line(a, b, role, ltype):
                self.use(role, ltype)
                self.segment(_apply(m, a), _apply(m, b), ltype)
            case Poly(points, closed, role, ltype):
                self.use(role, ltype)
                pts = [_apply(m, p) for p in points]
                if ltype != "solid" and self.style.dashes == "pieces":
                    ring = [*pts, pts[0]] if closed else pts
                    for p, q in zip(ring, ring[1:], strict=False):
                        self.segment(p, q, ltype)
                else:
                    self.path(pts, closed)
            case Arc(c, r, start, end, role):
                self.use(role, "solid")
                self.arc(m, c, r, start, end)
            case Circle(c, r, role, ltype):
                self.use(role, ltype)
                self.arc(m, c, r, 0, 360)
            case Fill(rings, role):
                self.use(role, "solid")
                self._fill([[_apply(m, p) for p in ring] for ring in rings])
            case Hatch():
                self.use(e.role, "solid")
                for a, b in hatch_lines(e):
                    self.segment(a, b, "solid")
            case Text():
                self.use(e.role, "solid")
                self.text(e)
            case Insert():
                inner = _compose(m, _insert_matrix(e))
                for shape in self.d.blocks[e.block]:
                    self.draw(shape, inner)
            case Dim():
                for part in explode_dim(e, self.d):
                    self.draw(part)

    def _fill(self, rings: list[list[Pt]]) -> None:
        if self.style.triangles:
            shape = Polygon(rings[0], rings[1:])
            for part in shapely.constrained_delaunay_triangles(shape).geoms:
                self.path(part.exterior.coords[:3], True, "f")
            return
        self.last = None
        parts: list[str] = []
        for ring in rings:
            parts.append(f"{self.xy(ring[0])} m")
            parts += [f"{self.xy(p)} l" for p in ring[1:]]
            parts.append("h")
        self.ops.append(" ".join([*parts, "f*"]))

    def page(self) -> Page:
        for e in self.d.entities:
            self.draw(e)
        self.close_layer()
        w, h = self.width, self.height
        media = (h, w) if self.style.rotate == 90 else (w, h)
        u = self.style.unit
        head = [f"q 0 0 {media[0]:.2f} {media[1]:.2f} re W n"]
        if u != 1.0:
            head.append(f"{u:g} 0 0 {u:g} 0 0 cm")
        head.append("1 J 1 j")
        content = "\n".join([*head, *self.ops, "Q"]).encode("ascii")
        return Page(media, self.style.rotate, content, self.annotations, self.layers)


# --- Archivo ---------------------------------------------------------------------------------


class _File:
    def __init__(self) -> None:
        self.objects: list[bytes] = []

    def reserve(self) -> int:
        self.objects.append(b"")
        return len(self.objects)

    def set(self, number: int, body: str | bytes) -> None:
        self.objects[number - 1] = body.encode("latin-1") if isinstance(body, str) else body

    def add(self, body: str | bytes) -> int:
        number = self.reserve()
        self.set(number, body)
        return number

    def stream(self, data: bytes, extra: str = "") -> int:
        packed = zlib.compress(data, 6)
        head = f"<< /Length {len(packed)} /Filter /FlateDecode{extra} >>\nstream\n"
        return self.add(head.encode("ascii") + packed + b"\nendstream")

    def bytes(self, root: int, info: int) -> bytes:
        out = bytearray(b"%PDF-1.6\n%\xe2\xe3\xcf\xd3\n")
        offsets: list[int] = []
        for number, body in enumerate(self.objects, start=1):
            offsets.append(len(out))
            out += f"{number} 0 obj\n".encode("ascii") + body + b"\nendobj\n"
        start = len(out)
        out += f"xref\n0 {len(self.objects) + 1}\n0000000000 65535 f \n".encode("ascii")
        for offset in offsets:
            out += f"{offset:010d} 00000 n \n".encode("ascii")
        out += (
            f"trailer\n<< /Size {len(self.objects) + 1} /Root {root} 0 R /Info {info} 0 R >>\n"
            f"startxref\n{start}\n%%EOF\n"
        ).encode("ascii")
        return bytes(out)


def _string(text: str) -> str:
    return "<FEFF" + text.encode("utf-16-be").hex().upper() + ">"


def _font_object(file: _File, font: Font, cid: bool) -> int:
    program = file.stream(font.data, f" /Length1 {len(font.data)}")
    descriptor = file.add(
        f"<< /Type /FontDescriptor /FontName /AAAAAB+DejaVuSans /Flags {4 if cid else 32} "
        "/FontBBox [-1021 -463 1793 1232] /ItalicAngle 0 /Ascent 928 /Descent -236 "
        f"/CapHeight 729 /StemV 80 /FontFile2 {program} 0 R >>"
    )
    if not cid:
        by_code = {c.encode("cp1252")[0]: w for c, w in font.widths.items()}
        widths = " ".join(f"{by_code.get(code, 0):.0f}" for code in range(32, 256))
        return file.add(
            "<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAB+DejaVuSans /FirstChar 32 "
            f"/LastChar 255 /Widths [{widths}] /Encoding /WinAnsiEncoding "
            f"/FontDescriptor {descriptor} 0 R >>"
        )
    pairs = sorted((gid, c) for c, gid in font.gids.items())
    rows = "\n".join(f"<{gid:04X}> <{ord(c):04X}>" for gid, c in pairs)
    cmap = (
        "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n"
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n"
        "/CMapName /Adobe-Identity-UCS def /CMapType 2 def\n"
        "1 begincodespacerange <0000> <FFFF> endcodespacerange\n"
        f"{len(pairs)} beginbfchar\n{rows}\nendbfchar\n"
        "endcmap CMapName currentdict /CMap defineresource pop end end"
    )
    to_unicode = file.stream(cmap.encode("ascii"))
    widths = " ".join(f"{gid} [{font.widths[c]:.0f}]" for gid, c in pairs)
    child = file.add(
        "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /AAAAAB+DejaVuSans "
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
        f"/FontDescriptor {descriptor} 0 R /CIDToGIDMap /Identity /W [{widths}] >>"
    )
    return file.add(
        "<< /Type /Font /Subtype /Type0 /BaseFont /AAAAAB+DejaVuSans /Encoding /Identity-H "
        f"/DescendantFonts [{child} 0 R] /ToUnicode {to_unicode} 0 R >>"
    )


def _assemble(pages: Sequence[Page], font: Font | None, cid: bool) -> bytes:
    file = _File()
    root, tree = file.reserve(), file.reserve()
    info = file.add("<< /Producer (pdfplot16.hdi 16.2.55.0) /Creator (AutoCAD 2021) >>")
    font_ref = f"/Font << /F1 {_font_object(file, font, cid)} 0 R >>" if font else ""
    names = list(dict.fromkeys(name for page in pages for name in page.layers))
    groups = {name: file.add(f"<< /Type /OCG /Name {_string(name)} >>") for name in names}
    kids: list[int] = []
    for page in pages:
        resources = font_ref
        if page.image is not None:
            w, h, data = page.image
            image = file.stream(
                data,
                f" /Type /XObject /Subtype /Image /Width {w} /Height {h} "
                "/ColorSpace /DeviceGray /BitsPerComponent 8",
            )
            resources = f"/XObject << /Im1 {image} 0 R >>"
        if page.layers:
            refs = " ".join(f"/MC{i} {groups[n]} 0 R" for i, n in enumerate(page.layers))
            resources += f" /Properties << {refs} >>"
        content = file.stream(page.content)
        notes = [
            file.add(
                "<< /Type /Annot /Subtype /Square /T (AutoCAD SHX Text) "
                f"/Contents {_string(text)} /F 4 /C [] /BS << /W 0 >> "
                f"/Rect [{' '.join(f'{v:.3f}' for v in box)}] >>"
            )
            for text, box in page.annotations
        ]
        annots = f" /Annots [{' '.join(f'{n} 0 R' for n in notes)}]" if notes else ""
        rotate = f" /Rotate {page.rotate}" if page.rotate else ""
        kids.append(
            file.add(
                f"<< /Type /Page /Parent {tree} 0 R "
                f"/MediaBox [0 0 {page.media[0]:.3f} {page.media[1]:.3f}]{rotate} "
                f"/Contents {content} 0 R /Resources << {resources} >>{annots} >>"
            )
        )
    refs = " ".join(f"{k} 0 R" for k in kids)
    file.set(tree, f"<< /Type /Pages /Kids [{refs}] /Count {len(kids)} >>")
    optional = ""
    if groups:
        every = " ".join(f"{n} 0 R" for n in groups.values())
        optional = f" /OCProperties << /OCGs [{every}] /D << /Order [{every}] /ON [{every}] >> >>"
    file.set(root, f"<< /Type /Catalog /Pages {tree} 0 R{optional} >>")
    return file.bytes(root, info)


def _scan(data: bytes, dpi: float = 150.0) -> list[Page]:
    """Imprime el PDF y lo "escanea": gris, levemente chueco y con grano."""
    pages: list[Page] = []
    pdf = pdfium.PdfDocument(data)
    noise = np.random.default_rng(7)
    for sheet in pdf:
        width, height = sheet.get_size()
        picture = sheet.render(scale=dpi / 72, grayscale=True).to_pil()
        picture = picture.rotate(0.35, fillcolor=250, resample=2)
        pixels = np.asarray(picture, dtype=np.float64) * 0.94
        pixels += noise.normal(6, 4, pixels.shape)
        gray = np.clip(pixels, 0, 255).astype(np.uint8)
        rows, columns = gray.shape
        content = f"q {width:.3f} 0 0 {height:.3f} 0 0 cm /Im1 Do Q".encode("ascii")
        image = (columns, rows, gray.tobytes())
        pages.append(Page((width, height), 0, content, image=image))
    pdf.close()
    return pages


def write_pdf(path: Path, drawings: Sequence[Drawing], style: PdfStyle) -> Path:
    font = None
    if style.text in ("truetype", "cid"):
        font = load_font("".join(sorted({c for d in drawings for c in _all_text(d)} | {" "})))
    pages = [_Painter(d, style, font).page() for d in drawings]
    data = _assemble(pages, font, style.text == "cid")
    if style.scan:
        data = _assemble(_scan(data), None, False)
    path.write_bytes(data)
    return path
