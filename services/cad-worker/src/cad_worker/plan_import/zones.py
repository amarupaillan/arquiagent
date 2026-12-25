"""Zonas para leer un plano por partes (`docs/coordinacion/contratos/lectura-por-capas.md`).

Cada zona tiene un rectángulo propio (`core`) y ese mismo con un borde (`reach`). Los `core` cubren
la planta sin pisarse: una pieza es de la zona cuyo `core` tiene su centro, y con un borde del lado
máximo de una pieza, ahí cabe entera. Todo en mm."""

from __future__ import annotations

import math
from dataclasses import dataclass

from cad_worker.plan_import.model import Box, Point

CORE_MM = 10_000.0
BORDER_MM = 5_000.0  # el lado máximo de una pieza
MAX_ZONES = 16


@dataclass(frozen=True, slots=True)
class Zone:
    core: Box
    reach: Box
    last_column: bool = False
    last_row: bool = False

    def owns(self, point: Point) -> bool:
        """El borde compartido es de la zona de la derecha o de abajo."""
        (x0, y0, x1, y1), (x, y) = self.core, point
        return (
            x0 <= x
            and (x < x1 or (self.last_column and x == x1))
            and y0 <= y
            and (y < y1 or (self.last_row and y == y1))
        )


def zones(extent: Box) -> list[Zone]:
    """Reparte `extent` en núcleos iguales de a lo más `CORE_MM` por lado, en orden de lectura. Si
    salen más de `MAX_ZONES`, los núcleos crecen."""
    x0, y0, x1, y1 = extent
    core = CORE_MM
    while True:
        columns = max(1, math.ceil((x1 - x0) / core - 1e-9))
        rows = max(1, math.ceil((y1 - y0) / core - 1e-9))
        if columns * rows <= MAX_ZONES:
            break
        core *= 1.1
    # Los bordes se calculan una vez: así dos vecinas comparten exactamente el mismo número.
    xs = [x0 + (x1 - x0) * i / columns for i in range(columns)] + [x1]
    ys = [y0 + (y1 - y0) * i / rows for i in range(rows)] + [y1]
    return [
        Zone(
            core=(xs[c], ys[r], xs[c + 1], ys[r + 1]),
            reach=(
                xs[c] - BORDER_MM,
                ys[r] - BORDER_MM,
                xs[c + 1] + BORDER_MM,
                ys[r + 1] + BORDER_MM,
            ),
            last_column=c == columns - 1,
            last_row=r == rows - 1,
        )
        for r in range(rows)
        for c in range(columns)
    ]
