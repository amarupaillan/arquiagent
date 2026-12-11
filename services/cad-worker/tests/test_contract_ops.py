"""Contrato del importador de PDF (W31) con `packages/ops-schema` y `packages/plan-core`.

1. Cada operación de la propuesta valida con el modelo Pydantic generado desde el JSON Schema de
   ops-schema (con control negativo).
2. Las mismas operaciones pasan el esquema zod y se aplican sobre el núcleo de planos (TS), en un
   proceso Node aparte (`packages/plan-core/bin/plan-core-cli.mts apply`), con control negativo.
3. El documento que devuelve `apply` pasa `validate` del mismo CLI (D38, puente que usará W17).

La parte 2 necesita Node ≥ 22.6 (`--experimental-strip-types`) y `pnpm install`. Fuera de CI se
omite con motivo. En CI (`CI=true`, variable que pone GitHub Actions) la omisión es un fallo: la
prueba de integración es obligatoria allí.

Son datos sintéticos: prueban el contrato, no la precisión (ver README)."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from arquiagent_ops import OP_ADAPTER, ValidationError
from cad_worker.pdf_import import import_pdf

from tests.pdf_fixtures import kitchen_plan, write_vector_pdf

REPO = Path(__file__).resolve().parents[3]
CLI_SCRIPT = REPO / "packages" / "plan-core" / "bin" / "plan-core-cli.mts"
PLAN_CORE_DEPS = REPO / "packages" / "plan-core" / "node_modules"
NODE_MIN_MAJOR, NODE_MIN_MINOR = 22, 6


def _skip_or_fail(reason: str) -> None:
    """Fuera de CI, omitir con motivo. En CI, fallar: la prueba de integración es obligatoria."""
    if os.environ.get("CI") == "true":
        pytest.fail(f"prueba de integración obligatoria en CI, no ejecutable: {reason}")
    pytest.skip(reason)


def _kitchen_ops(tmp_path: Path) -> list[dict[str, Any]]:
    plan, _ = kitchen_plan()
    doc = import_pdf(write_vector_pdf(tmp_path / "contrato.pdf", plan)).document
    ops: list[dict[str, Any]] = doc["ops"]
    assert ops, "la propuesta de la cocina no puede estar vacía"
    return ops


def test_every_proposed_op_validates_against_ops_schema(tmp_path: Path) -> None:
    for op in _kitchen_ops(tmp_path):
        OP_ADAPTER.validate_python(op)


def test_schema_rejects_a_wall_thinner_than_the_limit() -> None:
    """Control negativo: el esquema rechaza un muro fuera de límites (10–1000 mm)."""
    bad = {"op": "wall.add", "a": {"x": 0, "y": 0}, "b": {"x": 1000, "y": 0}, "thickness": 5}
    with pytest.raises(ValidationError):
        OP_ADAPTER.validate_python(bad)


def _node_version() -> tuple[int, int] | None:
    node = shutil.which("node")
    if node is None:
        return None
    out = subprocess.run([node, "--version"], capture_output=True, text=True, check=False)
    try:
        major, minor = out.stdout.strip().lstrip("v").split(".")[:2]
        return int(major), int(minor)
    except ValueError:
        return None


def _run_cli(subcommand: str, payload: Any) -> subprocess.CompletedProcess[str]:
    node = shutil.which("node")
    assert node is not None
    return subprocess.run(
        [node, "--experimental-strip-types", str(CLI_SCRIPT), subcommand],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def _run_apply(ops: list[dict[str, Any]]) -> subprocess.CompletedProcess[str]:
    return _run_cli("apply", {"ops": ops})


@pytest.fixture
def plan_core_ready() -> None:
    version = _node_version()
    if version is None:
        _skip_or_fail("Node no instalado")
    assert version is not None
    if version < (NODE_MIN_MAJOR, NODE_MIN_MINOR):
        _skip_or_fail(f"Node {version[0]}.{version[1]} sin --experimental-strip-types (≥ 22.6)")
    if not PLAN_CORE_DEPS.is_dir():
        _skip_or_fail(
            "packages/plan-core sin node_modules: ejecutar `pnpm install --frozen-lockfile`"
        )


def test_proposal_applies_to_plan_core(tmp_path: Path, plan_core_ready: None) -> None:
    run = _run_apply(_kitchen_ops(tmp_path))
    assert run.returncode == 0, run.stderr[-2000:]
    body = json.loads(run.stdout.strip().splitlines()[-1])
    assert body["ok"] is True, body
    assert len(body["doc"]["walls"]) == 5
    assert len(body["doc"]["openings"]) == 1


def test_applied_proposal_passes_plan_core_validate(tmp_path: Path, plan_core_ready: None) -> None:
    applied = _run_apply(_kitchen_ops(tmp_path))
    assert applied.returncode == 0, applied.stderr[-2000:]
    doc = json.loads(applied.stdout.strip().splitlines()[-1])["doc"]
    run = _run_cli("validate", {"doc": doc})
    assert run.returncode == 0, run.stderr[-2000:]
    body = json.loads(run.stdout.strip().splitlines()[-1])
    assert body["ok"] is True and isinstance(body["warnings"], list), body


def test_validate_without_doc_is_rejected_as_json(plan_core_ready: None) -> None:
    run = _run_cli("validate", {"ops": []})
    assert run.returncode == 1, run.stdout
    body = json.loads(run.stdout.strip().splitlines()[-1])
    assert body["ok"] is False
    assert body["error"]["code"] == "INVALID_INPUT", body


def test_apply_rejects_a_proposal_pointing_to_a_missing_wall(
    tmp_path: Path, plan_core_ready: None
) -> None:
    """Control negativo de aplicación: un vano que apunta a un muro inexistente debe fallar."""
    ops = _kitchen_ops(tmp_path)
    openings = [op for op in ops if op["op"] == "opening.add"]
    assert openings, "la cocina de prueba debe tener un vano"
    openings[0]["wall_id"] = "w31-inexistente"
    run = _run_apply(ops)
    assert run.returncode == 1, run.stdout
    summary = json.loads(run.stdout.strip().splitlines()[-1])
    assert summary["ok"] is False
    # El error de `apply` es un PlanError estructurado: no se debe perder code/message/opIndex.
    error = summary["error"]
    assert isinstance(error, dict), error
    assert error["code"] == "NOT_FOUND", error
    assert "w31-inexistente" in error["message"], error
    opening_index = [op["op"] for op in ops].index("opening.add")
    assert error["opIndex"] == opening_index, error


def test_apply_reports_invalid_op_as_json_with_exit_code_1(
    tmp_path: Path, plan_core_ready: None
) -> None:
    """Una op que no cumple el esquema (zod, dentro de `apply`) falla con JSON y código 1: un
    PlanError `INVALID_OP` con el índice de la op, no una excepción muda."""
    ops = _kitchen_ops(tmp_path)
    ops[0] = {"op": "wall.add", "a": {"x": 0, "y": 0}}  # faltan b y thickness
    run = _run_apply(ops)
    assert run.returncode == 1, run.stderr[-500:]
    summary = json.loads(run.stdout.strip().splitlines()[-1])
    assert summary["ok"] is False
    assert isinstance(summary["error"], dict), summary
    assert summary["error"]["code"] == "INVALID_OP", summary
    assert summary["error"]["opIndex"] == 0, summary
    assert summary["error"]["message"], summary
