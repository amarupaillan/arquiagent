"""Zonas de un plano ya leído y el recorte en PNG de cada una, para leerlo por partes.

Cada zona tiene un núcleo (`core`) y un recorte (`box`) que le suma un borde compartido con las
vecinas. Los núcleos no se pisan: un hallazgo es de la zona cuyo núcleo contiene su centro.
Coordenadas en unidades del trazo (`CONTRATO.md`)."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from cad_worker.plan_import.model import Box, Point, bounds, clip_segment

CORE_MM = 10_000.0
MARGIN_MM = 1_000.0
MAX_ZONES = 16
SIDE_PX = 1568  # lado largo del recorte: con 12 m son unos 8 mm por píxel
LINE_PX = 2
INK = 24
PAPER = 255
FONT = Path(__file__).parent.parent / "fonts" / "BarlowSemiCondensed-Medium.ttf"


def write_zones(path: Path, reading: dict[str, Any], folder: Path) -> list[dict[str, Any]]:
    """Deja en `folder` un `zona-<id>.png` por zona con dibujo y las describe. De a una: en memoria
    hay un solo recorte a la vez."""
    if reading.get("status") != "ready":
        return []
    mm = float(reading["scale"]["mm_per_unit"])
    trace = reading["trace"]
    zones = split(_extent(reading, mm), mm, (trace["width"], trace["height"]))
    zones = [z for z in zones if _drawn(trace["paths"], z["core"])]
    for number, zone in enumerate(zones, 1):
        zone["id"] = f"z{number}"
        zone["file"] = f"zona-z{number}.png"
    if reading["kind"] == "pdf":
        _from_pdf(path, int(reading["page"]), zones, folder)
    else:
        for zone in zones:
            _from_trace(trace, zone["box"]).save(folder / zone["file"])
    return zones


def split(extent: Box, mm_per_unit: float, sheet: Point) -> list[dict[str, Any]]:
    """Reparte `extent` en núcleos iguales de a lo más `CORE_MM` por lado, en orden de lectura.
    Si salen más de `MAX_ZONES`, los núcleos crecen. El recorte no se sale de la hoja."""
    x0, y0, x1, y1 = extent
    core = CORE_MM / mm_per_unit
    while True:
        columns = max(1, math.ceil((x1 - x0) / core - 1e-9))
        rows = max(1, math.ceil((y1 - y0) / core - 1e-9))
        if columns * rows <= MAX_ZONES:
            break
        core *= 1.1
    margin = MARGIN_MM / mm_per_unit
    width, height = (x1 - x0) / columns, (y1 - y0) / rows
    zones = []
    for row in range(rows):
        for column in range(columns):
            left, top = x0 + column * width, y0 + row * height
            inner = (left, top, left + width, top + height)
            outer = (
                max(0.0, inner[0] - margin),
                max(0.0, inner[1] - margin),
                min(sheet[0], inner[2] + margin),
                min(sheet[1], inner[3] + margin),
            )
            zones.append(
                {"core": [round(v, 3) for v in inner], "box": [round(v, 3) for v in outer]}
            )
    return zones


def _extent(reading: dict[str, Any], mm: float) -> Box:
    """La planta: lo que abarcan los muros leídos, con su borde. Sin muros, todo el trazo."""
    ends = [
        (op[end]["x"] / mm, op[end]["y"] / mm)
        for op in reading["ops"]
        if op["op"] == "wall.add"
        for end in ("a", "b")
    ]
    trace = reading["trace"]
    if not ends:
        ends = [(p[i], p[i + 1]) for p in trace["paths"] for i in range(0, len(p), 2)]
    if not ends:
        return (0.0, 0.0, trace["width"], trace["height"])
    x0, y0, x1, y1 = bounds(ends)
    pad = MARGIN_MM / mm
    return (
        max(0.0, x0 - pad),
        max(0.0, y0 - pad),
        min(trace["width"], x1 + pad),
        min(trace["height"], y1 + pad),
    )


def _drawn(paths: list[list[float]], core: list[float]) -> bool:
    box = (core[0], core[1], core[2], core[3])
    return any(
        clip_segment((p[i], p[i + 1]), (p[i + 2], p[i + 3]), box) is not None
        for p in paths
        for i in range(0, len(p) - 2, 2)
    )


def _from_pdf(path: Path, page: int, zones: list[dict[str, Any]], folder: Path) -> None:
    """El recorte sale de la página misma: se ve como el plano impreso."""
    import pypdfium2 as pdfium

    document = pdfium.PdfDocument(path)
    try:
        sheet = document[page]
        width, height = sheet.get_size()
        for zone in zones:
            x0, y0, x1, y1 = zone["box"]
            bitmap = sheet.render(
                scale=SIDE_PX / max(x1 - x0, y1 - y0),
                # Cuánto se corta por la izquierda, abajo, la derecha y arriba.
                crop=(x0, max(0.0, height - y1), max(0.0, width - x1), y0),
                grayscale=True,
            )
            bitmap.to_pil().save(folder / zone["file"])
            bitmap.close()
    finally:
        document.close()


def _from_trace(trace: dict[str, Any], box: list[float]) -> Image.Image:
    """DXF, DWG, SVG y DWF: se dibuja el trazo que leyó el lector."""
    x0, y0, x1, y1 = box
    scale = SIDE_PX / max(x1 - x0, y1 - y0)
    size = (max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale)))
    image = Image.new("L", size, PAPER)
    draw = ImageDraw.Draw(image)
    for path in trace["paths"]:
        xs, ys = path[0::2], path[1::2]
        if max(xs) < x0 or min(xs) > x1 or max(ys) < y0 or min(ys) > y1:
            continue
        points = [((x - x0) * scale, (y - y0) * scale) for x, y in zip(xs, ys, strict=True)]
        draw.line(points, fill=INK, width=LINE_PX)
    for text in trace["texts"]:
        if x0 <= text["x"] <= x1 and y0 <= text["y"] <= y1:
            _write(image, text, ((text["x"] - x0) * scale, (text["y"] - y0) * scale), scale)
    return image


def _write(image: Image.Image, text: dict[str, Any], at: Point, scale: float) -> None:
    # `size` es el alto de la mayúscula: la letra entera es cerca de 1,4 veces eso.
    height = min(200, round(text["size"] * scale * 1.4))
    if height < 4:
        return
    font = ImageFont.truetype(str(FONT), height)
    left, top, right, bottom = font.getbbox(text["text"])
    label = Image.new("L", (max(1, math.ceil(right - left)), max(1, math.ceil(bottom - top))), 0)
    ImageDraw.Draw(label).text((-left, -top), text["text"], font=font, fill=255)
    if text["angle"]:
        label = label.rotate(-text["angle"], expand=True)
    corner = (round(at[0] - label.width / 2), round(at[1] - label.height / 2))
    image.paste(INK, corner, label)
