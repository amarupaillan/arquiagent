"""Contrato del importador de PDF (W31) con `packages/ops-schema` y `packages/plan-core`.

Dos comprobaciones versionadas sobre la propuesta vectorial de la cocina sintética:
1. Cada operación valida con el modelo Pydantic generado desde el JSON Schema de ops-schema.
2. Las mismas operaciones pasan el esquema zod y se aplican sobre el núcleo de planos (TS), con un
   script Node que se ejecuta como proceso aparte (`contract/apply_ops.mts`).

La segunda necesita Node ≥ 22.6 (flag `--experimental-strip-types`) y `pnpm install` hecho. Sin eso
se omite con motivo. Son datos sintéticos: prueban el contrato, no la precisión (ver README)."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from cad_worker.pdf_import import import_pdf

from tests.pdf_fixtures import kitchen_plan, write_vector_pdf

REPO = Path(__file__).resolve().parents[3]
APPLY_SCRIPT = Path(__file__).parent / "contract" / "apply_ops.mts"
PLAN_CORE_DEPS = REPO / "packages" / "plan-core" / "node_modules"


def _kitchen_ops(tmp_path: Path) -> list[dict[str, Any]]:
    plan, _ = kitchen_plan()
    doc = import_pdf(write_vector_pdf(tmp_path / "contrato.pdf", plan)).document
    ops: list[dict[str, Any]] = doc["ops"]
    assert ops, "la propuesta de la cocina no puede estar vacía"
    return ops


def test_every_proposed_op_validates_against_ops_schema(tmp_path: Path) -> None:
    op_schema = pytest.importorskip("arquiagent_ops", reason="paquete arquiagent_ops no instalado")
    adapter = op_schema.OP_ADAPTER
    for op in _kitchen_ops(tmp_path):
        adapter.validate_python(op)


def test_schema_rejects_a_wall_thinner_than_the_limit(tmp_path: Path) -> None:
    """Control negativo: el esquema sí rechaza lo que fuera de límites (10–1000 mm)."""
    op_schema = pytest.importorskip("arquiagent_ops", reason="paquete arquiagent_ops no instalado")
    bad = {"op": "wall.add", "a": {"x": 0, "y": 0}, "b": {"x": 1000, "y": 0}, "thickness": 5}
    with pytest.raises(op_schema.ValidationError):
        op_schema.OP_ADAPTER.validate_python(bad)


def _node_major() -> int | None:
    node = shutil.which("node")
    if node is None:
        return None
    out = subprocess.run([node, "--version"], capture_output=True, text=True, check=False)
    try:
        return int(out.stdout.strip().lstrip("v").split(".")[0])
    except ValueError:
        return None


@pytest.mark.skipif(_node_major() is None, reason="Node no instalado: se omite la aplicación TS")
def test_proposal_applies_to_plan_core(tmp_path: Path) -> None:
    major = _node_major()
    assert major is not None
    if major < 22:
        pytest.skip(f"Node {major} sin --experimental-strip-types (se necesita ≥ 22.6)")
    if not PLAN_CORE_DEPS.is_dir():
        pytest.skip("packages/plan-core sin node_modules: ejecutar `pnpm install` antes")
    ops = _kitchen_ops(tmp_path)
    node = shutil.which("node")
    assert node is not None
    run = subprocess.run(
        [node, "--experimental-strip-types", str(APPLY_SCRIPT)],
        input=json.dumps(ops),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert run.returncode == 0, run.stderr[-2000:]
    summary = json.loads(run.stdout.strip().splitlines()[-1])
    assert summary == {"ok": True, "walls": 5, "openings": 1}, summary
