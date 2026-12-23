"""Escala del dibujo: mandan las cotas escritas; si no alcanzan, la escala impresa o las unidades.

Cada cota da una razón entre lo que dice y lo que mide su línea. La escala es la razón en que más
cotas concuerdan. Un número sin unidad puede estar en metros, centímetros o milímetros: se prueban
las tres y gana la que calza con más cotas y da una escala de dibujo corriente."""

from __future__ import annotations

import math
import re
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from cad_worker.plan_import.model import Drawing, Label, Line, Point

PT_MM = 25.4 / 72.0  # 1 punto sobre el papel
RATIOS = (10, 20, 25, 30, 33.333333, 40, 50, 60, 75, 80, 100, 120, 125, 150, 200, 250, 500)
UNITS_MM = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4, "ft": 304.8}
TOL = 0.012  # cuánto puede apartarse una cota de la escala: el texto viene redondeado
ROUNDING_MM = 6.0  # "3,20" puede ser 3,195 a 3,205
MIN_AGREE = 3
SNAP = 0.008
DIM_MM = (40.0, 200_000.0)

_NUMBER = re.compile(
    r"^(?:[+±]|L\s*=\s*)?(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(mm|cm|mts?|m)?\.?$", re.I
)
_PRINTED = re.compile(r"(?<![\d.,/])1\s*[:/]\s*(\d{1,4})(?![\d/])")


def parse_dim(text: str) -> dict[str, float]:
    """Milímetros que puede significar un número, según la unidad en que esté escrito."""
    found = _NUMBER.match(text.strip())
    if not found:
        return {}
    raw, unit = found.group(1), (found.group(2) or "").lower()
    if unit:
        factor = 1.0 if unit == "mm" else 10.0 if unit == "cm" else 1000.0
        value = float(raw.replace(",", ".")) if raw.count(".") < 2 else float(raw.replace(".", ""))
        return _sane(dict.fromkeys(("m", "cm", "mm"), value * factor))
    if raw.count(".") > 1:
        value = float(raw.replace(".", ""))
        return _sane({"mm": value})
    value = float(raw.replace(",", "."))
    if "," in raw or "." in raw:
        # 3,20 son metros; 320,5 son centímetros. 1.250 da lo mismo en metros que en milímetros.
        out = {"m": value * 1000}
        out["cm"] = value * 10 if value >= 30 else value * 1000
        out["mm"] = value if value >= 300 else value * 1000
        return _sane(out)
    return _sane({"mm": value, "cm": value * 10, "m": value * 1000})


def _sane(values: dict[str, float]) -> dict[str, float]:
    return {unit: mm for unit, mm in values.items() if DIM_MM[0] <= mm <= DIM_MM[1]}


@dataclass(frozen=True, slots=True)
class Span:
    """Un tramo del dibujo que una cota podría estar midiendo."""

    a: Point
    b: Point

    @property
    def length(self) -> float:
        return math.dist(self.a, self.b)


@dataclass(frozen=True, slots=True)
class DimText:
    text: str
    mm: dict[str, float]
    spans: tuple[Span, ...]  # del más probable al menos
    at: Point = (0.0, 0.0)


@dataclass(frozen=True, slots=True)
class Scale:
    mm_per_unit: float
    source: str
    unit: str = "m"
    agree: int = 0
    total: int = 0
    sure: bool = True


def find_dims(drawing: Drawing) -> list[DimText]:
    out = [
        DimText(d.text, values, (Span(d.a, d.b),))
        for d in drawing.dims
        if (values := parse_dim(d.text)) and math.dist(d.a, d.b) > 0
    ]
    texts = [t for t in drawing.labels if t.block < 0 and parse_dim(t.text)]
    if not texts:
        return out
    index = _LineIndex([ln for ln in drawing.lines if ln.block < 0])
    for label in texts:
        spans = index.spans_for(label)
        if spans:
            out.append(DimText(label.text, parse_dim(label.text), tuple(spans), label.at))
    return out


