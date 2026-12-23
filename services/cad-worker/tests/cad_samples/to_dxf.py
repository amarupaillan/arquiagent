"""Escribe el dibujo como DXF con ezdxf: bloques, cotas y achurados de verdad, en las unidades,
capas y coordenadas que use cada oficina (`DxfStyle`). Aquí se invierte Y (el DXF va hacia arriba).
"""

from __future__ import annotations

import math
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from cad_worker.ezdxf_api import ezdxf
from ezdxf.document import Drawing as Document
from ezdxf.enums import TextEntityAlignment
from ezdxf.layouts.base import BaseLayout
from ezdxf.layouts.layout import Modelspace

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
    Poly,
    Text,
    Unit,
)
from tests.cad_samples.spec import Placement, Pt

MM_PER: dict[Unit, float] = {"mm": 1.0, "cm": 10.0, "m": 1000.0}

LAYERS_ES = {
    "wall": "MUROS",
    "partition": "TABIQUES",
    "wall_hatch": "ACHURADO",
    "column": "PILARES",
    "door": "PUERTAS",
    "window": "VENTANAS",
    "equipment": "EQUIPOS",
    "equipment_detail": "EQUIPOS",
    "hood": "CAMPANAS",
    "furniture": "MOBILIARIO",
    "duct": "DUCTOS",
    "dim": "COTAS",
    "axis": "EJES",
    "axis_bubble": "EJES",
    "axis_text": "EJES",
    "tile": "PAVIMENTO",
    "room": "TEXTOS",
    "equipment_text": "TEXTOS",
    "leader": "TEXTOS",
    "schedule": "NOMINA",
    "schedule_text": "NOMINA",
    "elevation_text": "TEXTOS",
    "title": "VINETA",
    "frame": "VINETA",
    "frame_thin": "VINETA",
    "north": "SIMBOLOS",
}
LAYERS_AIA = {
    "wall": "A-WALL",
    "partition": "A-WALL-PRTN",
    "wall_hatch": "A-WALL-PATT",
    "column": "S-COLS",
    "door": "A-DOOR",
    "window": "A-GLAZ",
    "equipment": "Q-CASE",
    "equipment_detail": "Q-CASE",
    "hood": "M-EQPM",
    "furniture": "I-FURN",
    "duct": "M-DUCT",
    "dim": "A-ANNO-DIMS",
    "axis": "S-GRID",
    "axis_bubble": "S-GRID",
    "axis_text": "S-GRID",
    "tile": "A-FLOR-PATT",
    "room": "A-ANNO-TEXT",
    "equipment_text": "A-ANNO-TEXT",
    "leader": "A-ANNO-TEXT",
    "schedule": "A-ANNO-SCHD",
    "schedule_text": "A-ANNO-SCHD",
    "elevation_text": "A-ANNO-TEXT",
    "title": "A-ANNO-TTLB",
    "frame": "A-ANNO-TTLB",
    "frame_thin": "A-ANNO-TTLB",
    "north": "A-ANNO-SYMB",
}
_COLORS = {"wall": 7, "dim": 1, "axis": 1, "door": 3, "window": 4, "equipment": 5, "tile": 8}

INSUNITS = {"none": 0, "in": 1, "mm": 4, "cm": 5, "m": 6}


@dataclass(frozen=True)
class DxfStyle:
    unit: Unit = "mm"
    insunits: int = 4  # lo que declara el archivo, que puede faltar (0) o estar equivocado
    layers: dict[str, str] = field(default_factory=dict)  # vacío: todo en la capa 0
    offset: Pt = (0.0, 0.0)  # unidades de dibujo: dónde cae el 0,0 del plano
    mtext: bool = False  # nombres con MTEXT y códigos de formato
    junk: bool = False  # capas apagadas y congeladas con restos de otra versión
    duplicates: bool = False  # líneas repetidas encima


def dxf_placement(style: DxfStyle) -> Placement:
    return Placement(MM_PER[style.unit], style.offset[0], style.offset[1], True)


@contextmanager
def _fixed_metadata() -> Iterator[None]:
    """Sin fecha ni identificador al azar: el mismo plano da el mismo archivo."""
    before = ezdxf.options.write_fixed_meta_data_for_testing
    ezdxf.options.write_fixed_meta_data_for_testing = True
    try:
        yield
    finally:
        ezdxf.options.write_fixed_meta_data_for_testing = before


