"""Recortes del dibujo con sus dudas numeradas, para que los mire la IA (`CONTRATO.md`).

Salen del trazo ya leído y no del archivo: así un PDF y un DWG se ven igual."""

from __future__ import annotations

import base64
import io
import json
import math
import unicodedata
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

from cad_worker.plan_import.model import Point, Refused

LONG_SIDE = 1400
SMOOTH = 2  # se dibuja al doble y se achica: una línea fina no se corta
MAX_CROPS = 16
MAX_MARKS = 40
INK, READ, MARK = "#202020", "#cfd8e6", "#d00000"


def crops(path: Path) -> dict[str, Any]:
    """`path`: un JSON con `trace`, `walls` (contornos) y `crops`, todo en unidades del trazo."""
    asked = json.loads(path.read_text("utf-8"))
    if len(asked["crops"]) > MAX_CROPS or any(len(c["marks"]) > MAX_MARKS for c in asked["crops"]):
        raise Refused("Son demasiadas zonas para mirar de una vez.")
    return {
        "version": 1,
        "kind": "crops",
        "crops": [
            {"id": str(crop["id"]), "png": _draw(asked["trace"], asked["walls"], crop)}
            for crop in asked["crops"]
        ],
    }


def _draw(trace: dict[str, Any], walls: list[list[Point]], crop: dict[str, Any]) -> str:
    x0, y0, x1, y1 = (float(v) for v in crop["box"])
    if not (x1 > x0 and y1 > y0):
        raise Refused("Una de las zonas está al revés.")
    zoom = LONG_SIDE * SMOOTH / max(x1 - x0, y1 - y0)
    size = max(1, round((x1 - x0) * zoom)), max(1, round((y1 - y0) * zoom))
    sheet = Image.new("RGB", size, "white")
    pen = ImageDraw.Draw(sheet)

    def at(point: Point) -> Point:
        return (point[0] - x0) * zoom, (point[1] - y0) * zoom

    for wall in walls:
        pen.polygon([at(p) for p in wall], fill=READ)
    for flat in trace["paths"]:
        xs, ys = flat[0::2], flat[1::2]
        if max(xs) >= x0 and min(xs) <= x1 and max(ys) >= y0 and min(ys) <= y1:
            pen.line([at(p) for p in zip(xs, ys, strict=True)], fill=INK, width=SMOOTH)
    for text in trace["texts"]:
        if x0 <= text["x"] <= x1 and y0 <= text["y"] <= y1:
            _write(sheet, text, at((text["x"], text["y"])), zoom)
    for mark in crop["marks"]:
        _mark(pen, mark, at)
    small = sheet.resize(
        (max(1, size[0] // SMOOTH), max(1, size[1] // SMOOTH)), Image.Resampling.LANCZOS
    )
    out = io.BytesIO()
    small.save(out, "PNG", optimize=True)
    return base64.b64encode(out.getvalue()).decode()


def _write(sheet: Image.Image, text: dict[str, Any], center: Point, zoom: float) -> None:
    height = min(max(text["size"] * zoom * 1.4, 9 * SMOOTH), 60 * SMOOTH)
    font = ImageFont.load_default(size=height)
    # La letra que trae Pillow no tiene "ñ" ni tildes: sin ellas se entiende igual.
    plain = unicodedata.normalize("NFD", text["text"]).encode("ascii", "ignore").decode()
    left, top, right, bottom = font.getbbox(plain)
    if right <= left or bottom <= top or right - left > 4 * LONG_SIDE:
        return
    tag = Image.new("L", (math.ceil(right - left), math.ceil(bottom - top)), 0)
    ImageDraw.Draw(tag).text((-left, -top), plain, fill=255, font=font)
    if text["angle"]:
        tag = tag.rotate(-text["angle"], expand=True)
    corner = round(center[0] - tag.width / 2), round(center[1] - tag.height / 2)
    sheet.paste(INK, corner, tag)


def _mark(pen: ImageDraw.ImageDraw, mark: dict[str, Any], at: Any) -> None:
    """El borde rojo de la duda y su número afuera, para no tapar lo que hay que mirar."""
    ring = [at(p) for p in mark["points"]]
    if len(ring) > 1:
        pen.line([*ring, ring[0]], fill=MARK, width=3 * SMOOTH)
    else:
        (x, y), r = ring[0], 22 * SMOOTH
        pen.ellipse((x - r, y - r, x + r, y + r), outline=MARK, width=3 * SMOOTH)
        ring = [(x - r, y - r), (x + r, y + r)]
    font = ImageFont.load_default(size=22 * SMOOTH)
    number = str(mark["n"])
    wide = font.getlength(number) + 10 * SMOOTH
    x, y = max(p[0] for p in ring), min(p[1] for p in ring)
    pen.rectangle((x, y - 28 * SMOOTH, x + wide, y), fill=MARK)
    pen.text((x + 5 * SMOOTH, y - 27 * SMOOTH), number, fill="white", font=font)
