"""La cadena plano de CAD → modelo → IFC, de punta a punta, y que otro lector abra el archivo.

El plano es dibujado por nosotros (`cad_samples`). IfcOpenShell es opcional: aquí se instala con
`uv sync --all-extras`. Fuera de CI, lo que falte se omite con motivo; en CI es un fallo."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest

from tests.cad_samples import SAMPLES

REPO = Path(__file__).resolve().parents[3]
CLI = REPO / "packages" / "scene-core" / "scripts" / "ifc-cli.ts"


def _missing() -> str | None:
    try:
        import ifcopenshell  # noqa: F401
    except ImportError:
        return "IfcOpenShell no instalado: uv sync --all-extras"
    if shutil.which("node") is None:
        return "Node no instalado"
    if not (REPO / "packages" / "scene-core" / "node_modules" / "web-ifc").exists():
        return "falta web-ifc: pnpm install --frozen-lockfile"
    return None


@pytest.fixture(autouse=True)
def ready() -> None:
    reason = _missing()
    if reason and os.environ.get("CI") == "true":
        pytest.fail(reason)
    if reason:
        pytest.skip(reason)


def node(*args: str, stdin: str = "") -> Any:
    run = subprocess.run(
        ["node", "--experimental-strip-types", str(CLI), *args],
        input=stdin,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout.strip().splitlines()[-1])


def area(outline: list[list[float]]) -> float:
    pairs = zip(outline, [*outline[1:], outline[0]], strict=True)
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in pairs)) / 2


def check_walls(job: dict[str, Any], seen: dict[str, Any]) -> None:
    """web-ifc arma cada muro y le resta sus vanos: el volumen tiene que ser el del plano."""
    from cad_worker.ifc_export import global_id

    for item in (i for i in job["items"] if i["ifcClass"] == "IfcWall"):
        wall = item["wall"]
        if "elevation" in wall:
            expected = area(wall["elevation"]) * wall["thickness"]
        else:
            expected = area(wall["outline"]) * (wall["z1"] - wall["z0"])
        for hole in wall["openings"]:
            expected -= (hole["s1"] - hole["s0"]) * (hole["z1"] - hole["z0"]) * wall["thickness"]
        got = seen["volumes"][global_id("prueba", item["id"])]
        assert got == pytest.approx(expected / 1e9, rel=1e-3), item["id"]


def test_from_a_cad_plan_to_an_ifc_another_reader_opens(tmp_path: Path) -> None:
    from cad_worker.ifc_export import export
    from cad_worker.plan_import.read import answer

    sample = next(s for s in SAMPLES if s.name == "cocina_l")
    drawing = tmp_path / "plano.dxf"
    sample.write_dxf(drawing)
    read = answer({"path": str(drawing), "kind": "dxf"})
    assert read["status"] == "ready"

    job = node("job", stdin=json.dumps({"ops": read["ops"]}))
    file = tmp_path / "plano.ifc"
    file.write_bytes(export(job))  # export() falla si el esquema IFC4 no lo acepta

    seen = node("read", str(file))
    wanted: dict[str, int] = {}
    for item in job["items"]:
        wanted[item["ifcClass"]] = wanted.get(item["ifcClass"], 0) + 1
    wanted["IfcSpace"] = len(job["spaces"])
    assert wanted["IfcWall"] >= 4 and wanted["IfcSpace"] >= 1
    walls = [item for item in job["items"] if item["ifcClass"] == "IfcWall"]
    holes = [hole for item in walls for hole in item["wall"]["openings"]]
    if holes:
        wanted["IfcOpeningElement"] = len(holes)
    assert {name: n for name, n in seen["count"].items() if n} == wanted
    assert seen["triangles"] > 0

    check_walls(job, seen)


def test_the_same_plan_keeps_its_ids_and_marks_what_is_assumed() -> None:
    import ifcopenshell.util.element
    from cad_worker.ifc_export import build, global_id

    props = {"IdArquiAgent": "e1", "Provisional": True, "Origen": "default", "Certeza": "assumed"}
    triangle = {"points": [[0, 0, 0], [100, 0, 0], [0, 100, 0]], "triangles": [[0, 1, 2]]}
    job = {
        "planId": "p",
        "title": {"company": "PRUEBA", "name": "Prueba", "version": 2},
        "spaces": [],
        "items": [
            {
                "id": "e1",
                "ifcClass": "IfcBuildingElementProxy",
                "name": "Mesón",
                "meshes": [triangle],
                "props": props,
            }
        ],
    }
    models = [build(job), build(job)]  # las piezas no viven sin su archivo
    first, again = (model.by_type("IfcBuildingElementProxy")[0] for model in models)
    assert first.GlobalId == again.GlobalId == global_id("p", "e1")
    assert global_id("otro", "e1") != first.GlobalId
    saved = ifcopenshell.util.element.get_pset(first, "ArquiAgent")
    assert {key: saved[key] for key in props} == props


def test_walls_doors_and_windows_are_elements_also_under_a_gable(tmp_path: Path) -> None:
    import ifcopenshell
    import ifcopenshell.geom
    from cad_worker.ifc_export import export, global_id

    corners = [(0, 0), (4000, 0), (4000, 3000), (0, 3000)]
    ops: list[dict[str, Any]] = [
        {
            "op": "wall.add",
            "id": f"w{n + 1}",
            "a": {"x": a[0], "y": a[1]},
            "b": {"x": b[0], "y": b[1]},
            "thickness": 150,
            "kind": "existing",
        }
        for n, (a, b) in enumerate(zip(corners, [*corners[1:], corners[0]], strict=True))
    ]
    gable = [{"u": 0, "h": 2400}, {"u": 2000, "h": 3200}, {"u": 4000, "h": 2400}]
    ops += [
        {"op": "space.add", "id": "r1", "name": "Cocina", "anchor": {"x": 2000, "y": 1500}},
        {
            "op": "ceiling.add",
            "space_id": "r1",
            "shape": {"kind": "profile", "origin": {"x": 0, "y": 0}, "dir_deg": 0, "points": gable},
        },
        {
            "op": "opening.add",
            "id": "p1",
            "wall_id": "w1",
            "offset": 500,
            "width": 900,
            "type": "door",
        },
        {
            "op": "opening.add",
            "id": "v1",
            "wall_id": "w2",
            "offset": 800,
            "width": 1200,
            "type": "window",
        },
    ]
    job = node("job", stdin=json.dumps({"ops": ops}))
    file = tmp_path / "plano.ifc"
    file.write_bytes(export(job))
    check_walls(job, node("read", str(file)))

    walls = {item["id"]: item["wall"] for item in job["items"] if "wall" in item}
    # Los muros de 4 m siguen las dos aguas; los de los extremos quedan bajos y planos.
    assert max(z for _, z in walls["w1"]["elevation"]) == pytest.approx(3200, abs=1)

    model = ifcopenshell.open(str(file))
    # Cada muro queda donde lo pone el plano (y hacia atrás) y sube hasta su punto más alto.
    settings = ifcopenshell.geom.settings()  # type: ignore[no-untyped-call]
    settings.set("use-world-coords", True)
    for made in model.by_type("IfcWall"):
        wall = next(w for key, w in walls.items() if global_id("prueba", key) == made.GlobalId)
        built: Any = ifcopenshell.geom.create_shape(settings, made)  # type: ignore[arg-type]
        flat = built.geometry.verts  # en metros
        xs, ys, zs = flat[0::3], flat[1::3], flat[2::3]
        top = max(z for _, z in wall["elevation"]) if "elevation" in wall else wall["z1"]
        for got, values in (
            (xs, [x for x, _ in wall["outline"]]),
            (ys, [y for _, y in wall["outline"]]),
        ):
            # Con dos aguas los extremos son rectos: pueden no llegar a la punta del inglete.
            slack = wall["thickness"] + 1
            assert min(got) * 1000 == pytest.approx(min(values), abs=slack)
            assert max(got) * 1000 == pytest.approx(max(values), abs=slack)
        assert max(zs) * 1000 == pytest.approx(top, abs=1)

    assert len(model.by_type("IfcRelVoidsElement")) == 2
    fills = {rel.RelatedBuildingElement.is_a(): rel for rel in model.by_type("IfcRelFillsElement")}
    assert set(fills) == {"IfcDoor", "IfcWindow"}
    door = fills["IfcDoor"].RelatedBuildingElement
    assert door.OverallWidth == pytest.approx(900)
    for wall in model.by_type("IfcWall"):
        assert {r.RepresentationIdentifier for r in wall.Representation.Representations} == {
            "Axis",
            "Body",
        }
        layers = wall.HasAssociations[0].RelatingMaterial.ForLayerSet.MaterialLayers
        assert layers[0].LayerThickness == 150


def test_a_wall_with_a_drain_still_exports(tmp_path: Path) -> None:
    from cad_worker.ifc_export import export

    drain = {
        "kind": "box",
        "x": {"at": "center", "size": 100},
        "y": {"at": "center", "size": 100},
        "z": {"at": "start", "gap": 300, "size": 100},
    }
    ops = [
        {
            "op": "wall.add",
            "id": "w1",
            "a": {"x": 0, "y": 0},
            "b": {"x": 4000, "y": 0},
            "thickness": 150,
            "kind": "existing",
        },
        {
            "op": "wall.set",
            "id": "w1",
            "patch": {"component": {"parts": {"drain": {"shape": drain}}}},
        },
    ]
    job = node("job", stdin=json.dumps({"ops": ops}))
    assert {"w1", "w1:extras"} <= {item["id"] for item in job["items"]}
    export(job)  # un GlobalId repetido no pasa el esquema
