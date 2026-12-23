"""Símbolos en planta de los equipos, centrados en 0,0, con la espalda hacia -y y el frente a +y."""

from __future__ import annotations

import math
from collections.abc import Callable

from tests.cad_samples.draw import Arc, Circle, Entity, Insert, Line, Poly, rect

BODY = "equipment"
DETAIL = "equipment_detail"


def _knobs(w: float, d: float, count: int) -> list[Entity]:
    y = d / 2 - 45
    step = w / (count + 1)
    knobs: list[Entity] = [Circle((-w / 2 + step * (i + 1), y), 20, DETAIL) for i in range(count)]
    return [Line((-w / 2, d / 2 - 90), (w / 2, d / 2 - 90), DETAIL), *knobs]


def _range(columns: int) -> Callable[[float, float], list[Entity]]:
    def draw(w: float, d: float) -> list[Entity]:
        out: list[Entity] = [rect(-w / 2, -d / 2, w / 2, d / 2, BODY)]
        top = d - 90 - 60
        for i in range(columns):
            for j in range(2):
                x = -w / 2 + w / columns * (i + 0.5)
                y = -d / 2 + 60 + top / 2 * (j + 0.5)
                out.append(Insert("QUEMADOR", (x, y), DETAIL))
        return [*out, *_knobs(w, d, columns * 2)]

    return draw


def _sink(bowls: int) -> Callable[[float, float], list[Entity]]:
    def draw(w: float, d: float) -> list[Entity]:
        out: list[Entity] = [
            rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
            Line((-w / 2, -d / 2 + 50), (w / 2, -d / 2 + 50), DETAIL),
        ]
        bowl = min(500.0, (w - 100) / bowls - 50)
        start = -w / 2 + 75
        for i in range(bowls):
            x0 = start + i * (bowl + 50)
            y0, y1 = -d / 2 + 130, d / 2 - 70
            r = 50.0
            x1 = x0 + bowl
            # Taza con esquinas redondeadas: cuatro líneas y cuatro arcos.
            out += [
                Line((x0 + r, y0), (x1 - r, y0), DETAIL),
                Line((x1, y0 + r), (x1, y1 - r), DETAIL),
                Line((x1 - r, y1), (x0 + r, y1), DETAIL),
                Line((x0, y1 - r), (x0, y0 + r), DETAIL),
                Arc((x0 + r, y0 + r), r, 180, 270, DETAIL),
                Arc((x1 - r, y0 + r), r, 270, 360, DETAIL),
                Arc((x1 - r, y1 - r), r, 0, 90, DETAIL),
                Arc((x0 + r, y1 - r), r, 90, 180, DETAIL),
                Circle(((x0 + x1) / 2, (y0 + y1) / 2), 35, DETAIL),
                Circle(((x0 + x1) / 2, -d / 2 + 85), 20, DETAIL),
                Line(((x0 + x1) / 2, -d / 2 + 85), ((x0 + x1) / 2, -d / 2 + 230), DETAIL),
            ]
        left = start + bowls * (bowl + 50)
        x = left + 60
        while x < w / 2 - 60:  # escurridor
            out.append(Line((x, -d / 2 + 130), (x, d / 2 - 70), DETAIL))
            x += 60
        return out

    return draw


def _fridge(w: float, d: float) -> list[Entity]:
    doors = 2 if w >= 1100 else 1
    out: list[Entity] = [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        Line((-w / 2, d / 2 - 60), (w / 2, d / 2 - 60), DETAIL),
        Line((-w / 2, -d / 2), (w / 2, d / 2 - 60), DETAIL),
        Line((w / 2, -d / 2), (-w / 2, d / 2 - 60), DETAIL),
    ]
    if doors == 2:
        out.append(Line((0, d / 2 - 60), (0, d / 2), DETAIL))
    return out


def _table(w: float, d: float) -> list[Entity]:
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        Line((-w / 2, -d / 2 + 30), (w / 2, -d / 2 + 30), DETAIL),
    ]


def _plain(w: float, d: float) -> list[Entity]:
    return [rect(-w / 2, -d / 2, w / 2, d / 2, BODY)]


def _oven(w: float, d: float) -> list[Entity]:
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        rect(-w / 2 + 60, -d / 2 + 60, w / 2 - 60, d / 2 - 120, DETAIL),
        Line((-w / 2 + 80, d / 2 + 40), (w / 2 - 80, d / 2 + 40), DETAIL),
        *_knobs(w, d, 3),
    ]


def _fryer(w: float, d: float) -> list[Entity]:
    out: list[Entity] = [rect(-w / 2, -d / 2, w / 2, d / 2, BODY)]
    for side in (-1, 1):
        x = side * w / 4
        out.append(rect(x - w * 0.19, -d / 2 + 100, x + w * 0.19, d / 2 - 180, DETAIL))
        out.append(Line((x, d / 2 - 180), (x, d / 2 - 60), DETAIL))
    return [*out, *_knobs(w, d, 2)]


