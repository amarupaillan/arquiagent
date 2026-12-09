"""Política de herramientas: nombres, verbos prohibidos y listas espejo de la base."""

from __future__ import annotations

import ast
import re
from pathlib import Path

from arquiagent_mcp.policy import (
    AGENT_ASSET_LICENSES,
    AGENT_JOB_TYPES,
    FORBIDDEN_NAME_SEGMENTS,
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