class _LineIndex:
    def __init__(self, lines: Sequence[Line]) -> None:
        self.p = np.array([[*ln.a, *ln.b] for ln in lines], dtype=float).reshape(-1, 4)
        d = self.p[:, 2:] - self.p[:, :2]
        self.length = np.hypot(d[:, 0], d[:, 1])
        safe = np.where(self.length > 0, self.length, 1)
        self.u = d / safe[:, None]

    def spans_for(self, label: Label) -> list[Span]:
        """Tramos de la línea de cota que pasa bajo (o a través de) el texto."""
        t = math.radians(label.angle)
        ux, uy = math.cos(t), math.sin(t)
        px, py = label.at
        size = max(label.size, 1e-9)
        a_along = (self.p[:, 0] - px) * ux + (self.p[:, 1] - py) * uy
        b_along = (self.p[:, 2] - px) * ux + (self.p[:, 3] - py) * uy
        a_off = -(self.p[:, 0] - px) * uy + (self.p[:, 1] - py) * ux
        -(self.p[:, 2] - px) * uy + (self.p[:, 3] - py) * ux
        parallel = np.abs(self.u[:, 0] * ux + self.u[:, 1] * uy) > math.cos(math.radians(1.5))
        near = parallel & (np.abs(a_off) < 3.2 * size) & (self.length > 0.8 * size)
        lo, hi = np.minimum(a_along, b_along), np.maximum(a_along, b_along)
        half = max(label.width / 2, 0.4 * size)
        spans: list[tuple[float, float, float]] = []
        # El texto puede ir encima de la línea o debajo; las letras miden `size` de alto.
        for k in np.argsort(np.abs(a_off)):
            if not near[k]:
                continue
            off = float(a_off[k])
            row = near & (np.abs(a_off - off) < 0.12 * size)
            if lo[k] <= 0 <= hi[k]:
                spans.append((off, float(lo[k]), float(hi[k])))
            else:
                # Línea cortada por el texto: la pieza de cada lado.
                left = row & (hi < 0) & (hi > -half - 2.5 * size)
                right = row & (lo > 0) & (lo < half + 2.5 * size)
                if left.any() and right.any():
                    i = int(np.argmax(np.where(left, hi, -np.inf)))
                    j = int(np.argmin(np.where(right, lo, np.inf)))
                    spans.append((off, float(lo[i]), float(hi[j])))
            if len(spans) >= 3:
                break
        out: list[Span] = []
        for off, s0, s1 in dict.fromkeys(spans):
            marks = self._marks(px, py, ux, uy, off, s0, s1, size)
            before = [m for m in marks if m < -0.2 * size]
            after = [m for m in marks if m > 0.2 * size]
            if before and after:
                out.append(self._span(px, py, ux, uy, off, max(before), min(after)))
            out.append(self._span(px, py, ux, uy, off, s0, s1))
        return [s for s in dict.fromkeys(out) if s.length > size]

    @staticmethod
    def _span(px: float, py: float, ux: float, uy: float, off: float, s0: float, s1: float) -> Span:
        ox, oy = px - uy * off, py + ux * off
        return Span((ox + ux * s0, oy + uy * s0), (ox + ux * s1, oy + uy * s1))

    def _marks(
        self,
        px: float,
        py: float,
        ux: float,
        uy: float,
        off: float,
        s0: float,
        s1: float,
        size: float,
    ) -> list[float]:
        """Dónde cruzan la línea de cota sus rayitas o sus líneas de extensión."""
        a_along = (self.p[:, 0] - px) * ux + (self.p[:, 1] - py) * uy
        b_along = (self.p[:, 2] - px) * ux + (self.p[:, 3] - py) * uy
        a_off = -(self.p[:, 0] - px) * uy + (self.p[:, 1] - py) * ux - off
        b_off = -(self.p[:, 2] - px) * uy + (self.p[:, 3] - py) * ux - off
        across = np.abs(self.u[:, 0] * ux + self.u[:, 1] * uy) < 0.8
        reach = 0.1 * size
        crossing = (
            across & (np.minimum(a_off, b_off) <= reach) & (np.maximum(a_off, b_off) >= -reach)
        )
        gap = np.where(np.abs(b_off - a_off) > 1e-12, b_off - a_off, 1)
        at = a_along - a_off * (b_along - a_along) / gap
        inside = crossing & (at >= s0 - 0.6 * size) & (at <= s1 + 0.6 * size)
        return [float(v) for v in at[inside]]


