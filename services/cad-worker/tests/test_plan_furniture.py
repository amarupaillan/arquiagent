"""Mobiliario, plantas y ventanales: los fallos que Amaru vio en un plano real el 2026-12-24,
cada uno con un dibujo mínimo inventado."""

from __future__ import annotations

import itertools
import math
from collections import Counter
from collections.abc import Sequence
from typing import Any

import pytest
from cad_worker.plan_import.model import Arc, Drawing, Label, Line, Point, Shape
from cad_worker.plan_import.names import layer_kind
from cad_worker.plan_import.read import _Progress, _recognise
from cad_worker.plan_import.scale import Scale

EQ = "A-EQUIPOS"  # las oficinas dibujan las sillas en la capa de los equipos


def ring(points: Sequence[Point], layer: str = EQ) -> list[Line]:
    return [Line(a, b, layer) for a, b in itertools.pairwise([*points, points[0]])]


def rect(x: float, y: float, w: float, d: float) -> list[Point]:
    return [(x, y), (x + w, y), (x + w, y + d), (x, y + d)]


def room(w: float = 9000, d: float = 7000) -> list[Line]:
    return [*ring(rect(0, 0, w, d), "A-MUROS"), *ring(rect(100, 100, w - 200, d - 200), "A-MUROS")]


def turned(points: Sequence[Point], center: Point, degrees: float) -> list[Point]:
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    return [(center[0] + x * c - y * s, center[1] + x * s + y * c) for x, y in points]


def chair(center: Point, degrees: float = 0.0, layer: str = EQ) -> tuple[list[Line], list[Shape]]:
    """Respaldo delgado y asiento abierto hacia el frente (abajo, con giro 0)."""
    back = turned(rect(-215, -30, 430, 60), center, degrees)
    a, b, c, d = turned([(-215, 40), (-215, 290), (215, 40), (215, 290)], center, degrees)
    return [*ring(back, layer), Line(a, b, layer), Line(c, d, layer)], [Shape(tuple(back), layer)]


def read(
    lines: list[Line],
    shapes: Sequence[Shape] = (),
    arcs: Sequence[Arc] = (),
    labels: Sequence[Label] = (),
) -> dict[str, Any]:
    out: dict[str, Any] = {"kind": "dxf", "notes": [], "ops": [], "pieces": []}
    drawing = Drawing(
        width=40_000.0,
        height=40_000.0,
        lines=lines,
        shapes=list(shapes),
        arcs=list(arcs),
        labels=list(labels),
        unit_mm=1.0,
    )
    _recognise(drawing, Scale(1.0, "units", "mm"), out, _Progress(None))
    return out


def names(out: dict[str, Any], kind: str) -> Counter[str]:
    return Counter(p["name"] for p in out["pieces"] if p["kind"] == kind)


def placed(out: dict[str, Any], group: str) -> list[dict[str, Any]]:
    return [op for op in out["ops"] if op.get("group") == group]


def dining(table_w: float = 1200) -> tuple[list[Line], list[Shape]]:
    lines, shapes = [*room(), *ring(rect(3000, 3000, table_w, 800))], []
    for x in (3300, 3900):
        for y, way in ((2700, 0.0), (4100, 180.0)):
            more, back = chair((x, y), way)
            lines += more
            shapes += back
    return lines, shapes


def test_chairs_and_their_table_are_furniture_and_not_equipment() -> None:
    out = read(*dining())
    assert names(out, "furniture") == {"Silla": 4, "Mesa": 1}
    assert names(out, "equipment") == {}
    chairs = [op for op in placed(out, "furniture") if op["label"] == "Silla"]
    # El frente de cada silla mira a la mesa.
    assert sorted(op["rotation"] for op in chairs) == [0, 0, 180, 180]
    assert all(p["sure"] == "read" for p in out["pieces"] if p["kind"] == "furniture")


def test_a_table_longer_than_a_piece_goes_in_parts() -> None:
    lines, shapes = dining(100)
    lines = [ln for ln in lines if ln.layer != EQ or ln.length != 800]
    table = Shape(tuple(rect(2000, 3000, 6000, 800)), EQ)
    out = read(lines, [*shapes, table])
    tables = [op for op in placed(out, "furniture") if op["label"] == "Mesa"]
    assert [op["footprint"]["w"] for op in tables] == [3000, 3000]


