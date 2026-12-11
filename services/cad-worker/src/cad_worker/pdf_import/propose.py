"""Propuesta de importación de un PDF: muros, vanos y recintos como operaciones de `ops-schema`.

Lo que la propuesta no puede afirmar queda fuera de las operaciones y se explica en `read_notes`.
La IA no interviene aquí: es geometría determinista. Las operaciones son solo propuestas; las
aplica el arquitecto."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from cad_worker.pdf_import.extract import (
    SCAN_DPI,
    PageData,
    read_page,
    render_page_png,
)
from cad_worker.pdf_import.geometry import (
    MIN_SEGMENT_MM,
    ROOM_MIN_AREA_MM2,
    Seg,
    WallPiece,
    merge_walls,
    rooms_from_walls,
    split_furniture,
    wall_candidates,
)
from cad_worker.pdf_import.scale import Calibration, ScaleResult, deduce_scale

ARC_MARGIN_MM = 300.0
ARC_ALONG_MARGIN_MM = 300.0
# Límites de ops-schema (`packages/ops-schema/src/limits.ts`). El worker no lee TypeScript: se
# copian aquí y `test_copied_limits_match_ops_schema` los compara con el JSON Schema versionado.
COORD_ABS_MAX_MM = 1_000_000.0  # |x|, |y| de los puntos y offset máximo de un vano
WALL_THICKNESS_MM = (10.0, 1000.0)
OPENING_WIDTH_MM = (300.0, 6000.0)
CONTRACT_VERSION = 1  # versión del JSON de propuesta (ver README, "Contrato")


@dataclass
class Proposal:
    mode: str  # "vector" | "scan"
    scale: ScaleResult | None
    ops: list[dict[str, Any]] = field(default_factory=list)
    rooms: list[dict[str, Any]] = field(default_factory=list)
    underlay: dict[str, Any] | None = None
    stats: dict[str, int] = field(default_factory=dict)
    read_notes: list[str] = field(default_factory=list)
    needs: list[str] = field(default_factory=list)


def _pt(x: float, y: float) -> dict[str, float]:
    return {"x": round(x, 1), "y": round(y, 1)}


def _in_range(value: float, bounds: tuple[float, float]) -> bool:
    return math.isfinite(value) and bounds[0] <= value <= bounds[1]


def wall_fits_ops_schema(piece: WallPiece) -> bool:
    """True si el muro cabe en `wall.add`: puntos finitos a ±1 000 000 mm y espesor de 10 a
    1000 mm. Lo que no cabe no se propone (ops-schema lo rechazaría) y queda en `read_notes`."""
    coords = (*piece.start, *piece.end)
    return _in_range(piece.thickness, WALL_THICKNESS_MM) and all(
        _in_range(v, (-COORD_ABS_MAX_MM, COORD_ABS_MAX_MM)) for v in coords
    )


def opening_fits_ops_schema(offset: float, width: float) -> bool:
    """True si el vano cabe en `opening.add`: offset de 0 a 1 000 000 mm, ancho de 300 a 6000."""
    return _in_range(offset, (0.0, COORD_ABS_MAX_MM)) and _in_range(width, OPENING_WIDTH_MM)


def _scale_dict(scale: ScaleResult) -> dict[str, Any]:
    return {
        "method": scale.method,
        "mm_per_pt": round(scale.mm_per_pt, 6),
        "scale_denominator": round(scale.scale_denominator, 2),
        "standard": scale.is_standard,
        "samples": scale.samples,
        "inliers": scale.inliers,
        "spread": round(scale.spread, 4),
    }


def propose_vector(page: PageData, calibration: Calibration | None = None) -> Proposal:
    """Muros, vanos y recintos de una página vectorial. Sin escala no hay propuesta."""
    stats: dict[str, int] = {"lines": len(page.lines), "dimension_texts": 0}
    dims = page.dimension_texts()
    stats["dimension_texts"] = len(dims)
    if calibration is not None:
        scale: ScaleResult | None = calibration.to_scale()
    else:
        scale = deduce_scale(dims, page.lines)
    if scale is None:
        return Proposal(
            mode="vector",
            scale=None,
            stats=stats,
            needs=["calibration"],
            read_notes=[
                "No se pudo deducir la escala de las cotas (se necesitan al menos 3 cotas "
                "que concuerden). Calibrar con dos puntos y una distancia real."
            ],
        )

    mm = scale.mm_per_pt
    segs = [Seg(s.x0 * mm, s.y0 * mm, s.x1 * mm, s.y1 * mm) for s in page.lines]
    candidates, unpaired = wall_candidates(segs)
    pieces, suspects = split_furniture(merge_walls(candidates))
    arcs = [(a * mm, b * mm, c * mm, d * mm) for a, b, c, d in page.arc_boxes]

    ops: list[dict[str, Any]] = []
    notes: list[str] = []
    opening_count = 0
    kept: list[WallPiece] = []
    for piece in pieces:
        if not wall_fits_ops_schema(piece):
            notes.append("muro descartado por límites de ops-schema")
            continue
        kept.append(piece)
    for idx, piece in enumerate(kept, start=1):
        wall_id = f"w31-w{idx:03d}"
        ops.append(
            {
                "op": "wall.add",
                "id": wall_id,
                "a": _pt(*piece.start),
                "b": _pt(*piece.end),
                "thickness": round(piece.thickness, 1),
                "kind": "existing",
            }
        )
        length = math.dist(piece.start, piece.end)
        ux = (piece.end[0] - piece.start[0]) / length
        uy = (piece.end[1] - piece.start[1]) / length
        for offset, width in piece.openings:
            if not opening_fits_ops_schema(offset, width):
                notes.append("vano descartado por límites de ops-schema")
                continue
            kind = "door" if _door_arc(piece.start, (ux, uy), offset, width, arcs) else "pass"
            opening_count += 1
            ops.append(
                {
                    "op": "opening.add",
                    "wall_id": wall_id,
                    "offset": round(offset, 1),
                    "width": round(width, 1),
                    "type": kind,
                }
            )

    rooms = []
    for poly in rooms_from_walls(kept):
        area = _area(poly)
        if area >= ROOM_MIN_AREA_MM2:
            rooms.append(
                {
                    "polygon": [[round(x, 1), round(y, 1)] for x, y in poly],
                    "area_m2": round(area / 1e6, 2),
                }
            )

    # Solo los segmentos de al menos MIN_SEGMENT_MM entran en la búsqueda de pares; los cortos
    # (marcas, achurados, texto dibujado) no están en muros ni cuentan como sueltos.
    long_segments = sum(1 for s in segs if s.length >= MIN_SEGMENT_MM)
    stats.update(
        {
            "segments_in_walls": long_segments - unpaired,
            "segments_unpaired": unpaired,
            "wall_candidates": len(candidates),
            "walls": len(kept),
            "openings": opening_count,
            "rooms": len(rooms),
            "furniture_suspect": len(suspects),
        }
    )
    read_notes = [
        f"escala {_scale_label(scale)} ({scale.method}"
        + (f", {scale.inliers} de {scale.samples} cotas concuerdan" if scale.samples else "")
        + ")",
        "vanos de 600–2000 mm entre tramos colineales; el tipo 'door' solo si hay un arco "
        "de apertura en el hueco, si no 'pass' (a confirmar)",
        "los recintos son polígonos cerrados por los ejes de los muros; no son operaciones",
        *page.notes,
        *notes,
    ]
    return Proposal(
        mode="vector",
        scale=scale,
        ops=ops,
        rooms=rooms,
        stats=stats,
        read_notes=read_notes,
    )


def _door_arc(
    origin: tuple[float, float],
    unit: tuple[float, float],
    offset: float,
    width: float,
    arcs: Sequence[tuple[float, ...]],
) -> bool:
    """True si hay un arco de apertura en el hueco. El arco de una hoja abierta tiene radio ≈ ancho
    del hueco y cae hacia uno de los lados del muro: se mide en el marco del muro (a lo largo:
    hueco ± margen; perpendicular: hasta ancho + margen, a cualquier lado). El arco puede venir
    partido en varios trozos; basta uno con tamaño ≥ 25 % del hueco."""
    ux, uy = unit
    nx, ny = -uy, ux
    ox, oy = origin
    along_lo, along_hi = offset - ARC_ALONG_MARGIN_MM, offset + width + ARC_ALONG_MARGIN_MM
    depth = width + ARC_MARGIN_MM
    for a0, b0, a1, b1 in arcs:
        if max(a1 - a0, b1 - b0) < 0.25 * width:
            continue
        corners = [(a0, b0), (a1, b0), (a1, b1), (a0, b1)]
        frame = [((x - ox) * ux + (y - oy) * uy, (x - ox) * nx + (y - oy) * ny) for x, y in corners]
        if all(along_lo <= al <= along_hi and -depth <= pe <= depth for al, pe in frame):
            return True
    return False


def _area(poly: list[tuple[float, float]]) -> float:
    s = 0.0
    n = len(poly)
    for i in range(n):
        x0, y0 = poly[i]
        x1, y1 = poly[(i + 1) % n]
        s += x0 * y1 - x1 * y0
    return abs(s) / 2.0


def _scale_label(scale: ScaleResult) -> str:
    if scale.is_standard:
        return f"1:{round(scale.scale_denominator)}"
    return f"1:{scale.scale_denominator:.1f} (no estándar)"


def propose_scan(
    page: PageData, path: Path, calibration: Calibration | None
) -> tuple[Proposal, bytes]:
    """PDF escaneado: fondo de referencia y calibración; sin muros automáticos."""
    png = render_page_png(path, page.index, SCAN_DPI)
    width_px = round(page.width_pt * SCAN_DPI / 72)
    height_px = round(page.height_pt * SCAN_DPI / 72)
    underlay: dict[str, Any] = {
        "kind": "image",
        "dpi": SCAN_DPI,
        "width_px": width_px,
        "height_px": height_px,
    }
    scale = calibration.to_scale() if calibration is not None else None
    if scale is not None:
        underlay["mm_per_px"] = round(scale.mm_per_pt * 72 / SCAN_DPI, 6)
    prop = Proposal(
        mode="scan",
        scale=scale,
        underlay=underlay,
        stats={"walls": 0, "openings": 0, "rooms": 0},
        needs=[] if scale is not None else ["calibration"],
        read_notes=[
            "PDF escaneado: sin trazos vectoriales. Se entrega el fondo y la escala; "
            "los muros no se proponen automáticamente y se trazan a mano.",
        ],
    )
    return prop, png


@dataclass
class ImportResult:
    document: dict[str, Any]
    png: bytes | None


def import_pdf(
    path: Path, calibration: Calibration | None = None, page_index: int = 0
) -> ImportResult:
    page = read_page(path, page_index)
    if page.is_scan:
        prop, png = propose_scan(page, path, calibration)
    else:
        prop, png = propose_vector(page, calibration), None
    return ImportResult(document=_document(prop, page), png=png)


def _document(prop: Proposal, page: PageData) -> dict[str, Any]:
    return {
        "contract_version": CONTRACT_VERSION,
        "source": "pdf",
        "page": page.index,
        "mode": prop.mode,
        "scale": _scale_dict(prop.scale) if prop.scale is not None else None,
        "ops": prop.ops,
        "rooms": prop.rooms,
        "underlay": prop.underlay,
        "stats": prop.stats,
        "read_notes": prop.read_notes,
        "needs": prop.needs,
    }
