"""Lectura con ezdxf de un DXF generado en memoria (sin CADCraft ni red)."""

from __future__ import annotations

from pathlib import Path

import ezdxf
from builder import XDATA_APP, build_matching_document

from plant_w04_spec import build_plant


def test_ezdxf_pin_is_1_4_5() -> None:
    assert ezdxf.__version__ == "1.4.5"


def test_dxf_roundtrip_keeps_units_layers_and_xdata(tmp_path: Path) -> None:
    _, expected = build_plant()
    doc, _ = build_matching_document(expected)
    path = tmp_path / "memoria.dxf"
    doc.saveas(str(path))

    back = ezdxf.readfile(str(path))
    assert int(back.header["$INSUNITS"]) == 4
    assert {"A-MURO", "A-VANO", "E-EQUIPO", "A-COTA"} <= {layer.dxf.name for layer in back.layers}
    stamped = [e for e in back.modelspace() if e.has_xdata(XDATA_APP)]
    assert len(stamped) == 17
