"""Plano verdadero de cada muestra: lo que el lector tendría que encontrar.

Todo en milímetros reales, X hacia la derecha e Y hacia ABAJO (como plan-core, D31). Son planos
inventados, NO planos de clientes: sirven para probar la lógica, no para afirmar precisión (D32).
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field
from typing import Any, Literal

Pt = tuple[float, float]
Box = tuple[float, float, float, float]

OpeningType = Literal["door", "window", "pass"]
Leaf = Literal["single", "double", "swing", "none"]
WindowStyle = Literal["block3", "block4", "in_wall"]
ShownAs = Literal["inside", "leader", "tag", "none"]


@dataclass(frozen=True)
class Wall:
    """Muro por su eje. `a` y `b` son los encuentros de ejes, no las esquinas."""

    id: str
    a: Pt
    b: Pt
    thickness: float

    @property
    def length(self) -> float:
        return math.dist(self.a, self.b)

    @property
    def u(self) -> Pt:
        return (self.b[0] - self.a[0]) / self.length, (self.b[1] - self.a[1]) / self.length

    @property
    def n(self) -> Pt:
        """Normal "izquierda" de plan-core: (-uy, ux)."""
        return -self.u[1], self.u[0]

    def at(self, along: float, across: float = 0.0) -> Pt:
        (ux, uy), (nx, ny) = self.u, self.n
        return self.a[0] + ux * along + nx * across, self.a[1] + uy * along + ny * across


@dataclass(frozen=True)
class Opening:
    """Vano. `offset` va desde `a` del muro hasta el primer borde; `start` y `end` son los dos
    bordes sobre el eje, en coordenadas del plano."""

    id: str
    wall: str
    type: OpeningType
    offset: float
    width: float
    start: Pt
    end: Pt
    leaf: Leaf = "none"
    # Igual que plan-core: `left` abre hacia +n del muro y `right` hacia -n.
    swing: Literal["left", "right"] = "left"
    hinge: Literal["start", "end"] = "start"
    window: WindowStyle = "block3"


@dataclass(frozen=True)
class Equipment:
    """Equipo. `x`, `y` es el centro; `width` va en x y `depth` en y antes de girar; el giro es
    horario visto desde arriba. `front` del equipo sin girar mira hacia +y (abajo)."""

    id: str
    name: str  # nombre para una persona
    symbol: str  # dibujo que se usa (symbols.py)
    x: float
    y: float
    width: float
    depth: float
    rotation: float = 0.0
    block: str = ""  # nombre del bloque en el DXF; "" si son líneas sueltas
    label: str = ""  # texto escrito en el plano
    shown_as: ShownAs = "none"
    tag: str = ""  # número o código, si se identifica por la nómina

    @property
    def pdf_clue(self) -> str:
        """Lo que se lee en el PDF para saber qué es. "" si solo lo dice el nombre del bloque."""
        return self.tag if self.shown_as == "tag" else self.label

    def corners(self) -> list[Pt]:
        t = math.radians(self.rotation)
        c, s = math.cos(t), math.sin(t)
        out: list[Pt] = []
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            x, y = sx * self.width / 2, sy * self.depth / 2
            out.append((self.x + x * c - y * s, self.y + x * s + y * c))
        return out


@dataclass(frozen=True)
class Room:
    name: str
    x: float
    y: float


@dataclass(frozen=True)
class Column:
    id: str
    x: float
    y: float
    width: float
    depth: float


@dataclass(frozen=True)
class Dimension:
    """Cota escrita. `a` y `b` son los puntos medidos. `measured` es la distancia dibujada y `mm`
    lo que dice el texto: solo difieren si alguien escribió el número a mano (`ok` es False)."""

    text: str
    mm: float
    measured: float
    a: Pt
    b: Pt
    ok: bool = True


@dataclass(frozen=True)
class Decoy:
    """Algo que se parece a un muro o a un equipo y no lo es."""

    what: str
    box: Box


@dataclass
class Truth:
    walls: list[Wall] = field(default_factory=list)
    openings: list[Opening] = field(default_factory=list)
    equipment: list[Equipment] = field(default_factory=list)
    columns: list[Column] = field(default_factory=list)
    rooms: list[Room] = field(default_factory=list)
    dimensions: list[Dimension] = field(default_factory=list)
    decoys: list[Decoy] = field(default_factory=list)

    def wall(self, wall_id: str) -> Wall:
        return next(w for w in self.walls if w.id == wall_id)

    def add_wall(self, wall_id: str, a: Pt, b: Pt, thickness: float) -> Wall:
        wall = Wall(wall_id, a, b, thickness)
        self.walls.append(wall)
        return wall

    def add_opening(
        self,
        wall_id: str,
        kind: OpeningType,
        offset: float,
        width: float,
        leaf: Leaf = "none",
        swing: Literal["left", "right"] = "left",
        hinge: Literal["start", "end"] = "start",
        window: WindowStyle = "block3",
    ) -> Opening:
        wall = self.wall(wall_id)
        prefix = {"door": "D", "window": "V", "pass": "P"}[kind]
        opening = Opening(
            id=f"{prefix}{sum(o.type == kind for o in self.openings) + 1}",
            wall=wall_id,
            type=kind,
            offset=offset,
            width=width,
            start=wall.at(offset),
            end=wall.at(offset + width),
            leaf=leaf,
            swing=swing,
            hinge=hinge,
            window=window,
        )
        self.openings.append(opening)
        return opening

    def box(self) -> Box:
        """Caja de las caras exteriores de los muros."""
        xs: list[float] = []
        ys: list[float] = []
        for w in self.walls:
            for x, y in (w.a, w.b):
                xs += [x - w.thickness / 2, x + w.thickness / 2]
                ys += [y - w.thickness / 2, y + w.thickness / 2]
        return min(xs), min(ys), max(xs), max(ys)

    def to_json(self) -> dict[str, Any]:
        data = asdict(self)
        for item, e in zip(data["equipment"], self.equipment, strict=True):
            item["pdf_clue"] = e.pdf_clue
        return data


@dataclass(frozen=True)
class Placement:
    """Dónde quedó el plano dentro del archivo: unidades del archivo = origen + mm / mm_per_unit.

    En el PDF, puntos de la página tal como se ve (con /Rotate aplicado), desde arriba a la
    izquierda y con Y hacia abajo. En el DXF, unidades de dibujo; ahí Y va hacia ARRIBA y
    `y_up` es True: y = oy - mm / mm_per_unit."""

    mm_per_unit: float
    ox: float
    oy: float
    y_up: bool = False

    def apply(self, p: Pt) -> Pt:
        k = 1 / self.mm_per_unit
        return self.ox + p[0] * k, self.oy + (-p[1] if self.y_up else p[1]) * k

    def invert(self, p: Pt) -> Pt:
        y = (p[1] - self.oy) * self.mm_per_unit
        return (p[0] - self.ox) * self.mm_per_unit, -y if self.y_up else y
