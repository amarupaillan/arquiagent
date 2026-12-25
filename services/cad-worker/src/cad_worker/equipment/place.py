"""Mover, girar y escalar: lo que un bloque o un sólido le hace a sus puntos."""

from __future__ import annotations

import math
from dataclasses import dataclass

from cad_worker.equipment.sab import Vec


def dot(a: Vec, b: Vec) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def cross(a: Vec, b: Vec) -> Vec:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def length(a: Vec) -> float:
    return math.sqrt(dot(a, a))


def unit(a: Vec) -> Vec:
    size = length(a) or 1.0
    return (a[0] / size, a[1] / size, a[2] / size)


def times(a: Vec, by: float) -> Vec:
    return (a[0] * by, a[1] * by, a[2] * by)


@dataclass(frozen=True)
class Place:
    """Dónde quedan los tres ejes y el origen."""

    x: Vec = (1.0, 0.0, 0.0)
    y: Vec = (0.0, 1.0, 0.0)
    z: Vec = (0.0, 0.0, 1.0)
    at: Vec = (0.0, 0.0, 0.0)

    def turn(self, v: Vec) -> Vec:
        """Una dirección o un largo: no se corre."""
        x, y, z = self.x, self.y, self.z
        return (
            x[0] * v[0] + y[0] * v[1] + z[0] * v[2],
            x[1] * v[0] + y[1] * v[1] + z[1] * v[2],
            x[2] * v[0] + y[2] * v[1] + z[2] * v[2],
        )

    def point(self, v: Vec) -> Vec:
        moved = self.turn(v)
        return (moved[0] + self.at[0], moved[1] + self.at[1], moved[2] + self.at[2])

    def after(self, inner: Place) -> Place:
        """Primero `inner`, después este."""
        return Place(
            self.turn(inner.x), self.turn(inner.y), self.turn(inner.z), self.point(inner.at)
        )

    @property
    def mirrored(self) -> bool:
        return dot(cross(self.x, self.y), self.z) < 0

    @property
    def scale(self) -> float | None:
        """Cuánto agranda. None: deforma, y un círculo dejaría de serlo."""
        sizes = [length(axis) for axis in (self.x, self.y, self.z)]
        big = max(sizes)
        if big <= 0 or big - min(sizes) > big * 1e-4:
            return None
        axes = [unit(axis) for axis in (self.x, self.y, self.z)]
        skew = max(abs(dot(axes[i], axes[j])) for i, j in ((0, 1), (0, 2), (1, 2)))
        return sum(sizes) / 3 if skew < 1e-4 else None


def facing(extrusion: Vec) -> Place:
    """El sistema propio de un objeto de AutoCAD, que solo dice hacia dónde mira."""
    z = unit(extrusion)
    near = abs(z[0]) < 1 / 64 and abs(z[1]) < 1 / 64
    x = unit(cross((0.0, 1.0, 0.0) if near else (0.0, 0.0, 1.0), z))
    return Place(x, unit(cross(z, x)), z)


def insertion(at: Vec, scale: Vec, angle: float, extrusion: Vec, base: Vec) -> Place:
    """Dónde queda lo de adentro de un bloque."""
    c, s = math.cos(angle), math.sin(angle)
    turned = Place(
        times((c, s, 0.0), scale[0]), times((-s, c, 0.0), scale[1]), (0, 0, scale[2]), at
    )
    return facing(extrusion).after(turned).after(Place(at=times(base, -1.0)))
