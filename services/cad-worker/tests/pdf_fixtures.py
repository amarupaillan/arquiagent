"""PDF sintéticos con verdad conocida. Son planos de prueba construidos aquí, NO planos reales:
sirven para probar la lógica, no para afirmar precisión sobre planos de clientes.

Convención: las medidas del plano están en mm; se dibujan a escala 1:`denominator`, es decir
1 mm real = 72 / (25.4 * denominator) pt."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

PT_PER_MM_PAPER = 72.0 / 25.4


@dataclass(frozen=True)
class TruthWall:
    x0: float
    y0: float
    x1: float
    y1: float
    thickness: float


@dataclass
class Plan:
    walls: list[TruthWall] = field(default_factory=list)
    doors: list[tuple[float, float, float, float]] = field(default_factory=list)  # bbox mm
    dims: list[tuple[str, float, float, float]] = field(default_factory=list)  # (texto, x0, x1, y)
    denominator: float = 50.0

    @property
    def mm_per_pt(self) -> float:
        return self.denominator / PT_PER_MM_PAPER


def _pt(mm: float, plan: Plan) -> float:
    return mm / plan.mm_per_pt


def _draw_wall(shape: pymupdf.Shape, wall: TruthWall, plan: Plan) -> None:
    ln = math.hypot(wall.x1 - wall.x0, wall.y1 - wall.y0)
    ux, uy = (wall.x1 - wall.x0) / ln, (wall.y1 - wall.y0) / ln
    nx, ny = -uy, ux
    half = wall.thickness / 2
    for sign in (-1, 1):
        ax = wall.x0 + nx * sign * half
        ay = wall.y0 + ny * sign * half
        bx = wall.x1 + nx * sign * half
        by = wall.y1 + ny * sign * half
        shape.draw_line(
            pymupdf.Point(_pt(ax, plan), _pt(ay, plan)),
            pymupdf.Point(_pt(bx, plan), _pt(by, plan)),
        )
    # Las paredes sin hueco se cierran con tapas en los extremos.
    for px, py in ((wall.x0, wall.y0), (wall.x1, wall.y1)):
        ax = px + nx * half
        ay = py + ny * half
        bx = px - nx * half
        by = py - ny * half
        shape.draw_line(
            pymupdf.Point(_pt(ax, plan), _pt(ay, plan)),
            pymupdf.Point(_pt(bx, plan), _pt(by, plan)),
        )


def _draw_arc(shape: pymupdf.Shape, bbox: tuple[float, float, float, float], plan: Plan) -> None:
    """Cuarto de círculo dentro del bbox (mm): el arco de apertura de una puerta."""
    x0, y0, x1, y1 = bbox
    cx, cy = x0, y1
    r = x1 - x0
    # Bézier cúbica del cuarto de círculo de (cx, cy-r) a (cx+r, cy).
    k = 0.5523 * r
    p1 = pymupdf.Point(_pt(cx, plan), _pt(cy - r, plan))
    p2 = pymupdf.Point(_pt(cx + k, plan), _pt(cy - r, plan))
    p3 = pymupdf.Point(_pt(cx + r, plan), _pt(cy - k, plan))
    p4 = pymupdf.Point(_pt(cx + r, plan), _pt(cy, plan))
    shape.draw_bezier(p1, p2, p3, p4)


def write_vector_pdf(
    path: Path, plan: Plan, *, page_mm: tuple[float, float] = (9000, 7000), with_dims: bool = True
) -> Path:
    doc = pymupdf.open()
    page = doc.new_page(width=_pt(page_mm[0], plan), height=_pt(page_mm[1], plan))
    shape = page.new_shape()
    for wall in plan.walls:
        _draw_wall(shape, wall, plan)
    for bbox in plan.doors:
        _draw_arc(shape, bbox, plan)
    if with_dims:
        for text, x0, x1, y in plan.dims:
            shape.draw_line(
                pymupdf.Point(_pt(x0, plan), _pt(y, plan)),
                pymupdf.Point(_pt(x1, plan), _pt(y, plan)),
            )
            mid = (x0 + x1) / 2
            page.insert_text(
                pymupdf.Point(_pt(mid, plan) - 6, _pt(y, plan) - 2),
                text,
                fontsize=8,
            )
    shape.finish(color=(0, 0, 0), width=0.5)
    shape.commit()
    doc.save(path)
    doc.close()
    return path


def write_scan_pdf(path: Path, *, width_pt: float = 600.0, height_pt: float = 400.0) -> Path:
    """PDF sin vectores: una imagen raster ocupa toda la página."""
    doc = pymupdf.open()
    page = doc.new_page(width=width_pt, height=height_pt)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 300, 200), False)
    pix.set_rect(pix.irect, (240, 240, 240))
    page.insert_image(pymupdf.Rect(0, 0, width_pt, height_pt), pixmap=pix)
    doc.save(path)
    doc.close()
    return path


ORIGIN_MM = 1500.0  # desplazamiento para que todo caiga dentro de la página


def kitchen_plan(
    denominator: float = 50.0,
    door_radius: float = 300.0,
    walls: list[TruthWall] | None = None,
    furniture: list[TruthWall] | None = None,
) -> tuple[Plan, list[TruthWall]]:
    """Caja de 6000 × 4000 mm con muros de 150 mm, un hueco de puerta de 900 mm (2000–2900) en el
    muro superior y un tabique de 100 mm en x = 3000. Cotas de 6000, 3000 y 900 mm.

    `door_radius`: ancho del arco de apertura (mm); en el plano real la hoja abre con radio ≈ hueco.
    `walls`: muros reales adicionales (van a la verdad). `furniture`: objetos que parecen muros
    (mostradores, estantes) y NO deben proponerse como muro.

    Devuelve el plano dibujado y la verdad lógica (muro superior sin cortar, con un vano)."""
    o = ORIGIN_MM

    def w(x0: float, y0: float, x1: float, y1: float, t: float) -> TruthWall:
        return TruthWall(x0 + o, y0 + o, x1 + o, y1 + o, t)

    truth = [
        w(0, 0, 6000, 0, 150),
        w(6000, 0, 6000, 4000, 150),
        w(6000, 4000, 0, 4000, 150),
        w(0, 4000, 0, 0, 150),
        w(3000, 0, 3000, 4000, 100),
    ]
    plan = Plan(denominator=denominator)
    plan.walls = [
        w(0, 0, 2000, 0, 150),  # muro superior, tramo izquierdo
        w(2900, 0, 6000, 0, 150),  # tramo derecho (hueco de puerta entre medio)
        *truth[1:],
        *(walls or []),
        *(furniture or []),
    ]
    truth = [*truth, *(walls or [])]
    plan.doors = [(2000 + o, -door_radius + o, 2000 + door_radius + o, o)]
    plan.dims = [
        ("6000", o, 6000 + o, 4600 + o),
        ("3000", o, 3000 + o, -600 + o),
        ("900", 2000 + o, 2900 + o, -1100 + o),
    ]
    return plan, truth
