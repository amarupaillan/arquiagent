"""El dibujo tal como viene en el archivo, igual para todos los formatos.

Unidades del archivo (puntos en una hoja, unidades de dibujo en un DXF o DWG), con Y hacia ABAJO y
origen arriba a la izquierda (D31). El resto no sabe de qué archivo salió."""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

Point = tuple[float, float]
Box = tuple[float, float, float, float]


class Refused(ValueError):
    """Por qué no se puede leer, escrito para la persona. Cualquier otro error es nuestro."""


@dataclass(frozen=True, slots=True)
class Line:
    a: Point
    b: Point
    layer: str = ""
    block: int = -1  # índice en `Drawing.blocks`; -1: dibujado suelto
    dashed: bool = False

    @property
    def length(self) -> float:
        return math.dist(self.a, self.b)


@dataclass(frozen=True, slots=True)
class Arc:
    """Arco abierto. `start` y `end` son sus puntas; `mid`, un punto del medio. `opened`: si es el
    giro de una puerta y se ve la hoja dibujada, en qué punta está ("start" o "end")."""

    center: Point
    radius: float
    start: Point
    mid: Point
    end: Point
    layer: str = ""
    block: int = -1
    opened: str = ""

    @property
    def sweep_deg(self) -> float:
        half = math.dist(self.start, self.mid) / (2 * self.radius)
        return math.degrees(4 * math.asin(min(1.0, half)))


@dataclass(frozen=True, slots=True)
class Circle:
    center: Point
    radius: float
    layer: str = ""
    block: int = -1


@dataclass(frozen=True, slots=True)
class Shape:
    """Contorno cerrado. `filled`: relleno sólido."""

    points: tuple[Point, ...]
    layer: str = ""
    block: int = -1
    filled: bool = False


@dataclass(frozen=True, slots=True)
class Label:
    text: str
    at: Point  # centro
    size: float  # alto de la mayúscula
    angle: float = 0.0  # grados, positivo en sentido horario en la pantalla
    width: float = 0.0
    layer: str = ""
    block: int = -1


@dataclass(frozen=True, slots=True)
class Block:
    """Una pieza insertada como bloque. `corners` es su caja en sus propios ejes."""

    name: str
    corners: tuple[Point, Point, Point, Point]
    angle: float
    layer: str = ""
    texts: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class DimEntity:
    """Cota que el CAD guardó como cota: puntos medidos y texto que muestra."""

    text: str
    a: Point
    b: Point


@dataclass
class Drawing:
    width: float
    height: float
    lines: list[Line] = field(default_factory=list)
    arcs: list[Arc] = field(default_factory=list)
    circles: list[Circle] = field(default_factory=list)
    shapes: list[Shape] = field(default_factory=list)
    labels: list[Label] = field(default_factory=list)
    blocks: list[Block] = field(default_factory=list)
    dims: list[DimEntity] = field(default_factory=list)
    trace: list[tuple[Point, ...]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    images: int = 0
    unit_mm: float | None = None  # lo que declara un DXF ($INSUNITS)
    true_size: bool = True  # una hoja del tamaño real del papel: "1:50" dice la verdad

    def within(self, box: Box) -> Drawing:
        """Solo lo que cae en una zona. Un bloque entra entero o no entra."""
        x0, x1 = sorted((box[0], box[2]))
        y0, y1 = sorted((box[1], box[3]))

        def has(*points: Point) -> bool:
            n = len(points)
            x, y = sum(p[0] for p in points) / n, sum(p[1] for p in points) / n
            return x0 <= x <= x1 and y0 <= y <= y1

        keep = [i for i, b in enumerate(self.blocks) if has(*b.corners)]
        index = {old: new for new, old in enumerate(keep)}

        def ours(block: int, *points: Point) -> bool:
            return block in index if block >= 0 else has(*points)

        def clip(line: Line) -> Line | None:
            if line.block >= 0:
                return line if line.block in index else None
            cut = clip_segment(line.a, line.b, (x0, y0, x1, y1))
            return replace(line, a=cut[0], b=cut[1]) if cut else None

        return replace(
            self,
            lines=[
                replace(cut, block=index.get(cut.block, -1))
                for line in self.lines
                if (cut := clip(line)) is not None
            ],
            arcs=[
                replace(a, block=index.get(a.block, -1))
                for a in self.arcs
                if ours(a.block, a.start, a.end)
            ],
            circles=[
                replace(c, block=index.get(c.block, -1))
                for c in self.circles
                if ours(c.block, c.center)
            ],
            shapes=[
                replace(s, block=index.get(s.block, -1))
                for s in self.shapes
                if ours(s.block, *s.points)
            ],
            labels=[
                replace(t, block=index.get(t.block, -1)) for t in self.labels if ours(t.block, t.at)
            ],
            blocks=[self.blocks[i] for i in keep],
            dims=[d for d in self.dims if has(d.a, d.b)],
        )


def clip_segment(a: Point, b: Point, box: Box) -> tuple[Point, Point] | None:
    """Parte de un segmento que cae en la caja (Liang-Barsky)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    t0, t1 = 0.0, 1.0
    for p, q in (
        (-dx, a[0] - box[0]),
        (dx, box[2] - a[0]),
        (-dy, a[1] - box[1]),
        (dy, box[3] - a[1]),
    ):
        if p == 0:
            if q < 0:
                return None
            continue
        t = q / p
        if p < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 >= t1:
            return None
    return (a[0] + t0 * dx, a[1] + t0 * dy), (a[0] + t1 * dx, a[1] + t1 * dy)


def bounds(points: list[Point]) -> Box:
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return min(xs), min(ys), max(xs), max(ys)
