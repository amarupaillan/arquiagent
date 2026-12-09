"""Superficie MCP: esquemas estrictos, arranque que falla cerrado y app HTTP detrás del token."""

from __future__ import annotations

import asyncio
from typing import Any

from arquiagent_mcp.auth import BearerAuth, token_digest
from arquiagent_mcp.config import Settings
from arquiagent_mcp.server import build_http_app, build_mcp
from arquiagent_mcp.service import AgentService
from arquiagent_mcp.tools import TOOLS


class _StubConn:
    def __enter__(self) -> _StubConn:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def execute(self, sql: str, params: Any = None) -> _StubConn:
        return self

    def fetchone(self) -> None:
        return None


def _mcp() -> Any:
    return build_mcp(AgentService(agent="arquiagent-qa", connect=lambda: _StubConn()))  # type: ignore[arg-type,return-value]


def test_every_tool_schema_exposes_exactly_the_model_fields() -> None:
    """El esquema MCP es plano (sin envoltorio `args`) y lista los campos del modelo, ni uno más."""
    tools = {t.name: t for t in asyncio.run(_mcp().list_tools())}
    assert set(tools) == {t.name for t in TOOLS}
    for spec in TOOLS:
        props = set(tools[spec.name].input_schema.get("properties", {}))
        assert props == set(spec.args.model_fields), spec.name
        assert "args" not in props, spec.name


def test_proposal_schema_has_ops_and_no_decision_fields() -> None:
    tool = {t.name: t for t in asyncio.run(_mcp().list_tools())}["proposal.create"]
    props = set(tool.input_schema["properties"])
    assert {"project_id", "revision_id", "ops"} <= props
    assert not props & {"status", "decided_by", "decided_at", "final_ops"}


def test_http_app_is_wrapped_by_bearer_auth_and_answers_401() -> None:
    settings = Settings(
        database_url="postgres://unused",
        token_sha256=token_digest("token-de-prueba"),
        agent="arquiagent-qa",
        host="127.0.0.1",
        port=8787,
    )
    app: Any = build_http_app(settings)
    assert isinstance(app, BearerAuth)
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Any) -> None:
        sent.append(message)

    scope = {"type": "http", "method": "POST", "path": "/mcp", "headers": []}
    asyncio.run(app(scope, receive, send))
    assert sent[0]["status"] == 401
