"""Política de herramientas: nombres, verbos prohibidos y listas espejo de la base."""

from __future__ import annotations

import ast
import re
from pathlib import Path

from arquiagent_mcp.policy import (
    A12_INVENTORY,
    AGENT_ASSET_LICENSES,
    AGENT_JOB_TYPES,
    FORBIDDEN_NAME_SEGMENTS,
    FORBIDDEN_TOOLS,
    forbidden_segments,
)
from arquiagent_mcp.tools import TOOLS

REPO = Path(__file__).resolve().parents[3]
MIGRATION = REPO / "supabase" / "migrations" / "20261209120300_agent_role.sql"
SRC = Path(__file__).resolve().parents[1] / "src" / "arquiagent_mcp"

EXPECTED_TOOLS = {
    "project.list",
    "project.get",
    "revision.get",
    "cost.summary",
    "catalog.search",
    "catalog.get",
    "proposal.create",
    "question.ask",
    "catalog.draft_create",
    "asset.register",
    "cad.import",
    "scene.generate",
    "scene.preview",
    "asset.search",
}


def test_registry_is_exactly_the_reviewed_tool_set() -> None:
    # Agregar una herramienta exige cambiar este conjunto a propósito y revisar su efecto.
    assert {t.name for t in TOOLS} == EXPECTED_TOOLS


def test_no_tool_name_contains_a_decision_verb() -> None:
    for tool in TOOLS:
        assert forbidden_segments(tool.name) == frozenset(), tool.name


def test_decision_verbs_are_the_forbidden_set() -> None:
    for word in ("approve", "accept", "publish", "reject", "deliver", "decide"):
        assert word in FORBIDDEN_NAME_SEGMENTS
    assert forbidden_segments("revision.approve") == {"approve"}
    assert forbidden_segments("proposal.accept") == {"accept"}
    assert forbidden_segments("delivery.publish") == {"publish"}


def test_job_types_match_agent_job_policy_in_migration() -> None:
    sql = MIGRATION.read_text("utf-8")
    match = re.search(r"type in \(([^)]*)\)", sql[sql.index("agent_job_insert") :])
    assert match is not None
    allowed = tuple(re.findall(r"'([^']+)'", match.group(1)))
    assert set(AGENT_JOB_TYPES) == set(allowed)
    assert "render.dispatch" not in AGENT_JOB_TYPES
    assert "cad.export" not in AGENT_JOB_TYPES


def test_asset_licenses_match_agent_asset_policy_in_migration() -> None:
    sql = MIGRATION.read_text("utf-8")
    match = re.search(r"license in \(([^)]*)\)", sql)
    assert match is not None
    assert set(AGENT_ASSET_LICENSES) == set(re.findall(r"'([^']+)'", match.group(1)))


def test_sql_in_package_is_insert_or_select_only() -> None:
    """Ningún SQL del paquete modifica ni borra filas: el agente no tiene UPDATE ni DELETE."""
    banned = re.compile(r"\b(update|delete|truncate|alter|grant|revoke|drop|create)\b", re.I)
    checked = 0
    for path in SRC.rglob("*.py"):
        tree = ast.parse(path.read_text("utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and isinstance(node.value, str):
                text = node.value
                if re.search(r"\b(insert|select)\b", text, re.I):
                    checked += 1
                    assert not banned.search(text), f"{path.name}: {text[:80]!r}"
    assert checked >= 10  # el escaneo sí encuentra el SQL real


def _a12_tools() -> set[str]:
    """Herramientas de la tabla de docs/PLAN.md A12 (primera columna)."""
    plan = (REPO / "docs" / "PLAN.md").read_text("utf-8")
    section = plan[plan.index("## A12") : plan.index("## A13")]
    names: set[str] = set()
    for line in section.splitlines():
        if line.startswith("| `"):
            first_cell = line.split("|")[1]
            names.update(re.findall(r"`([a-z_]+\.[a-z_]+)`", first_cell))
    return names


def test_inventory_covers_every_a12_row_exactly_once() -> None:
    """El inventario clasifica exactamente las herramientas de la tabla A12 (D38)."""
    a12 = _a12_tools()
    assert len(a12) == 19
    assert set(A12_INVENTORY) == a12


def test_inventory_status_matches_registry() -> None:
    registered = {t.name for t in TOOLS}
    for name, (status, detail) in A12_INVENTORY.items():
        if status == "implemented":
            assert detail == name and name in registered, name
        else:
            assert status == "blocked" and detail, name
            assert name not in registered, name
    implemented = {n for n, (st, _) in A12_INVENTORY.items() if st == "implemented"}
    assert implemented == registered


def test_plan_core_tools_wait_for_the_cli_bridge() -> None:
    """D38 + D27: revision.diff y plan.validate esperan el puente CLI de plan-core (PR #17)."""
    for name in ("revision.diff", "plan.validate"):
        status, reason = A12_INVENTORY[name]
        assert status == "blocked"
        assert reason == "espera el puente CLI de plan-core (W31, PR #17)"


def test_forbidden_tools_are_never_exposed() -> None:
    """D38: cad.export y render.dispatch_batch los lanza una persona; A12 no los ofrece."""
    registered = {t.name for t in TOOLS}
    assert set(FORBIDDEN_TOOLS) == {"cad.export", "render.dispatch_batch"}
    assert not set(FORBIDDEN_TOOLS) & (registered | set(A12_INVENTORY))
    for decision in ("revision.approve", "proposal.accept", "delivery.publish"):
        assert decision not in registered and decision not in A12_INVENTORY