class _Writer:
    def __init__(self, style: DxfStyle, drawing: Drawing) -> None:
        self.style = style
        self.d = drawing
        self.k = 1 / MM_PER[style.unit]
        self.place = dxf_placement(style)
        self.doc: Document = ezdxf.new("R2010", setup=False)
        self.doc.units = style.insunits
        self.doc.header["$INSUNITS"] = style.insunits
        self.doc.header["$MEASUREMENT"] = 1
        self.doc.header["$LTSCALE"] = drawing.denominator * self.k
        self._tables()

    def _tables(self) -> None:
        doc, k = self.doc, self.k
        doc.linetypes.add("HIDDEN", [3.0, 2.0, -1.0], description="Segmentada __ __ __")
        doc.linetypes.add("CENTER", [12.5, 8.0, -1.5, 1.5, -1.5], description="Eje ____ _ ____")
        doc.styles.add("ROTULO", font="arial.ttf")
        for role, name in self.style.layers.items():
            if name not in doc.layers:
                doc.layers.add(name, color=_COLORS.get(role, 7))
        s = self.d.style
        h = s.text_height * self.d.denominator * k
        factor = {"mm": 1.0, "cm": 0.1, "m": 0.001}[s.dim_unit] / k
        attribs: dict[str, Any] = {
            "dimtxt": h,
            "dimasz": h if s.dim_arrow else h * 0.6,
            "dimexe": h / 2,
            "dimexo": h / 2,
            "dimgap": h * 0.3,
            "dimtad": 0 if s.dim_split else 1,
            "dimtih": 0,
            "dimtoh": 0,
            "dimlfac": factor,
            "dimdec": 2 if s.dim_unit == "m" else 0,
            "dimdsep": ord(","),
            "dimzin": 0,
            "dimscale": 1.0,
            "dimtxsty": "ROTULO",
        }
        style = doc.dimstyles.add("COTAS", dxfattribs=attribs)
        if not s.dim_arrow:
            style.set_arrows(blk="ARCHTICK", blk1="ARCHTICK", blk2="ARCHTICK")

    def attribs(self, role: str, ltype: str = "solid") -> dict[str, Any]:
        out: dict[str, Any] = {"layer": self.style.layers.get(role, "0")}
        if ltype != "solid":
            out["linetype"] = {"hidden": "HIDDEN", "center": "CENTER"}[ltype]
        return out

    def draw(self, space: BaseLayout, e: Entity, local: bool = False) -> None:
        k = self.k

        def pt(p: Pt) -> Pt:
            return (p[0] * k, -p[1] * k) if local else self.place.apply(p)

        match e:
            case Line(a, b, role, ltype):
                space.add_line(pt(a), pt(b), dxfattribs=self.attribs(role, ltype))
            case Poly(points, closed, role, ltype):
                space.add_lwpolyline(
                    [pt(p) for p in points], close=closed, dxfattribs=self.attribs(role, ltype)
                )
            case Arc(c, r, start, end, role):
                space.add_arc(pt(c), r * k, -end, -start, dxfattribs=self.attribs(role))
            case Circle(c, r, role, ltype):
                space.add_circle(pt(c), r * k, dxfattribs=self.attribs(role, ltype))
            case Fill(rings, role):
                hatch = space.add_hatch(color=256, dxfattribs=self.attribs(role))
                self._paths(hatch, [[pt(p) for p in ring] for ring in rings])
            case Hatch(rings, pattern, angles, spacing, role):
                hatch = space.add_hatch(color=256, dxfattribs=self.attribs(role))
                gap = spacing * k
                lines: list[Any] = [
                    (
                        angle,
                        (0.0, 0.0),
                        (
                            -math.sin(math.radians(angle)) * gap,
                            math.cos(math.radians(angle)) * gap,
                        ),
                        [],
                    )
                    for angle in angles
                ]
                hatch.set_pattern_fill(pattern, color=256, scale=1.0, definition=lines)
                self._paths(hatch, [[pt(p) for p in ring] for ring in rings])
            case Text():
                self._text(space, e, pt(e.at))
            case Insert(block, at, role, rotation, sx, sy):
                space.add_blockref(
                    block,
                    pt(at),
                    dxfattribs={
                        **self.attribs(role),
                        "rotation": -rotation,
                        "xscale": sx,
                        "yscale": sy,
                        "zscale": abs(sx),
                    },
                )
            case Dim():
                assert isinstance(space, Modelspace)
                self._dim(space, e)

    def _paths(self, hatch: Any, rings: Sequence[Sequence[Pt]]) -> None:
        for i, ring in enumerate(rings):
            hatch.paths.add_polyline_path(ring, is_closed=True, flags=1 if i == 0 else 16)

    def _text(self, space: BaseLayout, t: Text, at: Pt) -> None:
        h = t.height * self.k
        if self.style.mtext and t.role in ("room", "equipment_text"):
            # Lo que deja el editor de texto de AutoCAD: fuente, alto, negrita y saltos.
            body = t.content.replace(" ", r"\P", 1) if t.role == "room" else t.content
            text = rf"{{\fArial|b1|i0|c0|p34;\H1.0x;\C3;{body}}}"
            mtext = space.add_mtext(
                text, dxfattribs={**self.attribs(t.role), "char_height": h, "style": "ROTULO"}
            )
            mtext.set_location(at, rotation=t.angle, attachment_point=5)
            return
        text_entity = space.add_text(
            t.content,
            height=h,
            rotation=t.angle,
            dxfattribs={**self.attribs(t.role), "style": "ROTULO", "width": 0.85},
        )
        text_entity.set_placement(at, align=TextEntityAlignment.MIDDLE_CENTER)

    def _dim(self, space: Modelspace, d: Dim) -> None:
        pt = self.place.apply
        common: dict[str, Any] = {
            "text": d.override or "<>",
            "dimstyle": "COTAS",
            "dxfattribs": self.attribs(d.role),
        }
        if d.axis == "aligned":
            length = math.dist(d.a, d.b)
            u = (d.b[0] - d.a[0]) / length, (d.b[1] - d.a[1]) / length
            off = (d.line_at[0] - d.a[0]) * u[1] - (d.line_at[1] - d.a[1]) * u[0]
            dim = space.add_aligned_dim(pt(d.a), pt(d.b), distance=off * self.k, **common)
        else:
            dim = space.add_linear_dim(
                base=pt(d.line_at),
                p1=pt(d.a),
                p2=pt(d.b),
                angle=0 if d.axis == "x" else 90,
                **common,
            )
        dim.render()

    def junk(self, space: Modelspace) -> None:
        """Restos de la versión anterior en capas que no se ven."""
        doc = self.doc
        doc.layers.add("MUROS_ANTIGUO", color=8).freeze()
        doc.layers.add("NO PLOT", color=6).off()
        x0, y0, x1, y1 = -900.0, 700.0, 5300.0, 4100.0
        at = self.place.apply
        for grow in (0.0, 200.0):
            corners = [
                (x0 - grow, y0 - grow),
                (x1 + grow, y0 - grow),
                (x1 + grow, y1 + grow),
                (x0 - grow, y1 + grow),
            ]
            space.add_lwpolyline(
                [at(p) for p in corners], close=True, dxfattribs={"layer": "MUROS_ANTIGUO"}
            )
        for i in range(12):
            space.add_line(
                at((i * 400.0, -300.0)),
                at((i * 400.0 + 900, 5000.0)),
                dxfattribs={"layer": "NO PLOT"},
            )
        space.add_text(
            "BORRAR", height=200 * self.k, dxfattribs={"layer": "NO PLOT"}
        ).set_placement(at((500, 500)))


def write_dxf(path: Path, drawings: Sequence[Drawing], style: DxfStyle) -> Path:
    """Todas las láminas van al espacio modelo; cada una ya trae sus coordenadas."""
    with _fixed_metadata():
        writer = _Writer(style, drawings[0])
        space = writer.doc.modelspace()
        for drawing in drawings:
            for name, shapes in drawing.blocks.items():
                if name in writer.doc.blocks:
                    continue
                block = writer.doc.blocks.new(name)
                for shape in shapes:
                    writer.draw(block, shape, local=True)
        for drawing in drawings:
            for e in drawing.entities:
                writer.draw(space, e)
        if style.duplicates:
            lines = [e for e in drawings[0].entities if isinstance(e, Line) and e.role == "wall"]
            for line in lines[::3]:
                writer.draw(space, line)
        if style.junk:
            writer.junk(space)
        writer.doc.saveas(path)
    return path
