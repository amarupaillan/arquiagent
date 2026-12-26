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
PREMISES_MM = (1500.0, 40_000.0)  # la cota más larga del plano de un local
POSSIBLE_MM = (1100.0, 60_000.0)  # raro, pero puede ser
ENDORSED = 1.5  # lo que declara el archivo o la viñeta vale por una cota y media

_NUMBER = re.compile(
    r"^(?:L\s*=\s*)?(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(mm|cm|mts?|m)?\.?$", re.I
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
    style: tuple[str, float] = ("", 0.0)  # capa y alto de la letra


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
            style = label.layer, round(label.size, 1)
            out.append(DimText(label.text, parse_dim(label.text), tuple(spans), label.at, style))
    return out


class _LineIndex:
    def __init__(self, lines: Sequence[Line]) -> None:
        self.p = np.array([[*ln.a, *ln.b] for ln in lines], dtype=float).reshape(-1, 4)
        d = self.p[:, 2:] - self.p[:, :2]
        self.length = np.hypot(d[:, 0], d[:, 1])
        safe = np.where(self.length > 0, self.length, 1)
        self.u = d / safe[:, None]
        self.x0, self.x1 = np.sort(self.p[:, ::2], axis=1).T
        self.y0, self.y1 = np.sort(self.p[:, 1::2], axis=1).T

    def spans_for(self, label: Label) -> list[Span]:
        """Tramos de la línea de cota que pasa bajo (o a través de) el texto."""
        t = math.radians(label.angle)
        ux, uy = math.cos(t), math.sin(t)
        px, py = label.at
        size = max(label.size, 1e-9)
        a_off = -(self.p[:, 0] - px) * uy + (self.p[:, 1] - py) * ux
        # Primero lo barato: en un plano real son cientos de miles de líneas por cada texto.
        few = np.flatnonzero((np.abs(a_off) < 3.2 * size) & (self.length > 0.8 * size))
        few = few[np.abs(self.u[few, 0] * ux + self.u[few, 1] * uy) > math.cos(math.radians(1.5))]
        p, a_off = self.p[few], a_off[few]
        a_along = (p[:, 0] - px) * ux + (p[:, 1] - py) * uy
        b_along = (p[:, 2] - px) * ux + (p[:, 3] - py) * uy
        lo, hi = np.minimum(a_along, b_along), np.maximum(a_along, b_along)
        half = max(label.width / 2, 0.4 * size)
        spans: list[tuple[float, float, float]] = []
        # El texto puede ir encima de la línea o debajo; las letras miden `size` de alto.
        for k in np.argsort(np.abs(a_off)):
            off = float(a_off[k])
            row = np.abs(a_off - off) < 0.12 * size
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
        span = self._span(px, py, ux, uy, off, s0, s1)
        (ax, bx), (ay, by) = sorted((span.a[0], span.b[0])), sorted((span.a[1], span.b[1]))
        few = np.flatnonzero(
            (self.x1 >= ax - size)
            & (self.x0 <= bx + size)
            & (self.y1 >= ay - size)
            & (self.y0 <= by + size)
        )
        p, u = self.p[few], self.u[few]
        a_along = (p[:, 0] - px) * ux + (p[:, 1] - py) * uy
        b_along = (p[:, 2] - px) * ux + (p[:, 3] - py) * uy
        a_off = -(p[:, 0] - px) * uy + (p[:, 1] - py) * ux - off
        b_off = -(p[:, 2] - px) * uy + (p[:, 3] - py) * ux - off
        across = np.abs(u[:, 0] * ux + u[:, 1] * uy) < 0.8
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


def _means(dim: DimText, unit: str) -> float | None:
    """Lo que dice la cota en esa unidad. En metros, un entero suelto no es una cota: es el número o
    la cantidad de un equipo, y calza por casualidad."""
    return None if unit == "m" and dim.text.strip().isdigit() else dim.mm.get(unit)


def matching_span(dim: DimText, unit: str, scale: float) -> Span | None:
    mm = _means(dim, unit)
    if mm is None:
        return None
    return next((s for s in dim.spans if _agrees(mm, s.length, scale)), None)


def counts(dim: DimText, unit: str) -> bool:
    """¿Es de verdad una cota?"""
    return _means(dim, unit) is not None


def from_dims(
    dims: Sequence[DimText],
    *,
    pdf: bool,
    printed: Sequence[int] = (),
    declared: float | None = None,
    partial: bool = False,
) -> Scale | None:
    """La escala en que más cotas concuerdan, si son suficientes. `partial`: es un trozo del
    dibujo, y su cota más larga no dice de qué porte es el local."""
    if pdf and (known := _printed_confirmed(dims, printed)) is not None:
        return known
    best: tuple[float, Scale] | None = None
    tried: list[tuple[Scale, float]] = []
    for unit in ("m", "cm", "mm"):
        ratios = sorted(
            (mm / s.length, mm)
            for d in dims
            if (mm := _means(d, unit)) is not None
            for s in d.spans[:4]
        )
        for value in {round(r, 9) for r, _ in ratios}:
            close = [(r, mm) for r, mm in ratios if abs(r / value - 1) <= TOL]
            # Las cotas largas pesan más: su redondeo importa menos.
            fitted = sum(mm for _, mm in close) / sum(mm / r for r, mm in close)
            snapped = _snap(fitted, pdf)
            scale = snapped or fitted
            agree = sum(matching_span(d, unit, scale) is not None for d in dims)
            total = sum(counts(d, unit) for d in dims)
            longest = max(mm for _, mm in close)
            score = agree + (0.4 if snapped else 0) + _likely(scale, pdf)
            # En milímetros, los 6 mm de redondeo perdonan más que en centímetros: una lámina a
            # 1:7,5 no le gana por unas pocas cotas a la misma lámina a 1:75.
            if pdf and not 18 <= scale / PT_MM <= 210:
                score -= 0.25 * agree
            # "1500" puede ser milímetros o centímetros: se elige lo que da el porte de un local.
            score -= _odd_size(longest)
            score += ENDORSED if _endorsed(scale, printed, declared) else 0.0
            tried.append((Scale(scale, "dimensions", unit, agree, total), longest))
            if best is None or score > best[0] + 1e-9:
                best = score, tried[-1][0]
    if best is None:
        return None
    won = best[1]
    if won.agree < min(MIN_AGREE, max(2, won.total)) or won.agree < 0.25 * won.total:
        return None
    said = _endorsed(won.mm_per_unit, printed, declared)
    sure = won.agree >= MIN_AGREE and won.agree >= (0.3 if pdf and said else 0.5) * won.total
    # Iguales no son varias pruebas: la misma medida repetida es una sola.
    values = {d.text.strip() for d in dims if matching_span(d, won.unit, won.mm_per_unit)}
    sure = (
        sure
        and len(values) >= 2
        and not _has_rival(won, tried, pdf=pdf, said=said, partial=partial)
    )
    # El archivo declara otra unidad, y sus cotas están siempre en la suya: no dicen cuál es.
    sure = sure and (declared is None or said)
    return Scale(won.mm_per_unit, "dimensions", won.unit, won.agree, won.total, sure)


def is_one_code(scale: Scale, dims: Sequence[DimText]) -> bool:
    """¿La escala sale solo de un número corto repetido? El mismo código ("10") en equipos iguales
    calza consigo mismo todas las veces, y no prueba nada."""
    said = {
        d.text.strip() for d in dims if matching_span(d, scale.unit, scale.mm_per_unit) is not None
    }
    return len(said) == 1 and all(t.isdigit() and len(t) <= 3 for t in said)


def without_codes(dims: Sequence[DimText]) -> list[list[DimText]]:
    """Las cotas por tipo de letra, si hay muchos enteros cortos. Una oficina que numera sus equipos
    ("10") llena la planta de números que parecen cotas, pero las cotas van todas con la misma
    letra."""
    short = sum(d.text.strip().isdigit() and len(d.text.strip()) <= 3 for d in dims)
    groups: dict[tuple[str, float], list[DimText]] = {}
    for dim in dims:
        groups.setdefault(dim.style, []).append(dim)
    if 2 * short < len(dims) or len(groups) < 2:
        return []
    return [g for g in groups.values() if len(g) >= MIN_AGREE]


def _has_rival(
    won: Scale, tried: Sequence[tuple[Scale, float]], *, pdf: bool, said: bool, partial: bool
) -> bool:
    """¿Hay otra lectura tan buena como la elegida? "3200" calza igual en milímetros y en
    centímetros, y las dos pueden dar el porte de un local: ahí decide la persona."""
    low, high = PREMISES_MM
    size = max((mm for s, mm in tried if s == won), default=0.0)
    usual = low <= size <= high
    smallest = DIM_MM[0] if partial else POSSIBLE_MM[0]
    for other, longest in tried:
        if abs(other.mm_per_unit / won.mm_per_unit - 1) <= 2 * TOL or other.agree < 0.8 * won.agree:
            continue
        fits = smallest <= longest <= POSSIBLE_MM[1] and (
            not pdf or _likely(other.mm_per_unit, pdf) > 0
        )
        if fits and not (said and usual):
            return True
    return not usual and not said


def _endorsed(scale: float, printed: Sequence[int], declared: float | None) -> bool:
    known = [*(n * PT_MM for n in printed), *([declared] if declared else [])]
    return any(abs(scale / value - 1) <= SNAP for value in known)


def _odd_size(longest: float) -> float:
    """Cuánto se aparta del porte de un local: 1,2 m es raro y 120 m, mucho más."""
    low, high = PREMISES_MM
    if low <= longest <= high:
        # Entre 3,2 m y 32 m que calzan igual, una cocina mide 3,2.
        return max(0.0, 0.1 * math.log10(longest / 10_000.0))
    off = math.log10(low / longest if longest < low else longest / high)
    return min(2.5, 0.3 + 4 * off)


OFFSET_PT = 6.0  # cuánto puede sobrar o faltar, sobre el papel, a la línea de una cota
OFFSET_TOL_PT = 0.35


def _confirmed(dims: Sequence[DimText], ratio: int) -> tuple[str, list[DimText]] | None:
    """La unidad y las cotas que confirman una escala impresa, descontando un mismo sobrante.

    El CAD corta la línea de cota antes de las líneas de extensión, o la pasa un poco: siempre lo
    mismo sobre el papel, mida lo que mida la cota. Sin descontarlo, la escala sale corrida."""
    scale = ratio * PT_MM
    best: tuple[str, list[DimText]] | None = None
    longest = 0.0
    for unit in ("m", "cm", "mm"):
        sized = [
            (d, [s.length - d.mm[unit] / scale for s in d.spans[:4]]) for d in dims if unit in d.mm
        ]
        for at in sorted({round(e, 1) for _, es in sized for e in es if abs(e) <= OFFSET_PT}):
            hits = [d for d, es in sized if any(abs(e - at) <= OFFSET_TOL_PT for e in es)]
            if len(hits) < 5:
                continue
            # Con cotas de un solo largo, un sobrante y otra escala se ven iguales.
            values = [d.mm[unit] for d in hits]
            # "100" a 1:75 en milímetros mide lo mismo que a 1:750 en centímetros: gana lo que más
            # mide sobre el papel, que es el dibujo principal, y no lo que más se repite.
            if max(values) >= 1.5 * min(values) and sum(values) > longest:
                best, longest = (unit, hits), sum(values)
    return best


def _printed_confirmed(dims: Sequence[DimText], printed: Sequence[int]) -> Scale | None:
    """La escala impresa que confirma al menos la mitad de las cotas."""
    best: Scale | None = None
    for ratio in printed:
        found = _confirmed(dims, ratio)
        if found is None:
            continue
        unit, hits = found
        total = sum(unit in d.mm for d in dims)
        if len(hits) >= 0.5 * total and (best is None or len(hits) > best.agree):
            best = Scale(ratio * PT_MM, "dimensions", unit, len(hits), total)
    return best


def of_main_drawing(dims: Sequence[DimText], printed: Sequence[int]) -> list[DimText]:
    """Las cotas del dibujo principal. Una lámina trae también los números de su grilla y, a otra
    escala, un detalle o el emplazamiento con sus propias cotas."""
    if not printed:
        return list(dims)
    closest = min(printed) * PT_MM

    def grid(dim: DimText) -> bool:
        text = dim.text.strip()
        if not (text.isdigit() and len(text) <= 2):
            return False
        return all(s.length > 3 * float(text) * 10 / closest + OFFSET_PT for s in dim.spans)

    ours = [d for d in dims if not grid(d)]
    drawings = [
        (sum(d.mm[unit] for d in hits) / ratio, {id(d) for d in hits})
        for ratio in printed
        if (found := _confirmed(ours, ratio)) is not None
        for unit, hits in (found,)
    ]
    if len(drawings) < 2:
        return ours
    # El principal es el que más mide sobre el papel.
    drawings.sort(key=lambda d: -d[0])
    others = set().union(*(ids for _, ids in drawings[1:])) - drawings[0][1]
    return [d for d in ours if id(d) not in others]


def _snap(mm_per_unit: float, pdf: bool) -> float | None:
    options = [n * PT_MM for n in RATIOS] if pdf else list(UNITS_MM.values())
    return next((v for v in options if abs(mm_per_unit / v - 1) <= SNAP), None)


def usual_scale(mm_per_unit: float, pdf: bool) -> bool:
    return _likely(mm_per_unit, pdf) >= 0


def _likely(mm_per_unit: float, pdf: bool) -> float:
    """Desempate: las escalas en que se dibuja una cocina."""
    if not pdf:
        return 0.0
    ratio = mm_per_unit / PT_MM
    return 0.3 if 18 <= ratio <= 210 else -1.0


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