def _griddle(w: float, d: float) -> list[Entity]:
    out: list[Entity] = [rect(-w / 2, -d / 2, w / 2, d / 2, BODY)]
    out.append(rect(-w / 2 + 40, -d / 2 + 40, w / 2 - 40, d / 2 - 130, DETAIL))
    return [*out, *_knobs(w, d, 3)]


def _hood(w: float, d: float) -> list[Entity]:
    """Campana: va sobre los equipos, por eso se dibuja segmentada."""
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, "hood", "hidden"),
        Line((-w / 2, -d / 2), (w / 2, d / 2), "hood", "hidden"),
        Line((w / 2, -d / 2), (-w / 2, d / 2), "hood", "hidden"),
    ]


def _shelf(w: float, d: float) -> list[Entity]:
    out: list[Entity] = [rect(-w / 2, -d / 2, w / 2, d / 2, BODY)]
    if w > 900:
        out.append(Line((0, -d / 2), (0, d / 2), DETAIL))
    out.append(Line((-w / 2, -d / 2), (w / 2, d / 2), DETAIL))
    return out


def _dishwasher(w: float, d: float) -> list[Entity]:
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        rect(-w / 2 + 50, -d / 2 + 50, w / 2 - 50, d / 2 - 50, DETAIL),
        Circle((0, 0), min(w, d) * 0.3, DETAIL),
        Line((-w / 2 + 50, 0), (w / 2 - 50, 0), DETAIL),
        Line((0, -d / 2 + 50), (0, d / 2 - 50), DETAIL),
    ]


def _kettle(w: float, d: float) -> list[Entity]:
    r = min(w, d) / 2 - 80
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        Circle((0, -20), r, DETAIL),
        Circle((0, -20), r - 30, DETAIL),
        *_knobs(w, d, 2),
    ]


def _toilet(w: float, d: float) -> list[Entity]:
    bowl = tuple(
        (
            w * 0.45 * math.cos(math.radians(a)),
            d * 0.14 + d * 0.36 * math.sin(math.radians(a)),
        )
        for a in range(0, 360, 15)
    )
    return [rect(-w / 2, -d / 2, w / 2, -d / 2 + 180, BODY), Poly(bowl, True, BODY)]


def _basin(w: float, d: float) -> list[Entity]:
    return [
        rect(-w / 2, -d / 2, w / 2, d / 2, BODY),
        Circle((0, 20), min(w, d) * 0.33, DETAIL),
        Circle((0, 20), 18, DETAIL),
    ]


def _round_table(w: float, _d: float) -> list[Entity]:
    """Mesa redonda con cuatro sillas; `w` incluye las sillas."""
    out: list[Entity] = [Circle((0, 0), w / 2 - 350, "furniture")]
    for turn in (45, 135, 225, 315):
        t = math.radians(turn)
        r = w / 2 - 225
        # El respaldo de la silla sin girar está en +y; girada, queda hacia afuera de la mesa.
        at = (r * math.cos(t), r * math.sin(t))
        out.append(Insert("SILLA", at, "furniture", turn - 90))
    return out


SYMBOLS: dict[str, Callable[[float, float], list[Entity]]] = {
    "range4": _range(2),
    "range6": _range(3),
    "sink1": _sink(1),
    "sink2": _sink(2),
    "sink3": _sink(3),
    "fridge": _fridge,
    "table": _table,
    "plain": _plain,
    "oven": _oven,
    "fryer": _fryer,
    "griddle": _griddle,
    "hood": _hood,
    "shelf": _shelf,
    "dishwasher": _dishwasher,
    "kettle": _kettle,
    "toilet": _toilet,
    "basin": _basin,
    "round_table": _round_table,
}

_BURNER: tuple[Entity, ...] = (
    Circle((0, 0), 130, DETAIL),
    Circle((0, 0), 60, DETAIL),
    Line((-150, 0), (150, 0), DETAIL),
    Line((0, -150), (0, 150), DETAIL),
)
_CHAIR: tuple[Entity, ...] = (
    rect(-200, -200, 200, 200, "furniture"),
    Line((-200, 160), (200, 160), "furniture"),
)


def draw_symbol(symbol: str, width: float, depth: float) -> list[Entity]:
    return SYMBOLS[symbol](width, depth)


def nested_blocks(symbol: str) -> dict[str, tuple[Entity, ...]]:
    """Bloques que el símbolo inserta adentro."""
    if symbol.startswith("range"):
        return {"QUEMADOR": _BURNER}
    return {"SILLA": _CHAIR} if symbol == "round_table" else {}
