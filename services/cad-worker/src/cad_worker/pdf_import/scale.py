"""Escala de un PDF: deducida de cotas (texto numérico junto a una línea de cota) o calibrada con
dos puntos y una distancia real. Las coordenadas están en puntos PDF (1 pt = 1/72 in)."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from statistics import median

PT_TO_PAPER_MM = 25.4 / 72.0  # 1 pt sobre papel
# Escalas de dibujo aceptadas en una calibración: de un detalle ampliado 10:1 a un plano de
# emplazamiento 1:20 000. Fuera de eso hay un error al marcar los puntos o la distancia.
MIN_MM_PER_PT = PT_TO_PAPER_MM / 10
MAX_MM_PER_PT = PT_TO_PAPER_MM * 20_000
STANDARD_DENOMINATORS = (20, 25, 50, 75, 100, 125, 200)
MIN_DIM_MM = 50.0
MAX_DIM_MM = 50_000.0
MIN_LINE_PT = 20.0
INLIER_TOL = 0.02  # 2 % alrededor de la mediana
MIN_INLIERS = 3
MIN_INLIER_SHARE = 0.6

_THOUSANDS = re.compile(r"^(\d{1,3}(?:\.\d{3})+)$")
_UNIT = re.compile(r"^(\d+(?:[.,]\d+)?)\s*(mm|cm|m)$", re.IGNORECASE)
_PLAIN = re.compile(r"^(\d+(?:[.,]\d+)?)$")


def parse_dimension_mm(text: str) -> float | None:
    """Valor de una cota en mm, o None si el texto no es una cota.

    Con unidad explícita (`mm`, `cm`, `m`) se usa esa. Sin unidad: `1.250` (miles con punto) son
    mm; `1250` son mm; `1,25` o `1.25` (decimales) son metros. Es un criterio heurístico: los
    casos ambiguos se cuentan en el informe."""
    t = text.strip()
    m = _UNIT.match(t)
    if m:
        value = float(m.group(1).replace(",", "."))
        factor = {"mm": 1.0, "cm": 10.0, "m": 1000.0}[m.group(2).lower()]
        mm = value * factor
    elif _THOUSANDS.match(t):
        mm = float(t.replace(".", ""))
    elif _PLAIN.match(t):
        raw = t.replace(",", ".")
        mm = float(raw) * (1000.0 if "." in raw else 1.0)
    else:
        return None
    return mm if MIN_DIM_MM <= mm <= MAX_DIM_MM else None


@dataclass(frozen=True)
class DimensionText:
    text: str
    cx: float
    cy: float
    size: float
    dir: tuple[float, float]
    mm: float


@dataclass(frozen=True)
class Line:
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def length(self) -> float:
        return math.hypot(self.x1 - self.x0, self.y1 - self.y0)

    @property
    def mid(self) -> tuple[float, float]:
        return ((self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2)


@dataclass(frozen=True)
class ScaleResult:
    mm_per_pt: float
    method: str  # "dimensions" | "calibration"
    samples: int = 0
    inliers: int = 0
    spread: float = 0.0

    @property
    def scale_denominator(self) -> float:
        """N de la escala 1:N con la que se imprimió el plano."""
        return self.mm_per_pt / PT_TO_PAPER_MM

    @property
    def is_standard(self) -> bool:
        return any(abs(self.scale_denominator / n - 1) <= 0.03 for n in STANDARD_DENOMINATORS)


@dataclass(frozen=True)
class Calibration:
    p1: tuple[float, float]
    p2: tuple[float, float]
    distance_mm: float

    def __post_init__(self) -> None:
        if not all(math.isfinite(v) for v in (*self.p1, *self.p2, self.distance_mm)):
            raise ValueError("la calibración necesita valores finitos")
        if self.distance_mm <= 0:
            raise ValueError("distance_mm debe ser mayor que cero")
        if math.dist(self.p1, self.p2) <= 0:
            raise ValueError("los dos puntos de calibración son el mismo punto")
        mm_per_pt = self.distance_mm / math.dist(self.p1, self.p2)
        if not (math.isfinite(mm_per_pt) and MIN_MM_PER_PT <= mm_per_pt <= MAX_MM_PER_PT):
            raise ValueError(
                f"escala de calibración fuera de rango: {mm_per_pt:.6g} mm/pt "
                "(se acepta de 10:1 a 1:20 000)"
            )

    def to_scale(self) -> ScaleResult:
        return ScaleResult(
            mm_per_pt=self.distance_mm / math.dist(self.p1, self.p2), method="calibration"
        )


def _is_parallel(line: Line, direction: tuple[float, float]) -> bool:
    dx, dy = line.x1 - line.x0, line.y1 - line.y0
    ln = math.hypot(dx, dy)
    dlen = math.hypot(*direction)
    if ln == 0 or dlen == 0:
        return False
    cos = abs(dx * direction[0] + dy * direction[1]) / (ln * dlen)
    return cos >= math.cos(math.radians(3.0))


def _distance_to_mid(px: float, py: float, line: Line) -> float:
    mx, my = line.mid
    return math.hypot(px - mx, py - my)


def deduce_scale(dims: list[DimensionText], lines: list[Line]) -> ScaleResult | None:
    """Escala por consenso: cada cota con su línea de cota paralela más cercana da una razón
    mm/pt. Se aceptan razones dentro de ±2 % de la mediana si hay al menos 3 y son el 60 %."""
    ratios: list[float] = []
    for d in dims:
        search = max(4 * d.size, 12.0)
        best: Line | None = None
        best_dist = search
        for line in lines:
            if line.length < MIN_LINE_PT or not _is_parallel(line, d.dir):
                continue
            dist = _distance_to_mid(d.cx, d.cy, line)
            if dist <= best_dist:
                best, best_dist = line, dist
        if best is not None:
            ratios.append(d.mm / best.length)
    if len(ratios) < MIN_INLIERS:
        return None
    m = median(ratios)
    inliers = [r for r in ratios if abs(r / m - 1) <= INLIER_TOL]
    if len(inliers) < MIN_INLIERS or len(inliers) / len(ratios) < MIN_INLIER_SHARE:
        return None
    mm_per_pt = median(inliers)
    spread = (max(inliers) - min(inliers)) / mm_per_pt
    return ScaleResult(
        mm_per_pt=mm_per_pt,
        method="dimensions",
        samples=len(ratios),
        inliers=len(inliers),
        spread=spread,
    )