def test_a_rectangle_without_chairs_is_not_a_table() -> None:
    out = read([*room(), *ring(rect(3000, 3000, 1200, 800))])
    assert names(out, "furniture") == {}
    assert names(out, "equipment") == {"Equipo": 1}


def test_what_has_a_code_is_equipment_even_if_it_looks_like_a_chair() -> None:
    lines, shapes = chair((3300, 2700))
    body = ring(rect(3000, 2600, 600, 500))
    code = Label("A8", (3300, 2850), 98.0, width=120.0)
    title = Label("A.- AUTOSERVICIO", (4500, 5000), 98.0, width=900.0)
    out = read([*room(), *body, *lines], shapes, labels=[code, title])
    assert names(out, "furniture") == {}
    assert names(out, "equipment") == {"Equipo A8": 1}


@pytest.mark.parametrize("layer", ["A-PUERTAS", "A-MUROS"])
def test_a_door_leaf_is_not_a_chair(layer: str) -> None:
    lines, shapes = chair((3300, 2700), layer=layer)
    assert names(read([*room(), *lines], shapes), "furniture") == {}


def test_a_chair_with_a_round_back() -> None:
    def back(radius: float) -> Arc:
        half = math.radians(32)
        dx, dy = radius * math.sin(half), radius * math.cos(half)
        return Arc(
            (3000, 3000),
            radius,
            (3000 - dx, 3000 - dy),
            (3000, 3000 - radius),
            (3000 + dx, 3000 - dy),
            EQ,
        )

    sides = [Line((3000 + s * 215, 2750), (3000 + s * 215, 3000), EQ) for s in (-1, 1)]
    out = read([*room(), *sides], arcs=[back(400), back(350)])
    assert names(out, "furniture") == {"Silla": 1}


def star(center: Point, hub: float, legs: int) -> tuple[list[Line], list[Shape]]:
    def at(degrees: float, radius: float) -> Point:
        t = math.radians(degrees)
        return center[0] + radius * math.cos(t), center[1] + radius * math.sin(t)

    lines = [
        Line(at(360 / legs * i, 50), at(360 / legs * i, 330), "A-MUEBLES") for i in range(legs)
    ]
    circle = tuple(at(30 * i, hub / 2) for i in range(12))
    return lines, [Shape(circle, "A-MUEBLES")]


def test_an_office_chair_is_its_star_of_legs() -> None:
    lines, shapes = star((3000, 3000), 75, 5)
    assert names(read([*room(), *lines], shapes), "furniture") == {"Silla de escritorio": 1}


def test_a_glass_or_two_lines_are_not_an_office_chair() -> None:
    glass, circle = star((3000, 3000), 125, 5)
    cross, hub = star((5000, 3000), 75, 2)
    assert names(read([*room(), *glass, *cross], [*circle, *hub]), "furniture") == {}


def leaves(center: Point, size: float) -> list[Line]:
    turns = [math.tau * i / 12 for i in range(12)]
    r = size / 2
    points = [(center[0] + r * math.cos(t), center[1] + r * math.sin(t)) for t in turns]
    return ring(points, "PAISAJISMO-VEG")


def test_plants_come_from_their_layer_and_are_not_equipment() -> None:
    out = read([*room(), *leaves((2000, 2000), 900), *leaves((5000, 3000), 2000)])
    assert names(out, "plant") == {"Planta": 2}
    assert names(out, "equipment") == {}
    sizes = sorted(op["footprint"]["w"] for op in placed(out, "plant"))
    assert sizes == pytest.approx([900, 2000], abs=5)


def test_a_floor_plan_layer_is_not_vegetation() -> None:
    assert layer_kind("PAISAJISMO") == layer_kind("XREF|A-VEGETACION") == "plant"
    assert "plant" not in (layer_kind("PLANTA PISO 1"), layer_kind("A-EQUIPOS VEGETALES"))


