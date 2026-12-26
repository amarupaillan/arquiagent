"""Escribe el archivo IFC (BIM) de una versión del plano: `python -I -m cad_worker.ifc_export`.

Por la entrada llega lo que arma `scene-core/ifc.ts` (mallas en mm, z hacia arriba, y sus
propiedades) y por la salida sale el archivo. Aquí no se calcula geometría: solo se escribe.
IfcOpenShell es opcional (`uv run --extra ifc`): pesa y solo lo usa esta exportación.
Ver docs/partes/bim-ifc.md.
"""

from __future__ import annotations

import json
import sys
import uuid
from typing import Any

import ifcopenshell
import ifcopenshell.api
import ifcopenshell.guid
import ifcopenshell.validate

MAX_REQUEST_BYTES = 40 * 1024 * 1024
NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, "https://arquiagent/ifc")
PROPERTIES = "ArquiAgent"


def global_id(plan_id: str, key: str) -> str:
    """El mismo para la misma pieza del mismo plano, en cada exportación."""
    return str(ifcopenshell.guid.compress(uuid.uuid5(NAMESPACE, f"{plan_id}/{key}").hex))


def build(job: dict[str, Any]) -> Any:
    plan_id = str(job["planId"])
    title = job["title"]
    model = ifcopenshell.file(schema="IFC4")
    run = ifcopenshell.api.run

    def create(ifc_class: str, key: str, name: str) -> Any:
        made = run("root.create_entity", model, ifc_class=ifc_class, name=name)
        made.GlobalId = global_id(plan_id, key)
        return made

    project = create("IfcProject", "project", str(title["name"]))
    project.Description = f"Versión {title['version']}. Borrador. {title['company']}".strip()
    millimetres = run("unit.add_si_unit", model, unit_type="LENGTHUNIT", prefix="MILLI")
    run("unit.assign_unit", model, units=[millimetres])
    context = run("context.add_context", model, context_type="Model")
    body = run(
        "context.add_context",
        model,
        context_type="Model",
        context_identifier="Body",
        target_view="MODEL_VIEW",
        parent=context,
    )

    site = create("IfcSite", "site", "Terreno")
    building = create("IfcBuilding", "building", str(title["name"]))
    storey = create("IfcBuildingStorey", "storey", "Piso 1")
    for parent, child in ((project, site), (site, building), (building, storey)):
        run("aggregate.assign_object", model, products=[child], relating_object=parent)

    def shape(product: Any, kind: str, items: list[Any]) -> None:
        representation = model.createIfcShapeRepresentation(body, "Body", kind, items)
        run("geometry.assign_representation", model, product=product, representation=representation)
        run("geometry.edit_object_placement", model, product=product)

    for space in job["spaces"]:
        made = create("IfcSpace", f"{space['id']}:space", str(space["name"]))
        corners = [(float(x), float(y)) for x, y in space["footprint"]]
        outline = model.createIfcPolyline(
            [model.createIfcCartesianPoint(p) for p in [*corners, corners[0]]]
        )
        profile = model.createIfcArbitraryClosedProfileDef("AREA", None, outline)
        base = model.createIfcAxis2Placement3D(
            model.createIfcCartesianPoint((0.0, 0.0, float(space["floor_z"]))), None, None
        )
        up = model.createIfcDirection((0.0, 0.0, 1.0))
        prism = model.createIfcExtrudedAreaSolid(profile, base, up, float(space["height"]))
        shape(made, "SweptSolid", [prism])
        run("aggregate.assign_object", model, products=[made], relating_object=storey)

    placed = []
    for item in job["items"]:
        made = create(str(item["ifcClass"]), str(item["id"]), str(item["name"]))
        if item["ifcClass"] == "IfcCovering":
            made.PredefinedType = "CEILING"
        faces = []
        for mesh in item["meshes"]:
            points = model.createIfcCartesianPointList3D(
                [[float(v) for v in point] for point in mesh["points"]]
            )
            triangles = [[int(i) + 1 for i in triangle] for triangle in mesh["triangles"]]
            faces.append(model.createIfcTriangulatedFaceSet(points, None, True, triangles, None))
        if faces:
            shape(made, "Tessellation", faces)
        pset = run("pset.add_pset", model, product=made, name=PROPERTIES)
        run("pset.edit_pset", model, pset=pset, properties=dict(item["props"]))
        placed.append(made)
    if placed:
        run("spatial.assign_container", model, products=placed, relating_structure=storey)
    return model


def problems(model: Any) -> list[str]:
    """Lo que el esquema IFC4 no acepta."""
    log = ifcopenshell.validate.json_logger()  # type: ignore[no-untyped-call]
    ifcopenshell.validate.validate(model, log)
    return [str(found.get("message", found)) for found in log.statements]


def export(job: dict[str, Any]) -> bytes:
    model = build(job)
    found = problems(model)
    if found:
        raise ValueError(f"el IFC no cumple el esquema: {found[0][:300]}")
    return str(model.to_string()).encode("utf-8")


def main() -> int:
    raw = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    if len(raw) > MAX_REQUEST_BYTES:
        print("pedido demasiado largo", file=sys.stderr)
        return 2
    sys.stdout.buffer.write(export(json.loads(raw)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
