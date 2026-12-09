"""Comparación por entidad entre lo que escribimos y lo que releemos con ezdxf (spike S1).

Para cada entidad esperada (ver plant_w04_spec.py) busca su handle en el DXF y compara:
tipo DXF, capa, vértices (LWPOLYLINE), texto (TEXT), medida (DIMENSION), bloque y
atributos (INSERT), área (recinto), y XDATA con la aplicación ARQUIAGENT (stable_id).
Además compara $INSUNITS y lista capas faltantes y entidades extra del espacio modelo.

Tolerancia: TOL_MM (mm) para coordenadas, medidas y áreas. Es explícita y fija.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field

from ezdxf.document import Drawing
from ezdxf.filemanagement import readfile

from plant_w04_spec import Expected

TOL_MM = 0.001  # 1 µm: tolerancia de coordenadas y medidas lineales (mm)
AREA_TOL_MM2 = 0.001  # tolerancia de área (mm²), explícita y separada de TOL_MM
XDATA_APP = "ARQUIAGENT"


@dataclass
class EntityResult:
    stable_id: str
    handle: str | None
    expected_type: str
    found_type: str | None = None
    expected_layer: str = ""
    found_layer: str | None = None
    xdata_stable_id: str | None = None
    diffs: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.diffs


@dataclass
class ComparisonReport:
    entities: list[EntityResult] = field(default_factory=list)
    global_diffs: list[str] = field(default_factory=list)
    missing_layers: list[str] = field(default_factory=list)
    extra_modelspace: list[str] = field(default_factory=list)
    insunits: int | None = None

    @property
    def geometry_diffs(self) -> list[str]:
        """Diferencias de contenido (todo menos XDATA), incluidas las entidades extra."""
        out = list(self.global_diffs)
        for ent in self.entities:
            out.extend(d for d in ent.diffs if not d.startswith("xdata"))
        out.extend(f"entidad extra en espacio modelo: {x}" for x in self.extra_modelspace)
        return out

    @property
    def xdata_diffs(self) -> list[str]:
        return [d for ent in self.entities for d in ent.diffs if d.startswith("xdata")]

    @property
    def all_diffs(self) -> list[str]:
        return self.geometry_diffs + self.xdata_diffs


def _close(a: float, b: float, tol: float = TOL_MM) -> bool:
    return abs(a - b) <= tol


def _points_equal(
    found: list[tuple[float, float]], expected: tuple[tuple[float, float], ...], tol: float
) -> str | None:
    if len(found) != len(expected):
        return (
            f"vértices {len(found)} != {len(expected)}: "
            f"encontrados {found} esperados {list(expected)}"
        )
    for i, ((fx, fy), (ex, ey)) in enumerate(zip(found, expected, strict=True)):
        if not (_close(fx, ex, tol) and _close(fy, ey, tol)):
            return f"vértice {i}: ({fx:.6f}, {fy:.6f}) != ({ex:.6f}, {ey:.6f}) mm"
    return None


def _shoelace(points: Iterable[tuple[float, float]]) -> float:
    pts = list(points)
    area = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1], strict=True):
        area += x1 * y2 - x2 * y1
    return abs(area) / 2.0


def dimension_from_defpoints(entity: object) -> float:
    """Longitud lineal desde defpoint2 (13) y defpoint3 (14), proyectada por el ángulo (50)."""
    dxf = entity.dxf  # type: ignore[attr-defined]
    p2 = dxf.get("defpoint2")
    p3 = dxf.get("defpoint3")
    if p2 is None or p3 is None:
        return 0.0
    theta = math.radians(float(dxf.get("angle", 0.0)))
    dx = float(p3[0]) - float(p2[0])
    dy = float(p3[1]) - float(p2[1])
    return abs(dx * math.cos(theta) + dy * math.sin(theta))


def _xdata_value(entity: object) -> str | None:
    """Devuelve el primer texto de XDATA de la aplicación ARQUIAGENT, si existe."""
    has = getattr(entity, "has_xdata", None)
    if has is None or not has(XDATA_APP):
        return None
    for code, value in entity.get_xdata(XDATA_APP):  # type: ignore[attr-defined]
        if code == 1000 and isinstance(value, str):
            return value
    return None


def _compare_entity(
    exp: Expected, entity: object | None, handle: str | None, tol: float
) -> EntityResult:
    res = EntityResult(
        stable_id=exp.stable_id, handle=handle, expected_type=exp.dxftype, expected_layer=exp.layer
    )
    if entity is None:
        res.diffs.append(f"{exp.stable_id}: entidad no encontrada (handle={handle!r})")
        return res
    dxf = entity.dxf  # type: ignore[attr-defined]
    res.found_type = str(entity.dxftype())  # type: ignore[attr-defined]
    res.found_layer = str(dxf.layer)
    res.xdata_stable_id = _xdata_value(entity)

    if res.found_type != exp.dxftype:
        res.diffs.append(f"{exp.stable_id}: tipo {res.found_type} != {exp.dxftype}")
    if res.found_layer != exp.layer:
        res.diffs.append(f"{exp.stable_id}: capa {res.found_layer} != {exp.layer}")

    if exp.dxftype == "LWPOLYLINE" and res.found_type == "LWPOLYLINE":
        found = [(float(p[0]), float(p[1])) for p in entity.get_points(format="xy")]  # type: ignore[attr-defined]
        err = _points_equal(found, exp.points, tol)
        if err:
            res.diffs.append(f"{exp.stable_id}: {err}")
        if exp.area_mm2 is not None:
            area = _shoelace(found)
            if not _close(area, exp.area_mm2, AREA_TOL_MM2):
                res.diffs.append(f"{exp.stable_id}: área {area:.3f} != {exp.area_mm2:.3f} mm2")
    if exp.dxftype == "TEXT" and res.found_type == "TEXT":
        if str(dxf.text) != exp.text:
            res.diffs.append(f"{exp.stable_id}: texto {dxf.text!r} != {exp.text!r}")
        ix, iy = float(dxf.insert.x), float(dxf.insert.y)
        ex, ey = exp.points[0]
        if not (_close(ix, ex, tol) and _close(iy, ey, tol)):
            res.diffs.append(f"{exp.stable_id}: punto de texto ({ix}, {iy}) != ({ex}, {ey})")
    if exp.dxftype == "DIMENSION" and res.found_type == "DIMENSION":
        # Medida calculada desde los puntos de definición 13/14 (no desde get_measurement()).
        from_points = dimension_from_defpoints(entity)
        stored = float(dxf.get("actual_measurement", 0.0))
        if exp.measurement_mm is not None and not _close(from_points, exp.measurement_mm, tol):
            res.diffs.append(
                f"{exp.stable_id}: medida desde puntos {from_points:.6f} != {exp.measurement_mm} mm"
            )
        if not _close(from_points, stored, tol):
            res.diffs.append(
                f"{exp.stable_id}: medida guardada {stored:.6f} "
                f"!= medida desde puntos {from_points:.6f}"
            )
    if exp.dxftype == "INSERT" and res.found_type == "INSERT":
        if str(dxf.name) != exp.block:
            res.diffs.append(f"{exp.stable_id}: bloque {dxf.name} != {exp.block}")
        ix, iy = float(dxf.insert.x), float(dxf.insert.y)
        ex, ey = exp.points[0]
        if not (_close(ix, ex, tol) and _close(iy, ey, tol)):
            res.diffs.append(f"{exp.stable_id}: punto de inserción ({ix}, {iy}) != ({ex}, {ey})")
        found_attribs = {str(a.dxf.tag): str(a.dxf.text) for a in entity.attribs}  # type: ignore[attr-defined]
        if found_attribs != exp.attribs:
            res.diffs.append(f"{exp.stable_id}: atributos {found_attribs} != {exp.attribs}")

    if res.xdata_stable_id != exp.stable_id:
        res.diffs.append(f"xdata {XDATA_APP}: {res.xdata_stable_id!r} != {exp.stable_id!r}")
    return res


def _check_block(doc: Drawing, name: str, required: Iterable[str]) -> list[str]:
    """Comprueba una definición de bloque. Cada token es `TIPO` o `TIPO:TAG` (atributo)."""
    if name not in doc.blocks:
        return [f"bloque faltante: {name}"]
    block = doc.blocks.get(name)
    out: list[str] = []
    for token in required:
        dxftype, _, tag = token.partition(":")
        matches = [
            e for e in block if e.dxftype() == dxftype and (not tag or str(e.dxf.tag) == tag)
        ]
        if not matches:
            out.append(f"bloque {name}: falta {token}")
    return out


def compare_document(
    expected: list[Expected],
    doc: Drawing,
    handles: Mapping[str, str | None],
    *,
    expected_layers: Iterable[str],
    expected_insunits: int,
    expected_blocks: Mapping[str, Iterable[str]] | None = None,
    tol: float = TOL_MM,
) -> ComparisonReport:
    """Compara la lista esperada contra un Drawing de ezdxf, por handle."""
    report = ComparisonReport()
    report.insunits = int(doc.header.get("$INSUNITS", 0))
    if report.insunits != expected_insunits:
        report.global_diffs.append(f"$INSUNITS {report.insunits} != {expected_insunits}")

    present_layers = {layer.dxf.name for layer in doc.layers}
    report.missing_layers = sorted(set(expected_layers) - present_layers)
    for name in report.missing_layers:
        report.global_diffs.append(f"capa faltante: {name}")
    for block_name, tokens in (expected_blocks or {}).items():
        report.global_diffs.extend(_check_block(doc, block_name, tokens))

    msp_by_handle = {str(e.dxf.handle): e for e in doc.modelspace()}
    matched: set[str] = set()
    for exp in expected:
        handle = handles.get(exp.stable_id)
        entity = msp_by_handle.get(handle) if handle else None
        if handle:
            matched.add(handle)
        report.entities.append(_compare_entity(exp, entity, handle, tol))

    for handle, ent in msp_by_handle.items():
        if handle not in matched:
            report.extra_modelspace.append(f"{ent.dxftype()} handle={handle} capa={ent.dxf.layer}")
    return report


def format_table(report: ComparisonReport) -> str:
    """Tabla en Markdown: una fila por entidad esperada."""
    lines = [
        "| stable_id | handle | tipo esperado | tipo leído | capa esperada | capa leída "
        "| XDATA | diferencias |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for e in report.entities:
        diffs = "; ".join(e.diffs) if e.diffs else "ninguna"
        lines.append(
            f"| {e.stable_id} | {e.handle or '-'} | {e.expected_type} | {e.found_type or '-'} | "
            f"{e.expected_layer} | {e.found_layer or '-'} | {e.xdata_stable_id or 'no'} | {diffs} |"
        )
    return "\n".join(lines)


def read_document(path: str) -> Drawing:
    """Lee un DXF con ezdxf. Solo DXF: ezdxf no lee DWG ni PDF."""
    return readfile(path)
