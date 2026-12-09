"""Exportador DXF (ezdxf). Detrás de la interfaz `Exporter`: CADCraft no escribe el XDATA con
el ID estable (ver spikes/s1-cadcraft/INFORME.md, 2.2), así que el DXF de salida lo escribe ezdxf.

Cada entidad lleva en XDATA (AppID `ARQUIAGENT`) su JSON completo: `{"k", "id", "d"}`. La
reimportación lee ese JSON, así que la ida y vuelta es exacta sobre nuestras entidades. La
geometría visible (puntos, ancho, bloques, cotas) se escribe también y `dxf_validate` la compara.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Protocol

from cad_worker.ezdxf_api import ezdxf
from cad_worker.model import ENTITY_KIND, Point, check_doc, opening_segment, resolve_ref

APPID = "ARQUIAGENT"
XDATA_CHUNK_BYTES = 200  # un grupo 1000 admite hasta 255 bytes

LAYER_COLOR: dict[str, int] = {
    "A-MURO": 7,
    "A-MURO-NUEVO": 3,
    "A-MURO-DEMOLER": 1,
    "A-VANO": 5,
    "A-CENEFA": 4,
    "E-EQUIPO": 6,
    "A-COTA": 2,
    "A-TEXTO": 7,
}
WALL_LAYER: dict[str, str] = {
    "existing": "A-MURO",
    "new": "A-MURO-NUEVO",
    "demolish": "A-MURO-DEMOLER",
}
EQUIPMENT_BLOCK_PREFIX = "ARQ_EQ_"
TEXT_HEIGHT_MM = 120.0
ATTR_HEIGHT_MM = 80.0


class Exporter(Protocol):
    """Exportador intercambiable: escribe `doc` en `path`. No valida; eso lo hace el llamador."""

    format: str

    def export(self, doc: dict[str, Any], path: Path) -> None: ...


def xdata_payload(kind: str, entity: dict[str, Any]) -> str:
    body = {k: v for k, v in entity.items() if k != "id"}
    return json.dumps(
        {"k": kind, "id": entity["id"], "d": body},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )


def xdata_chunks(text: str) -> list[tuple[int, str]]:
    """Parte el JSON en grupos 1000 de como mucho XDATA_CHUNK_BYTES bytes, sin cortar caracteres."""
    chunks: list[tuple[int, str]] = []
    current = ""
    for char in text:
        if len((current + char).encode("utf-8")) > XDATA_CHUNK_BYTES:
            chunks.append((1000, current))
            current = ""
        current += char
    chunks.append((1000, current))
    return chunks


def block_name(width: float, depth: float) -> str:
    return (
        f"{EQUIPMENT_BLOCK_PREFIX}{repr(width).replace('.', '_')}x{repr(depth).replace('.', '_')}"
    )


def _equipment_block(doc: Any, width: float, depth: float) -> str:
    name = block_name(width, depth)
    if name in doc.blocks:
        return name
    block = doc.blocks.new(name)
    hw, hd = width / 2, depth / 2
    block.add_lwpolyline(
        [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)], close=True, dxfattribs={"layer": "E-EQUIPO"}
    )
    block.add_attdef(
        "ETIQUETA", (-hw, hd + 40), dxfattribs={"height": ATTR_HEIGHT_MM, "layer": "A-TEXTO"}
    )
    block.add_attdef(
        "CATALOGO",
        (-hw, hd + 40 + ATTR_HEIGHT_MM * 1.5),
        dxfattribs={"height": ATTR_HEIGHT_MM, "layer": "A-TEXTO"},
    )
    return name


class EzdxfExporter:
    format = "dxf"

    def export(self, doc: dict[str, Any], path: Path) -> None:
        collections = check_doc(doc)
        drawing = ezdxf.new("R2018", setup=True)
        drawing.header["$INSUNITS"] = 4  # milímetros
        drawing.header["$MEASUREMENT"] = 1  # métrico
        for layer, color in LAYER_COLOR.items():
            drawing.layers.add(layer, color=color)
        drawing.appids.add(APPID)
        msp: Any = drawing.modelspace()

        for wall in collections["walls"].values():
            a, b = _pt(wall["a"]), _pt(wall["b"])
            line = msp.add_lwpolyline(
                [a, b],
                dxfattribs={
                    "layer": WALL_LAYER[wall["kind"]],
                    "const_width": float(wall["thickness"]),
                },
            )
            _tag(line, "walls", wall)
        for opening in collections["openings"].values():
            (x1, y1), (x2, y2) = opening_segment(collections, opening)
            host = collections["walls"][opening["wall_id"]]
            line = msp.add_lwpolyline(
                [(x1, y1), (x2, y2)],
                dxfattribs={"layer": "A-VANO", "const_width": float(host["thickness"])},
            )
            _tag(line, "openings", opening)
        for soffit in collections["soffits"].values():
            poly = [_pt(p) for p in soffit["polygon"]]
            line = msp.add_lwpolyline(poly, close=True, dxfattribs={"layer": "A-CENEFA"})
            _tag(line, "soffits", soffit)
        for equipment in collections["equipment"].values():
            w, d = float(equipment["footprint"]["w"]), float(equipment["footprint"]["d"])
            block = _equipment_block(drawing, w, d)
            insert: Any = msp.add_blockref(
                block,
                _pt(equipment["position"]),
                dxfattribs={"layer": "E-EQUIPO", "rotation": float(equipment["rotation"])},
            )
            insert.add_auto_attribs(
                {
                    "ETIQUETA": equipment["label"],
                    "CATALOGO": equipment.get("catalog_id", "PROVISIONAL"),
                }
            )
            _tag(insert, "equipment", equipment)
        for dimension in collections["dimensions"].values():
            p1 = resolve_ref(collections, dimension["from_ref"])
            p2 = resolve_ref(collections, dimension["to_ref"])
            builder = msp.add_aligned_dim(
                p1=p1,
                p2=p2,
                distance=float(dimension["offset"]),
                dxfattribs={"layer": "A-COTA"},
            )
            if "value_override" in dimension:
                builder.dimension.dxf.text = f"{float(dimension['value_override']):.0f}"
            builder.render()
            _tag(builder.dimension, "dimensions", dimension)
        for note in collections["notes"].values():
            text = msp.add_text(
                note["text"], dxfattribs={"layer": "A-TEXTO", "height": TEXT_HEIGHT_MM}
            )
            text.set_placement(_pt(note["position"]))
            _tag(text, "notes", note)

        drawing.saveas(path)


def _pt(value: dict[str, Any]) -> Point:
    return (float(value["x"]), float(value["y"]))


def _tag(entity: Any, collection: str, data: dict[str, Any]) -> None:
    kind = ENTITY_KIND[collection]
    entity.set_xdata(APPID, xdata_chunks(xdata_payload(kind, data)))
