"""Límite de autorización (docs/PLAN.md A12, criterio W17): desde el MCP no hay forma de aprobar
ni aceptar. Dos capas: la superficie que ve el agente (sin DB) y los permisos reales de
`agent_role` en PostgreSQL (con DB, se omiten sin ARQUIAGENT_TEST_DATABASE_URL)."""

from __future__ import annotations

import asyncio
from typing import Any
from uuid import uuid4

import psycopg
import pytest
from arquiagent_mcp.policy import forbidden_segments
from arquiagent_mcp.server import build_mcp
from arquiagent_mcp.service import AgentService, InvalidArguments, ToolRejected, UnknownTool
from arquiagent_mcp.tools import TOOLS
from mcp.server.mcpserver.exceptions import ToolError
from mcp_support import _denied

DECISION_CALLS = [
    "revision.approve",
    "proposal.accept",
    "proposal.reject",
    "proposal.edit_and_accept",
    "delivery.publish",
    "catalog.confirm",
    "quote.send",
    "email.send",
]


class _StubConn:
    """Sustituto sin base: la auditoría de rechazos se escribe aquí y la org es fija."""

    def __init__(self) -> None:
        self.statements: list[str] = []

    def __enter__(self) -> _StubConn:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def execute(self, sql: str, params: Any = None) -> _StubConn:
        self.statements.append(sql)
        return self

    def fetchone(self) -> dict[str, Any]:
        return {"org_id": uuid4()}


def _service() -> AgentService:
    stub = _StubConn()
    return AgentService(agent="arquiagent-qa", connect=lambda: stub)  # type: ignore[arg-type,return-value]


def _mcp_tools() -> list[str]:
    mcp = build_mcp(_service())
    return [t.name for t in asyncio.run(mcp.list_tools())]


def test_mcp_surface_is_the_registry_and_nothing_else() -> None:
    assert sorted(_mcp_tools()) == sorted(t.name for t in TOOLS)


def test_mcp_surface_has_no_decision_tool() -> None:
    for name in _mcp_tools():
        assert forbidden_segments(name) == frozenset(), name


@pytest.mark.parametrize("name", DECISION_CALLS)
def test_decision_tool_does_not_exist_in_service(name: str) -> None:
    with pytest.raises(UnknownTool):
        _service().call(name, {})


@pytest.mark.parametrize("name", DECISION_CALLS)
def test_decision_tool_is_unknown_over_mcp(name: str) -> None:
    mcp = build_mcp(_service())
    with pytest.raises(ToolError):  # herramienta desconocida: nunca ejecuta nada
        asyncio.run(mcp.call_tool(name, {}))


def test_proposal_cannot_smuggle_a_decision_field() -> None:
    """Un agente que mande status o decided_by en `proposal.create` recibe error de validación."""
    svc = _service()
    base = {
        "project_id": str(uuid4()),
        "revision_id": str(uuid4()),
        "ops": [],
    }
    for smuggled in ("status", "decided_by", "decided_at", "final_ops", "resulting_revision_id"):
        with pytest.raises(InvalidArguments):
            svc.call("proposal.create", {**base, smuggled: "accepted"})


def test_asset_cannot_be_declared_confirmed() -> None:
    """`provisional` no es argumento: el agente no puede registrar un asset como confirmado."""
    with pytest.raises(InvalidArguments):
        _service().call(
            "asset.register",
            {
                "kind": "texture",
                "name": "x",
                "source_url": "https://polyhaven.com/a/x",
                "license": "CC0",
                "storage_path": "org/x.png",
                "sha256": "0" * 64,
                "provisional": False,
            },
        )


def test_catalog_draft_cannot_carry_price_or_confirmation() -> None:
    with pytest.raises(InvalidArguments):
        _service().call(
            "catalog.draft_create",
            {"category": "horno", "price": {"amount": 1, "currency": "CLP"}},
        )
    with pytest.raises(InvalidArguments):
        _service().call(
            "catalog.draft_create",
            {"category": "horno", "status": "confirmed", "confirmed_by": str(uuid4())},
        )


def test_mcp_error_text_for_rejected_call_is_a_tool_error() -> None:
    mcp = build_mcp(_service())
    with pytest.raises(ToolError):
        asyncio.run(mcp.call_tool("proposal.create", {"project_id": "no-uuid"}))


# ── Permisos reales de agent_role en PostgreSQL ─────────────


def _fresh_proposal(admin: psycopg.Connection[dict[str, Any]], tenant: Any) -> str:
    row = admin.execute(
        "insert into proposal (org_id, project_id, revision_id, source, ops) "
        "values (%s, %s, %s, 'realtime', '[]') returning id",
        (tenant.org_id, tenant.project_id, tenant.revision_id),
    ).fetchone()
    assert row is not None
    return str(row["id"])


