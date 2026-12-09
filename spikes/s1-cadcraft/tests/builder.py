"""Construye en memoria, con ezdxf, un documento que coincide con la lista esperada.

Sirve para probar compare.py sin CADCraft ni red: después se perturba un campo y se
comprueba que el comparador lo reporta con el stable_id correcto.
"""

from __future__ import annotations

from collections.abc import Iterable

import ezdxf
from ezdxf.document import Drawing

from plant_w04_spec import ATTR_TAG, EQUIPMENT_BLOCK, LAYERS, Expected

XDATA_APP = "ARQUIAGENT"


def build_matching_document(
    expected: Iterable[Expected],
    *,
    with_xdata: bool = True,
    insunits: int = 4,
) -> tuple[Drawing, dict[str, str | None]]:
    """Devuelve (documento, mapa stable_id->handle) con las entidades esperadas."""
    doc = ezdxf.new("R2018")
    doc.units = ezdxf.units.MM if insunits == 4 else ezdxf.units.M
    for name in LAYERS:
        doc.layers.add(name)
    if with_xdata:
        doc.appids.new(XDATA_APP)

    block = doc.blocks.new(EQUIPMENT_BLOCK)
    block.add_lwpolyline([(0, 0), (600, 0), (600, 600), (0, 600)], close=True)
    block.add_attdef(ATTR_TAG, insert=(300, 300), dxfattribs={"height": 60})

    msp = doc.modelspace()
    handles: dict[str, str | None] = {}
    for exp in expected:
        entity = _add(msp, exp)
        if with_xdata:
            entity.set_xdata(XDATA_APP, [(1000, exp.stable_id)])
        handles[exp.stable_id] = str(entity.dxf.handle)
    return doc, handles


def _add(msp: object, exp: Expected) -> object:
    attribs = {"layer": exp.layer}
    if exp.dxftype == "LWPOLYLINE":
        return msp.add_lwpolyline(list(exp.points), close=True, dxfattribs=attribs)  # type: ignore[attr-defined]
    if exp.dxftype == "TEXT":
        text = msp.add_text(exp.text or "", dxfattribs={**attribs, "height": 150})  # type: ignore[attr-defined]
        text.dxf.insert = (exp.points[0][0], exp.points[0][1], 0)
        return text
    if exp.dxftype == "DIMENSION":
        builder = msp.add_linear_dim(  # type: ignore[attr-defined]
            base=(0, -400), p1=(0, 0), p2=(exp.measurement_mm or 0.0, 0), dimstyle="EZDXF"
        )
        builder.render()
        entity = builder.dimension
        entity.dxf.layer = exp.layer
        entity.dxf.actual_measurement = exp.measurement_mm or 0.0
        return entity
    if exp.dxftype == "INSERT":
        ref = msp.add_blockref(  # type: ignore[attr-defined]
            EQUIPMENT_BLOCK, insert=(exp.points[0][0], exp.points[0][1]), dxfattribs=attribs
        )
        ref.add_auto_attribs(exp.attribs)
        return ref
    raise ValueError(f"tipo no soportado en el constructor: {exp.dxftype}")