def test_a_long_glass_front_is_window_and_the_open_part_is_not_wall() -> None:
    """Un ventanal de 11 m salía como muro macizo, también en el tramo sin nada dibujado."""
    sides = [
        *ring(rect(0, 0, 20_000, 120), "A-MUROS"),
        *ring(rect(0, 0, 120, 6000), "A-MUROS"),
        *ring(rect(19_880, 0, 120, 6000), "A-MUROS"),
        *ring(rect(0, 5880, 3000, 120), "A-MUROS"),
        *ring(rect(17_000, 5880, 3000, 120), "A-MUROS"),
    ]
    glass = [Line((5000, y), (16_000, y), "A-VENTANAS") for y in (5925.0, 5940.0, 5955.0)]
    out = read([*sides, *glass])
    front = next(
        op["id"]
        for op in out["ops"]
        if op["op"] == "wall.add" and op["a"]["y"] > 5000 and op["b"]["y"] > 5000
    )
    cuts = sorted(
        (op["offset"], op["type"], op["width"])
        for op in out["ops"]
        if op["op"] == "opening.add" and op["wall_id"] == front
    )
    assert [kind for _, kind, _ in cuts] == ["pass", "window", "window", "pass"]
    assert sum(width for _, kind, width in cuts if kind == "window") == pytest.approx(11_000, abs=5)


def test_the_tray_rail_of_a_serving_island_is_not_a_wall() -> None:
    """Cuatro tubos paralelos cada 90 mm, en la capa donde esa oficina dibuja los muros nuevos."""
    works = "CONSTRUCCION-SE CONSTRUYE"
    island = ring(rect(3000, 3000, 2830, 80), "A-MUEBLES")
    edges = [y + t for y in (3170, 3260, 3350, 3440) for t in (0, 10)]
    tubes = [Line((3000, y), (5830, y), works) for y in edges]
    out = read([*room(), *island, *tubes])
    assert sum(op["op"] == "wall.add" for op in out["ops"]) == 4


def said(out: dict[str, Any]) -> list[tuple[str, str]]:
    return [(p["name"], p["sure"]) for p in out["pieces"] if p["kind"] == "furniture"]


@pytest.mark.parametrize(("w", "d"), [(450, 350), (500, 450), (400, 350), (600, 550)])
def test_a_basin_with_its_splashback_is_at_most_a_doubtful_chair(w: float, d: float) -> None:
    back = rect(3000, 100, w, 50)
    lines = [*room(), *ring(back), *ring(rect(3080, 220, w - 160, d - 140))]
    lines += [Line((x, 150), (x, 150 + d), EQ) for x in (3000, 3000 + w)]
    lines.append(Line((3000, 150 + d), (3000 + w, 150 + d), EQ))
    out = read(lines, [Shape(tuple(back), EQ)])
    assert out["ops"] and all(sure == "assumed" for _, sure in said(out))


def test_a_chair_alone_is_doubtful() -> None:
    lines, shapes = chair((4000, 3000))
    assert said(read([*room(), *lines], shapes)) == [("Silla", "assumed")]


@pytest.mark.parametrize(("y", "chairs"), [(100, 1), (100, 2), (3000, 1)])
def test_a_worktop_with_a_chair_is_a_doubtful_table(y: float, chairs: int) -> None:
    lines, shapes = [*room(), *ring(rect(3000, y, 1500, 600))], []
    for n in range(chairs):
        more, back = chair((3400 + 700 * n, y + 900), 180.0)
        lines += more
        shapes += back
    out = said(read(lines, shapes))
    assert ("Mesa", "assumed") in out
    assert ("Mesa", "read") not in out


@pytest.mark.parametrize(
    ("layer", "kind"),
    [
        ("A-MUROS JARDIN INFANTIL", "wall"),
        ("Muro jardinera", "wall"),
        ("A-PUERTAS JARDIN", "door"),
        ("A-EQUIPOS JARDIN INFANTIL", ""),
        ("Jardines", "plant"),
    ],
)
def test_a_garden_word_does_not_take_the_layer_of_something_else(layer: str, kind: str) -> None:
    assert layer_kind(layer) == kind