def _agrees(mm: float, length: float, scale: float) -> bool:
    return abs(length * scale - mm) <= max(TOL * mm, ROUNDING_MM)


def matching_span(dim: DimText, unit: str, scale: float) -> Span | None:
    mm = dim.mm.get(unit)
    if mm is None:
        return None
    return next((s for s in dim.spans if _agrees(mm, s.length, scale)), None)


def counts(dim: DimText, unit: str, scale: float) -> bool:
    """¿Es de verdad una cota? En metros, un número redondo suelto suele ser el número de un equipo."""
    if unit not in dim.mm:
        return False
    plain = unit == "m" and dim.text.strip().isdigit()
    return not plain or matching_span(dim, unit, scale) is not None


def from_dims(
    dims: Sequence[DimText],
    *,
    pdf: bool,
    printed: Sequence[int] = (),
    declared: float | None = None,
) -> Scale | None:
    """La escala en que más cotas concuerdan, si son suficientes."""
    best: tuple[float, Scale] | None = None
    for unit in ("m", "cm", "mm"):
        ratios = sorted(
            (mm / s.length, mm)
            for d in dims
            if (mm := d.mm.get(unit)) is not None
            for s in d.spans[:4]
        )
        for value in {round(r, 9) for r, _ in ratios}:
            close = [(r, mm) for r, mm in ratios if abs(r / value - 1) <= TOL]
            # Las cotas largas pesan más: su redondeo importa menos.
            fitted = sum(mm for _, mm in close) / sum(mm / r for r, mm in close)
            snapped = _snap(fitted, pdf)
            scale = snapped or fitted
            agree = sum(matching_span(d, unit, scale) is not None for d in dims)
            total = sum(counts(d, unit, scale) for d in dims)
            longest = max(mm for _, mm in close)
            score = agree + (0.4 if snapped else 0) + _likely(scale, pdf, printed)
            # "1500" puede ser milímetros o centímetros: se elige lo que da el porte de un local.
            score -= 0.0 if 1500.0 <= longest <= 40_000.0 else 0.6
            score += 0.3 if declared and abs(scale / declared - 1) <= SNAP else 0.0
            if best is None or score > best[0] + 1e-9:
                best = score, Scale(scale, "dimensions", unit, agree, total)
    if best is None:
        return None
    scale = best[1]
    if scale.agree < min(MIN_AGREE, max(2, scale.total)) or scale.agree < 0.25 * scale.total:
        return None
    said = pdf and ratio_of(scale.mm_per_unit) in printed
    sure = scale.agree >= MIN_AGREE and scale.agree >= (0.3 if said else 0.5) * scale.total
    return Scale(scale.mm_per_unit, "dimensions", scale.unit, scale.agree, scale.total, sure)


def _snap(mm_per_unit: float, pdf: bool) -> float | None:
    options = [n * PT_MM for n in RATIOS] if pdf else list(UNITS_MM.values())
    return next((v for v in options if abs(mm_per_unit / v - 1) <= SNAP), None)


def _likely(mm_per_unit: float, pdf: bool, printed: Sequence[int]) -> float:
    """Desempate: lo que dice la viñeta y las escalas en que se dibuja una cocina."""
    if not pdf:
        return 0.0
    ratio = mm_per_unit / PT_MM
    said = any(abs(ratio / n - 1) <= SNAP for n in printed)
    return (0.5 if said else 0.0) + (0.3 if 18 <= ratio <= 210 else -1.0)


def printed_ratios(labels: Sequence[Label]) -> list[int]:
    """Escalas escritas en la lámina ("ESC. 1:50"), sin repetir."""
    found: list[int] = []
    for label in labels:
        for match in _PRINTED.finditer(label.text):
            n = int(match.group(1))
            if 5 <= n <= 1000 and n not in found:
                found.append(n)
    return found


def ratio_of(mm_per_unit: float) -> int | None:
    n = mm_per_unit / PT_MM
    known = next((r for r in RATIOS if abs(n / r - 1) <= SNAP and r == round(r)), None)
    return round(known) if known else None
