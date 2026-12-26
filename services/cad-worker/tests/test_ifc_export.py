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
    assert {name: n for name, n in seen["count"].items() if n} == wanted
    assert seen["triangles"] > 0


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
