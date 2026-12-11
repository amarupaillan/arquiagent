"""HTTP real con tokens de agente: uvicorn en un hilo, JSON-RPC por streamable HTTP, base de prueba.

Cubre: sin token, token incorrecto, vencido, revocado o de otra organización → 401; 10 tokens
desconocidos desde una IP → 429 incluso con un token válido; un token real vencido cuenta solo para
sí mismo (D49) y no bloquea a los demás de esa IP; con token válido → initialize, tools/list y
tools/call contra PostgreSQL con el login del agente; la sesión queda atada al token que la creó.
Requiere ARQUIAGENT_TEST_DATABASE_URL.
"""

from __future__ import annotations

import http.client
import json
import socket
import threading
import time
from collections.abc import Iterator
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
import uvicorn
from arquiagent_mcp.admin import issue_token, revoke_token
from arquiagent_mcp.auth import FailureLimiter
from arquiagent_mcp.config import Settings
from arquiagent_mcp.server import build_http_app
from psycopg.rows import dict_row

MCP_HEADERS = {"content-type": "application/json", "accept": "application/json, text/event-stream"}
INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-11-25",
        "capabilities": {},
        "clientInfo": {"name": "prueba", "version": "0"},
    },
}


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture
def admin(harness: Any) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    conn = psycopg.connect(harness.admin_dsn, autocommit=True, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.close()


def _token(admin: psycopg.Connection[dict[str, Any]], org_id: str, agent: str | None = None) -> str:
    return issue_token(admin, UUID(org_id), agent or f"agente-{uuid4().hex[:8]}").token


@pytest.fixture
def server(harness: Any) -> Iterator[int]:
    port = _free_port()
    settings = Settings(database_url=harness.agent_dsn, host="127.0.0.1", port=port)
    app = build_http_app(settings, limiter=FailureLimiter())  # contador propio por prueba
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not srv.started and time.monotonic() < deadline:
        time.sleep(0.05)
    assert srv.started, "uvicorn no arrancó"
    try:
        yield port
    finally:
        srv.should_exit = True
        thread.join(timeout=10)


def _post(
    port: int, body: dict[str, Any], headers: dict[str, str]
) -> tuple[int, dict[str, str], str]:
    """POST a /mcp del servidor de prueba (siempre 127.0.0.1). Cabeceras en minúsculas."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    try:
        conn.request("POST", "/mcp", body=json.dumps(body), headers={**MCP_HEADERS, **headers})
        resp = conn.getresponse()
        return resp.status, {k.lower(): v for k, v in resp.getheaders()}, resp.read().decode()
    finally:
        conn.close()


def _json_from_sse(text: str) -> dict[str, Any]:
    for line in text.splitlines():
        if line.startswith("data: "):
            return json.loads(line[len("data: ") :])  # type: ignore[no-any-return]
    return json.loads(text)  # type: ignore[no-any-return]


def _bearer(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


def _session(server: int, token: str) -> dict[str, str]:
    status, headers, text = _post(server, INIT, _bearer(token))
    assert status == 200, text
    assert _json_from_sse(text)["result"]["serverInfo"]["name"] == "arquiagent-mcp"
    session = {"mcp-session-id": headers["mcp-session-id"], **_bearer(token)}
    status, _, _ = _post(server, {"jsonrpc": "2.0", "method": "notifications/initialized"}, session)
    assert status in (200, 202)
    return session


def test_requests_without_or_with_wrong_token_get_401(server: int) -> None:
    assert _post(server, INIT, {})[0] == 401
    assert _post(server, INIT, {"authorization": "Bearer otro-token"})[0] == 401
    forged = f"aqm_{uuid4().hex}_{'A' * 43}"
    assert _post(server, INIT, _bearer(forged))[0] == 401


def test_expired_revoked_or_foreign_tokens_get_401(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    revoked = issue_token(admin, UUID(harness.own.org_id), f"agente-{uuid4().hex[:8]}")
    revoke_token(admin, revoked.token_id)
    expired = issue_token(admin, UUID(harness.own.org_id), f"agente-{uuid4().hex[:8]}")
    admin.execute(
        "update private.agent_token set created_at = now() - interval '91 days', "
        "expires_at = now() - interval '1 day' where id = %s",
        (expired.token_id,),
    )
    foreign = _token(admin, harness.other.org_id)
    for token in (revoked.token, expired.token, foreign):
        assert _post(server, INIT, _bearer(token))[0] == 401


def test_valid_token_lists_tools_and_calls_one_against_the_database(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    agent = f"agente-{uuid4().hex[:8]}"
    session = _session(server, _token(admin, harness.own.org_id, agent))

    _, _, text = _post(server, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, session)
    names = {t["name"] for t in _json_from_sse(text)["result"]["tools"]}
    assert "proposal.create" in names and "revision.approve" not in names

    _, _, text = _post(
        server,
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "project.get", "arguments": {"project_id": harness.own.project_id}},
        },
        session,
    )
    result = _json_from_sse(text)["result"]
    assert result.get("isError") is not True
    assert harness.own.project_id in json.dumps(result)
    # La identidad del token (no una variable de entorno) queda en la auditoría.
    rows = admin.execute(
        "select tool, result_summary from agent_action_log where agent = %s", (agent,)
    ).fetchall()
    assert rows == [{"tool": "project.get", "result_summary": "ok"}]


def test_decision_tool_over_http_is_refused_and_changes_nothing(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    session = _session(server, _token(admin, harness.own.org_id))
    _, _, text = _post(
        server,
        {
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "revision.approve",
                "arguments": {"revision_id": harness.own.revision_id},
            },
        },
        session,
    )
    payload = _json_from_sse(text)
    assert "error" in payload or payload.get("result", {}).get("isError") is True
    row = admin.execute(
        "select status from revision where id = %s", (harness.own.revision_id,)
    ).fetchone()
    assert row is not None and row["status"] != "approved"


def test_ten_failures_block_the_ip_even_for_a_valid_token(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    valid = _token(admin, harness.own.org_id)
    for _ in range(10):
        assert _post(server, INIT, _bearer(f"aqm_{uuid4().hex}_{'B' * 43}"))[0] == 401
    status, headers, _ = _post(server, INIT, _bearer(valid))
    assert status == 429
    assert int(headers["retry-after"]) > 800


def test_stale_token_is_limited_per_token_and_never_blocks_the_ip(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    """D49: un agente con su token vencido no deja sin acceso a los demás de la misma IP."""
    valid = _token(admin, harness.own.org_id)
    expired = issue_token(admin, UUID(harness.own.org_id), f"agente-{uuid4().hex[:8]}")
    admin.execute(
        "update private.agent_token set created_at = now() - interval '91 days', "
        "expires_at = now() - interval '1 day' where id = %s",
        (expired.token_id,),
    )
    statuses = [_post(server, INIT, _bearer(expired.token))[0] for _ in range(12)]
    assert statuses == [401] * 10 + [429] * 2
    status, _, text = _post(server, INIT, _bearer(valid))
    assert status == 200, text


def test_session_is_bound_to_the_token_that_created_it(
    server: int, harness: Any, admin: psycopg.Connection[dict[str, Any]]
) -> None:
    session = _session(server, _token(admin, harness.own.org_id))
    intruder = {**session, **_bearer(_token(admin, harness.own.org_id))}
    status, _, _ = _post(server, {"jsonrpc": "2.0", "id": 9, "method": "tools/list"}, intruder)
    assert status == 404  # el SDK responde como si la sesión no existiera
