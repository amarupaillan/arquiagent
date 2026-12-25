"""Códigos de equipo ("K23") que la oficina escribe sobre cada pieza.

La letra es la zona ("K.- COCINA CALIENTE") y el número, el equipo en el listado. El mismo número no
siempre es lo mismo en dos zonas, así que sin el listado el tipo no se deduce: se pregunta."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass, replace
from statistics import median

from shapely import STRtree, unary_union
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry

from cad_worker.plan_import.model import Drawing, Label
from cad_worker.plan_import.names import is_equipment_layer

_CODE = re.compile(r"^([A-Z]{1,2})(\d{1,3}) ?([a-z]?)$")
_ZONE = re.compile(r"^([A-Z]{1,2})\.- ?")
REACH_MM = 350.0  # del globo del código a su pieza
SIDE_MM = (120.0, 2600.0)


@dataclass(frozen=True, slots=True)
class Code:
    text: str
    label: Label

    @property
    def at(self) -> Point:
        return Point(self.label.at)


def code_text(text: str) -> str | None:
    """ "R61 a" → "R61a"."""
    found = _CODE.match(text.strip())
    return "".join(found.groups()) if found else None


def zone_name(text: str) -> str | None:
    """ "K.- COCINA CALIENTE" → "COCINA CALIENTE": el nombre de la zona."""
    found = _ZONE.match(text.strip())
    return text.strip()[found.end() :].strip() or None if found else None


def split_codes(labels: Sequence[Label]) -> list[Label]:
    """Dos códigos vecinos pueden venir en un solo texto: "P0 P10"."""
    out: list[Label] = []
    for label in labels:
        words = label.text.split()
        if len(words) < 2 or not all(code_text(w) for w in words):
            out.append(label)
            continue
        step = label.width / len(words)
        t = math.radians(label.angle)
        for i, word in enumerate(words):
            shift = (i - (len(words) - 1) / 2) * step
            at = label.at[0] + shift * math.cos(t), label.at[1] + shift * math.sin(t)
            out.append(replace(label, text=word, at=at, width=step))
    return out


def find_codes(labels: Sequence[Label], plan: Polygon) -> list[Code]:
    """Los de la planta. Solo si el plano nombra sus zonas con letra: "A4" suelto es un eje."""
    x0, y0, x1, y1 = plan.bounds
    ours = [t for t in labels if x0 <= t.at[0] <= x1 and y0 <= t.at[1] <= y1]
    zones = {m.group(1) for t in ours if (m := _ZONE.match(t.text.strip()))}
    letters = {z[0] for z in zones}
    found = [Code(text, t) for t in ours if (text := code_text(t.text)) and text[0] in letters]
    if not found:
        return []
    # Los globos de los ejes van con letra más grande; un carro chico puede llevarla más chica.
    usual = median(c.label.size for c in found)
    return [c for c in found if 0.6 * usual <= c.label.size <= 1.15 * usual]


def symbols(drawing: Drawing, codes: Sequence[Code], taken: Sequence[Polygon]) -> list[Polygon]:
    """Dibujos sueltos de equipos cerca de un código que no tiene pieza: un basurero, un lavamanos.
    Cada uno es lo que se toca entre sí, sin contar lo que ya es de otra pieza."""
    if not codes:
        return []
    near = [c.at.buffer(REACH_MM + 900.0) for c in codes]
    tree = STRtree(near)
    paths: list[tuple[tuple[tuple[float, float], ...], str]] = [
        ((ln.a, ln.b), ln.layer) for ln in drawing.lines if ln.block < 0 and not ln.dashed
    ]
    paths += [((a.start, a.mid, a.end), a.layer) for a in drawing.arcs if a.block < 0]
    strokes: dict[str, list[BaseGeometry]] = {}
    busy = [p.buffer(15.0) for p in taken]
    others = STRtree(busy)
    for points, layer in paths:
        if not is_equipment_layer(layer):
            continue
        stroke = LineString(points)
        if not len(tree.query(stroke, predicate="within")):
            continue
        if any(busy[i].contains(stroke) for i in others.query(stroke)):
            continue
        strokes.setdefault(layer, []).append(stroke.buffer(4.0, quad_segs=1))
    for circle in drawing.circles:
        if circle.block < 0 and is_equipment_layer(circle.layer):
            ring = Point(circle.center).buffer(circle.radius)
            if len(tree.query(ring, predicate="within")):
                strokes.setdefault(circle.layer, []).append(ring)
    # Por capa: una máquina arrimada a un mesón lo toca, pero va en otra.
    parts: list[Polygon] = []
    for own in strokes.values():
        whole = unary_union(own)
        hulls = [g.convex_hull for g in getattr(whole, "geoms", [whole])]
        parts += [
            h
            for h in hulls
            if isinstance(h, Polygon)
            and SIDE_MM[0] <= min(_sides(h))
            and max(_sides(h)) <= SIDE_MM[1]
        ]
    if not parts:
        return []
    # Lo que quedó adentro de otro dibujo es un detalle suyo.
    index = STRtree(parts)
    return [
        shape
        for i, shape in enumerate(parts)
        if not any(
            j != i
            and (parts[j].area, -j) > (shape.area, -i)
            and parts[j].intersection(shape).area > 0.8 * shape.area
            for j in index.query(shape)
        )
    ]


def _sides(shape: Polygon) -> tuple[float, float]:
    ring = list(shape.minimum_rotated_rectangle.exterior.coords)
    return math.dist(ring[0], ring[1]), math.dist(ring[1], ring[2])


def pair(codes: Sequence[Code], shapes: Sequence[Polygon]) -> dict[int, int]:
    """Código → dibujo, uno a uno, primero los más cercanos."""
    options = sorted(
        (gap, shapes[j].centroid.distance(c.at), i, j)
        for i, c in enumerate(codes)
        for j in range(len(shapes))
        if (gap := shapes[j].distance(c.at)) <= REACH_MM
    )
    out: dict[int, int] = {}
    used: set[int] = set()
    for _, _, i, j in options:
        if i not in out and j not in used:
            out[i] = j
            used.add(j)
    return out