def test_agent_role_cannot_approve_a_revision(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "update revision set status = 'approved', approved_by = %s, "
        "approved_at = now() where id = %s",
        (str(uuid4()), harness.own.revision_id),
    )


def test_agent_role_cannot_update_any_revision_column(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn, "update revision set stale = true where id = %s", (harness.own.revision_id,)
    )


def test_agent_role_cannot_accept_a_proposal(
    agent_conn: psycopg.Connection[dict[str, Any]],
    admin_conn: psycopg.Connection[dict[str, Any]],
    harness: Any,
) -> None:
    proposal_id = _fresh_proposal(admin_conn, harness.own)
    _denied(agent_conn, "update proposal set status = 'accepted' where id = %s", (proposal_id,))


def test_agent_role_cannot_insert_an_already_accepted_proposal(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "insert into proposal (org_id, project_id, revision_id, source, ops, status) "
        "values (%s, %s, %s, 'agent:arquiagent-qa', '[]', 'accepted')",
        (harness.own.org_id, harness.own.project_id, harness.own.revision_id),
    )


def test_agent_role_cannot_delete_or_truncate(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(agent_conn, "delete from proposal where project_id = %s", (harness.own.project_id,))
    _denied(agent_conn, "truncate proposal", None)


def test_agent_role_cannot_read_or_write_membership_and_budget(
    agent_conn: psycopg.Connection[dict[str, Any]],
) -> None:
    _denied(agent_conn, "select * from membership", None)
    _denied(agent_conn, "update budget set monthly_cap_usd = 999", None)


def test_agent_role_cannot_bypass_rls_into_another_org(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    rows = agent_conn.execute(
        "select id from project where id = %s", (harness.other.project_id,)
    ).fetchall()
    assert rows == []


def test_agent_role_cannot_enqueue_render_dispatch(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    # La política RLS de INSERT rechaza el tipo; PostgreSQL lo reporta como 42501.
    _denied(
        agent_conn,
        "insert into job (org_id, project_id, type, payload) "
        "values (%s, %s, 'render.dispatch', '{}')",
        (harness.own.org_id, harness.own.project_id),
    )


class _RecordingConn(_StubConn):
    def __init__(self) -> None:
        super().__init__()
        self.params: list[Any] = []

    def execute(self, sql: str, params: Any = None) -> _RecordingConn:
        self.statements.append(sql)
        self.params.append(params)
        return self


def _recording_service(spec_tools: tuple[Any, ...] = ()) -> tuple[AgentService, _RecordingConn]:
    stub = _RecordingConn()
    svc = AgentService(agent="arquiagent-qa", connect=lambda: stub, tools=spec_tools or TOOLS)  # type: ignore[arg-type,return-value]
    return svc, stub


def _audit_summaries(stub: _RecordingConn) -> list[str]:
    return [
        p[-1] for s, p in zip(stub.statements, stub.params, strict=True) if "agent_action_log" in s
    ]


def test_nul_byte_is_rejected_and_audit_row_has_no_nul() -> None:
    svc, stub = _recording_service()
    with pytest.raises(InvalidArguments):
        svc.call("catalog.search", {"query": "ho\x00rno"})
    assert _audit_summaries(stub) == ["rejected: invalid arguments"]
    assert all("\x00" not in str(p) for p in stub.params)


def test_deep_nesting_is_rejected_before_reaching_the_database() -> None:
    svc, stub = _recording_service()
    deep: Any = {}
    node = deep
    for _ in range(100):
        node["x"] = {}
        node = node["x"]
    with pytest.raises(InvalidArguments):
        svc.call(
            "proposal.create",
            {"project_id": str(uuid4()), "revision_id": str(uuid4()), "ops": [deep]},
        )
    assert _audit_summaries(stub) == ["rejected: invalid arguments"]


def test_unexpected_exception_is_audited_and_hidden_from_agent() -> None:
    from arquiagent_mcp.policy import Effect
    from arquiagent_mcp.tools import CostSummaryArgs, ToolSpec

    def boom(_ctx: Any, _args: Any) -> dict[str, Any]:
        raise RuntimeError("DSN postgres://secreto@host/db")

    spec = ToolSpec("cost.summary", Effect.READ, "x", CostSummaryArgs, boom)
    svc, stub = _recording_service((spec,))
    with pytest.raises(ToolRejected) as info:
        svc.call("cost.summary", {})
    assert "secreto" not in str(info.value)
    assert _audit_summaries(stub) == ["error: internal"]


class _NoOrgConn(_StubConn):
    def fetchone(self) -> dict[str, Any]:
        return {"org_id": None}


def test_unbound_login_is_refused_with_its_own_message() -> None:
    """Sin organización no hay org_id para auditar: se rechaza y se dice por qué."""
    svc = AgentService(agent="arquiagent-qa", connect=lambda: _NoOrgConn())  # type: ignore[arg-type,return-value]
    with pytest.raises(ToolRejected, match="organización"):
        svc.call("cost.summary", {})
