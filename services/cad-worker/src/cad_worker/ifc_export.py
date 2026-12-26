"""Escribe el archivo IFC (BIM) de una versión del plano: `python -I -m cad_worker.ifc_export`.

Por la entrada llega lo que arma `scene-core/ifc.ts` (en mm, z hacia arriba: muros con su eje y sus
vanos, losas extruidas, mallas para el resto, y sus propiedades) y por la salida sale el archivo.
La geometría viene calculada: aquí solo se escribe.
IfcOpenShell es opcional (`uv run --extra ifc`): pesa y solo lo usa esta exportación.
Ver docs/partes/bim-ifc.md.
"""

from __future__ import annotations

import json
import math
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

    axis = run(
        "context.add_context",
        model,
        context_type="Model",
        context_identifier="Axis",
        target_view="GRAPH_VIEW",
        parent=context,
    )

    def shape(product: Any, kind: str, items: list[Any]) -> None:
        representation = model.createIfcShapeRepresentation(body, "Body", kind, items)
        run("geometry.assign_representation", model, product=product, representation=representation)
        run("geometry.edit_object_placement", model, product=product)

    def point(*at: float) -> Any:
        return model.createIfcCartesianPoint([float(v) for v in at])

    def direction(*to: float) -> Any:
        return model.createIfcDirection([float(v) for v in to])

    def placement(at: tuple[float, float, float], x: tuple[float, float, float]) -> Any:
        return model.createIfcAxis2Placement3D(point(*at), direction(0, 0, 1), direction(*x))

    def extrusion(outline: list[tuple[float, float]], base: Any, depth: float) -> Any:
        ring = model.createIfcPolyline([point(*p) for p in [*outline, outline[0]]])
        profile = model.createIfcArbitraryClosedProfileDef("AREA", None, ring)
        return model.createIfcExtrudedAreaSolid(profile, base, direction(0, 0, 1), float(depth))

    def relation(ifc_class: str, key: str, *attributes: Any) -> None:
        model.create_entity(ifc_class, global_id(plan_id, key), None, None, None, *attributes)

    materials: dict[str, Any] = {}
    fillers: dict[str, tuple[Any, float, float]] = {}

    def add_wall(made: Any, key: str, wall: dict[str, Any]) -> None:
        """Eje y sección en coordenadas del muro: parte en `a` y su x va hacia `b`."""
        (ax, ay), (bx, by) = wall["a"], wall["b"]
        length = math.hypot(bx - ax, by - ay)
        dx, dy = (bx - ax) / length, (by - ay) / length
        thickness, z0 = float(wall["thickness"]), float(wall["z0"])
        made.ObjectPlacement = model.createIfcLocalPlacement(
            None, placement((ax, ay, z0), (dx, dy, 0))
        )

        def local(x: float, y: float) -> tuple[float, float]:
            return ((x - ax) * dx + (y - ay) * dy, (y - ay) * dx - (x - ax) * dy)

        if "elevation" in wall:
            # La vista de lado, parada sobre una cara, se extruye a través del espesor.
            side = model.createIfcAxis2Placement3D(
                point(0, thickness / 2, 0), direction(0, -1, 0), direction(1, 0, 0)
            )
            solid = extrusion([(s, z - z0) for s, z in wall["elevation"]], side, thickness)
        else:
            solid = extrusion(
                [local(*p) for p in wall["outline"]],
                placement((0, 0, 0), (1, 0, 0)),
                wall["z1"] - z0,
            )
        line = model.createIfcPolyline([point(0, 0), point(length, 0)])
        for context_of, name, kind, items in (
            (axis, "Axis", "Curve2D", [line]),
            (body, "Body", "SweptSolid", [solid]),
        ):
            representation = model.createIfcShapeRepresentation(context_of, name, kind, items)
            run(
                "geometry.assign_representation",
                model,
                product=made,
                representation=representation,
            )

        # La capa con su espesor es lo que hace que un programa BIM lo reconozca como muro.
        name = str(wall["material"])
        if name not in materials:
            materials[name] = model.createIfcMaterial(name)
        layer = model.createIfcMaterialLayer(materials[name], thickness)
        usage = model.createIfcMaterialLayerSetUsage(
            model.createIfcMaterialLayerSet([layer]), "AXIS2", "POSITIVE", -thickness / 2
        )
        relation("IfcRelAssociatesMaterial", f"{key}:material", [made], usage)

        seen: dict[str, int] = {}
        for hole in wall["openings"]:
            opening_id = str(hole["id"])
            seen[opening_id] = seen.get(opening_id, 0) + 1
            suffix = "" if seen[opening_id] == 1 else f":{seen[opening_id]}"
            void = create("IfcOpeningElement", f"{opening_id}:void{suffix}", "Vano")
            void.PredefinedType = "OPENING"
            void.ObjectPlacement = model.createIfcLocalPlacement(
                made.ObjectPlacement, placement((0, 0, 0), (1, 0, 0))
            )
            s0, s1 = float(hole["s0"]), float(hole["s1"])
            half = thickness / 2
            box = extrusion(
                [(s0, -half), (s1, -half), (s1, half), (s0, half)],
                placement((0, 0, hole["z0"] - z0), (1, 0, 0)),
                hole["z1"] - hole["z0"],
            )
            representation = model.createIfcShapeRepresentation(body, "Body", "SweptSolid", [box])
            run(
                "geometry.assign_representation",
                model,
                product=void,
                representation=representation,
            )
            relation("IfcRelVoidsElement", f"{opening_id}:voids{suffix}", made, void)
            fillers.setdefault(opening_id, (void, s1 - s0, hole["z1"] - hole["z0"]))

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
    item_ids: dict[str, str] = {}
    for item in job["items"]:
        made = create(str(item["ifcClass"]), str(item["id"]), str(item["name"]))
        if item["ifcClass"] == "IfcCovering":
            made.PredefinedType = "CEILING"
        if "wall" in item:
            add_wall(made, str(item["id"]), item["wall"])
        if item.get("prisms"):
            shape(
                made,
                "SweptSolid",
                [
                    extrusion(
                        [(x, y) for x, y in prism["outline"]],
                        placement((0, 0, prism["z0"]), (1, 0, 0)),
                        prism["z1"] - prism["z0"],
                    )
                    for prism in item["prisms"]
                ],
            )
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
        item_ids[made.GlobalId] = str(item["id"])
    # Cada puerta y ventana queda puesta en su vano.
    for made in placed:
        found = item_ids.get(made.GlobalId)
        if found in fillers and made.is_a() in ("IfcDoor", "IfcWindow"):
            void, width, height = fillers[found]
            made.OverallWidth, made.OverallHeight = float(width), float(height)
            relation("IfcRelFillsElement", f"{found}:fills", void, made)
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
