"""Lectura de un DWG: `ezdwg` (MIT) lo pasa a DXF y sigue el mismo camino.

- `ezdwg` no copia las unidades al DXF (siempre deja metros): se leen del DWG aparte.
- Las cotas las deja como bloques sueltos `*D1`: se vuelven a armar como cotas, porque de ellas sale
  la comprobación de escala. El bloque trae el texto tal como se ve.
- Lo que no alcanza a convertir se le dice a la persona."""

from __future__ import annotations

import math
import os
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

from cad_worker.plan_import.dxf_source import MAX_FILE_BYTES, open_dxf, read_document
from cad_worker.plan_import.model import Drawing, Refused

BROKEN = "No pude abrir ese DWG. Ábralo en su CAD y guárdelo como DXF o expórtelo a PDF."
# Lo que no es dibujo de una planta no se echa de menos.
NOT_DRAWN = frozenset(
    {
        "VIEWPORT",
        "ATTDEF",
        "ATTRIB",
        "POINT",
        "RAY",
        "XLINE",
        "IMAGE",
        "OLE2FRAME",
        "WIPEOUT",
        "LIGHT",
    }
)

DIM_TYPES = {"LINEAR": 0, "ALIGNED": 1, "DIAMETER": 3, "RADIUS": 4}  # el resto no mide un largo


def read_dwg(path: Path) -> Drawing:
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Refused("Ese archivo pesa más de 50 MB. Exporte solo la planta.")
    # Los archivos intermedios van junto al original: quien lo puso ahí borra la carpeta entera,
    # aunque a este proceso lo corten a la mitad.
    os.environ["TMPDIR"] = tempfile.tempdir = str(path.parent)
    import ezdwg

    converted = path.with_name(f"{path.stem}.convertido.dxf")
    try:
        doc = ezdwg.read(str(path))
        try:
            units = int(doc.insunits or 0)
        except (ValueError, KeyError):  # R14 y algunos programas no las guardan
            units = 0
        done = ezdwg.to_dxf(doc, str(converted), modelspace_only=True, explode_dimensions=False)
        plan = open_dxf(converted)
        plan.header["$INSUNITS"] = units
        _rebuild_dims(doc, plan)
        drawing = read_document(plan)
    except MemoryError:
        raise
    except Exception as exc:  # `ezdwg` no documenta qué lanza con un archivo dañado
        raise Refused(BROKEN) from exc
    finally:
        converted.unlink(missing_ok=True)
    lost = Counter({**done.skipped_by_type, **done.unqueried_by_type})
    missing = sum(count for kind, count in lost.items() if kind not in NOT_DRAWN)
    if missing:
        drawing.notes.append(
            f"No pude convertir {missing} objetos de ese DWG. Si falta algo, guárdelo como DXF."
        )
    return drawing


def _rebuild_dims(source: Any, plan: Any) -> None:
    space = plan.modelspace()
    for entity in list(space.query("DIMENSION INSERT")):
        if entity.dxftype() == "DIMENSION" or str(entity.dxf.name).upper().startswith("*D"):
            space.delete_entity(entity)
    layers = {layer.handle: layer.name for layer in source.layers}
    for dim in source.modelspace().query("DIMENSION"):
        layer = layers.get(dim.dxf.get("layer_handle"), "0")
        block = str(dim.dxf.get("anonymous_block_name") or "")
        drawn = block in plan.blocks
        attribs = {
            "layer": layer,
            "dimtype": DIM_TYPES.get(str(dim.dxf.get("dimtype")), 6) | 32,
            "text": str(dim.dxf.get("text") or ""),
            "angle": float(dim.dxf.get("angle") or 0.0),
        }
        if drawn:
            attribs["geometry"] = block
        points = {
            name: (float(p[0]), float(p[1]), 0.0)
            for name in ("defpoint", "defpoint2", "defpoint3", "text_midpoint")
            if (p := dim.dxf.get(name)) is not None
        }
        if not _is_right(dim):
            line = _drawn_line(plan.blocks[block], dim) if drawn else None
            if line is None:
                continue
            attribs["dimtype"] = DIM_TYPES["ALIGNED"] | 32
            points |= {"defpoint": line[0], "defpoint2": line[0], "defpoint3": line[1]}
        space.new_entity("DIMENSION", attribs | points)


def _drawn_line(block: Any, dim: Any) -> tuple[Any, Any] | None:
    """La línea de cota dibujada: la que mide lo que dice la cota."""
    known = float(dim.dxf["actual_measurement"])
    for line in block.query("LINE"):
        a, b = line.dxf.start, line.dxf.end
        if math.isclose(a.distance(b), known, rel_tol=2e-3):
            return (a.x, a.y, 0.0), (b.x, b.y, 0.0)
    return None


def _is_right(dim: Any) -> bool:
    """Con coordenadas de terreno (UTM), `ezdwg` equivoca los puntos de la cota, no su medida."""
    known = float(dim.dxf.get("actual_measurement") or 0.0)
    a, b = dim.dxf.get("defpoint2"), dim.dxf.get("defpoint3")
    if dim.dxf.get("dimtype") not in ("LINEAR", "ALIGNED") or known <= 0 or not a or not b:
        return True
    dx, dy = b[0] - a[0], b[1] - a[1]
    turn = math.radians(float(dim.dxf.get("angle") or 0.0))
    flat = dim.dxf["dimtype"] == "LINEAR"
    found = abs(dx * math.cos(turn) + dy * math.sin(turn)) if flat else math.hypot(dx, dy)
    return math.isclose(found, known, rel_tol=1e-3, abs_tol=1e-6)
