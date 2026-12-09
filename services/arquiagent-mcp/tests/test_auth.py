"""Token del transporte HTTP y configuración que falla cerrado."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from arquiagent_mcp.auth import (
    BearerAuth,
    ConfigError,
    Receive,
    Scope,
    Send,
    bearer_matches,
    token_digest,
    validate_agent_name,
    validate_digest,
)
from arquiagent_mcp.config import load_settings

TOKEN = "t0k3n-de-prueba-no-real"
DIGEST = token_digest(TOKEN)
GOOD_ENV = {
    "AGENT_DATABASE_URL": "postgres://agent@127.0.0.1:5432/x",
    "ARQUIAGENT_MCP_TOKEN_SHA256": DIGEST,
    "ARQUIAGENT_MCP_AGENT": "arquiagent-qa",
}


def test_bearer_accepts_only_the_exact_token() -> None:
    assert bearer_matches(f"Bearer {TOKEN}", DIGEST)
    assert not bearer_matches(f"Bearer {TOKEN}x", DIGEST)
    assert not bearer_matches(f"Bearer {TOKEN[:-1]}", DIGEST)
    assert not bearer_matches(f"Basic {TOKEN}", DIGEST)
    assert not bearer_matches("Bearer ", DIGEST)
    assert not bearer_matches(None, DIGEST)
    assert not bearer_matches("", DIGEST)


def test_digest_must_be_sha256_hex() -> None:
    with pytest.raises(ConfigError):
        validate_digest("abc")
    with pytest.raises(ConfigError):
        validate_digest("z" * 64)
    assert validate_digest(DIGEST.upper()) == DIGEST


def test_agent_name_format() -> None:
    assert validate_agent_name("arquiagent-qa") == "arquiagent-qa"
    for bad in ("Arquiagent", "a", "../x", "con espacio", "x" * 41):
        with pytest.raises(ConfigError):
            validate_agent_name(bad)


def test_settings_fail_closed_without_token() -> None:
    env = dict(GOOD_ENV)
    del env["ARQUIAGENT_MCP_TOKEN_SHA256"]
    with pytest.raises(ConfigError, match="ARQUIAGENT_MCP_TOKEN_SHA256"):
        load_settings(env)


def test_settings_fail_closed_without_database() -> None:
    env = dict(GOOD_ENV)
    env["AGENT_DATABASE_URL"] = "  "
    with pytest.raises(ConfigError, match="AGENT_DATABASE_URL"):
        load_settings(env)


def test_settings_defaults_to_loopback() -> None:
    settings = load_settings(GOOD_ENV)
    assert settings.host == "127.0.0.1"
    assert settings.port == 8787
    assert settings.agent == "arquiagent-qa"


def test_settings_rejects_bad_port() -> None:
    with pytest.raises(ConfigError):
        load_settings({**GOOD_ENV, "ARQUIAGENT_MCP_PORT": "70000"})


class _Recorder:
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        self.calls.append(str(scope["type"]))
        if scope["type"] == "http":
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"ok"})


def _run_asgi(app: Any, scope: dict[str, Any]) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return sent


def _http_scope(auth: bytes | None) -> dict[str, Any]:
    headers: list[tuple[bytes, bytes]] = [] if auth is None else [(b"authorization", auth)]
    return {"type": "http", "method": "POST", "path": "/mcp", "headers": headers}


def test_middleware_rejects_without_token_and_never_calls_app() -> None:
    inner = _Recorder()
    sent = _run_asgi(BearerAuth(inner, DIGEST), _http_scope(None))
    assert sent[0]["status"] == 401
    assert (b"www-authenticate", b"Bearer") in sent[0]["headers"]
    assert inner.calls == []


def test_middleware_rejects_wrong_token() -> None:
    inner = _Recorder()
    sent = _run_asgi(BearerAuth(inner, DIGEST), _http_scope(b"Bearer nope"))
    assert sent[0]["status"] == 401
    assert inner.calls == []


def test_middleware_passes_valid_token_through() -> None:
    inner = _Recorder()
    sent = _run_asgi(BearerAuth(inner, DIGEST), _http_scope(f"Bearer {TOKEN}".encode()))
    assert sent[0]["status"] == 200
    assert inner.calls == ["http"]


def test_middleware_passes_lifespan_without_token() -> None:
    inner = _Recorder()
    _run_asgi(BearerAuth(inner, DIGEST), {"type": "lifespan"})
    assert inner.calls == ["lifespan"]


def test_websocket_scope_is_closed_without_reaching_the_app() -> None:
    inner = _Recorder()
    sent = _run_asgi(
        BearerAuth(inner, DIGEST), {"type": "websocket", "path": "/mcp", "headers": []}
    )
    assert sent == [{"type": "websocket.close", "code": 1008}]
    assert inner.calls == []
