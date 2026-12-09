"""HTTP real con token válido: uvicorn en un hilo, JSON-RPC por streamable HTTP, base de prueba.

Cubre: sin token o con token incorrecto → 401; con token → initialize, tools/list y tools/call
contra PostgreSQL con el login del agente. Requiere ARQUIAGENT_TEST_DATABASE_URL.
"""

from __future__ import annotations

import json
import socket
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from typing import Any

import pytest
import uvicorn
from arquiagent_mcp.auth import token_digest
from arquiagent_mcp.config import Settings
from arquiagent_mcp.server import build_http_app

TOKEN = "token-de-prueba-w17-no-real-0123456789"
MCP_HEADERS = {"content-type": "application/json", "accept": "application/json, text/event-stream"}


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture
def server(harness: Any) -> Iterator[str]:
    port = _free_port()
    settings = Settings(
        database_url=harness.agent_dsn,
        token_sha256=token_digest(TOKEN),
        agent="arquiagent-qa",
        host="127.0.0.1",
        port=port,
    )
    config = uvicorn.Config(
        build_http_app(settings), host="127.0.0.1", port=port, log_level="warning"
    )
    srv = uvicorn.Server(config)
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not srv.started and time.monotonic() < deadline:
        time.sleep(0.05)
    assert srv.started, "uvicorn no arrancó"
    try:
        yield f"http://127.0.0.1:{port}/mcp"
    finally:
        srv.should_exit = True
        thread.join(timeout=10)


def _post(
    url: str, body: dict[str, Any], headers: dict[str, str]
) -> tuple[int, dict[str, str], str]:
    req = urllib.request.Request(
        url, data=json.dumps(body).encode(), headers={**MCP_HEADERS, **headers}
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310 - loopback de prueba
            return resp.status, dict(resp.headers), resp.read().decode()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers), exc.read().decode()


def _json_from_sse(text: str) -> dict[str, Any]:
    for line in text.splitlines():
        if line.startswith("data: "):
            return json.loads(line[len("data: ") :])  # type: ignore[no-any-return]
    return json.loads(text)  # type: ignore[no-any-return]


def test_requests_without_or_with_wrong_token_get_401(server: str) -> None:
    body = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}
    assert _post(server, body, {})[0] == 401
    assert _post(server, body, {"authorization": "Bearer otro-token"})[0] == 401


def test_valid_token_lists_tools_and_calls_one_against_the_database(
    server: str, harness: Any
) -> None:
    auth = {"authorization": f"Bearer {TOKEN}"}
    status, headers, text = _post(
        server,
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "prueba", "version": "0"},
            },
        },
        auth,
    )
    assert status == 200
    session = {"mcp-session-id": headers["mcp-session-id"], **auth}
    assert _json_from_sse(text)["result"]["serverInfo"]["name"] == "arquiagent-mcp"

    status, _, _ = _post(server, {"jsonrpc": "2.0", "method": "notifications/initialized"}, session)
    assert status in (200, 202)

    status, _, text = _post(server, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, session)
    names = {t["name"] for t in _json_from_sse(text)["result"]["tools"]}
    assert "proposal.create" in names and "revision.approve" not in names

    status, _, text = _post(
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


def test_decision_tool_over_http_is_refused_and_changes_nothing(
    server: str, harness: Any, admin_conn: Any
) -> None:
    auth = {"authorization": f"Bearer {TOKEN}"}
    _, headers, _ = _post(
        server,
        {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "prueba", "version": "0"},
            },
        },
        auth,
    )
    session = {"mcp-session-id": headers["mcp-session-id"], **auth}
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
    row = admin_conn.execute(
        "select status from revision where id = %s", (harness.own.revision_id,)
    ).fetchone()
    assert row is not None and row["status"] != "approved"
