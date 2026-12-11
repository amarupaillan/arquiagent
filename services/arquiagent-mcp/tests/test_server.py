"""Superficie MCP: esquemas estrictos, arranque que falla cerrado y app HTTP detrás del token."""

from __future__ import annotations

import asyncio
import http.client
import json
import socket
import threading
import time
from typing import Any
from uuid import UUID, uuid4

import pytest
import uvicorn
from arquiagent_mcp.auth import (
    AgentIdentity,
    FailureLimiter,
    TokenAuth,
    TokenStatus,
    VerifyResult,
    new_token,
)
from arquiagent_mcp.config import Settings
from arquiagent_mcp.server import build_http_app, build_mcp
from arquiagent_mcp.service import AgentService
from arquiagent_mcp.tools import TOOLS

IDENT = AgentIdentity(token_id=uuid4(), agent="arquiagent-qa", org_id=uuid4())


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
    service = AgentService(connect=lambda: _StubConn())  # type: ignore[arg-type,return-value]
    return build_mcp(service, identity_of=lambda _ctx: IDENT)


def test_every_tool_schema_exposes_exactly_the_model_fields() -> None:
    """El esquema MCP es plano (sin envoltorio `args`) y lista los campos del modelo, ni uno más.

    El contexto MCP (de donde sale la identidad del agente) no aparece en el esquema.
    """
    tools = {t.name: t for t in asyncio.run(_mcp().list_tools())}
    assert set(tools) == {t.name for t in TOOLS}
    for spec in TOOLS:
        props = set(tools[spec.name].input_schema.get("properties", {}))
        assert props == set(spec.args.model_fields), spec.name
        assert "args" not in props and "mcp_context" not in props, spec.name


def test_proposal_schema_requires_an_idempotency_key_and_has_no_decision_fields() -> None:
    tool = {t.name: t for t in asyncio.run(_mcp().list_tools())}["proposal.create"]
    props = set(tool.input_schema["properties"])
    assert {"project_id", "revision_id", "ops", "idem_key"} <= props
    assert "idem_key" in tool.input_schema["required"]
    assert not props & {"status", "decided_by", "decided_at", "final_ops"}


def test_asset_schema_has_no_hash_nor_provisional() -> None:
    tool = {t.name: t for t in asyncio.run(_mcp().list_tools())}["asset.register"]
    assert not set(tool.input_schema["properties"]) & {"sha256", "provisional"}


def test_http_app_is_wrapped_by_token_auth_and_answers_401() -> None:
    settings = Settings(database_url="postgres://unused", host="127.0.0.1", port=8787)
    app: Any = build_http_app(settings)
    assert isinstance(app, TokenAuth)
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Any) -> None:
        sent.append(message)

    scope = {"type": "http", "method": "POST", "path": "/mcp", "headers": [], "client": ("x", 1)}
    asyncio.run(app(scope, receive, send))
    assert sent[0]["status"] == 401


def _ok_verifier(token_id: UUID, _digest: str) -> VerifyResult:
    return VerifyResult(TokenStatus.OK, AgentIdentity(token_id, "arquiagent-qa", IDENT.org_id))


@pytest.mark.parametrize(("bind", "expected"), [("127.0.0.1", 421), ("0.0.0.0", 200)])  # noqa: S104
def test_dns_rebinding_protection_follows_the_bind_host(bind: str, expected: int) -> None:
    """En loopback el SDK exige un Host local (421 si no); en un contenedor (0.0.0.0) no.

    Simula a Caddy en otro contenedor: el Host que llega es el nombre del servicio.
    """
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = int(sock.getsockname()[1])
    settings = Settings(database_url="postgres://unused", host=bind, port=port)
    app = build_http_app(settings, verifier=_ok_verifier, limiter=FailureLimiter())
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not srv.started and time.monotonic() < deadline:
        time.sleep(0.05)
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        init = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "prueba", "version": "0"},
            },
        }
        conn.request(
            "POST",
            "/mcp",
            body=json.dumps(init),
            headers={
                "host": "arquiagent-mcp:8787",
                "content-type": "application/json",
                "accept": "application/json, text/event-stream",
                "authorization": f"Bearer {new_token().token}",
            },
        )
        assert conn.getresponse().status == expected
        conn.close()
    finally:
        srv.should_exit = True
        thread.join(timeout=10)
