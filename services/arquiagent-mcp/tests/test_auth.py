"""Tokens (D37), límite de intentos por IP y por token (D49) y middleware HTTP. Sin base."""

from __future__ import annotations

import asyncio
import base64
import logging
import threading
import time
from typing import Any
from uuid import UUID, uuid4

import pytest
from arquiagent_mcp.auth import (
    IDENTITY_SCOPE_KEY,
    MAX_FAILURES,
    TOKEN_PREFIX,
    VERIFY_CONCURRENCY,
    AgentIdentity,
    ConfigError,
    FailureLimiter,
    Receive,
    Scope,
    Send,
    TokenAuth,
    TokenStatus,
    VerifyResult,
    new_token,
    parse_token,
    token_digest,
    validate_agent_name,
)
from arquiagent_mcp.config import load_settings

GOOD_ENV = {"AGENT_DATABASE_URL": "postgres://agent@127.0.0.1:5432/x"}
ORG = uuid4()


# ── Formato del token ───────────────────────────────────────


def _secret(token: str) -> str:
    """Secreto del token. El alfabeto base64url incluye `_`: no se puede partir por `_`."""
    return token[len(TOKEN_PREFIX) + 32 + 1 :]


def test_new_token_has_32_random_bytes_and_its_hash() -> None:
    issued = new_token()
    assert issued.token.startswith(TOKEN_PREFIX)
    secret = _secret(issued.token)
    assert len(secret) == 43
    assert len(base64.urlsafe_b64decode(secret + "=")) == 32
    assert issued.sha256 == token_digest(issued.token)
    assert len(issued.sha256) == 64
    assert new_token().token != issued.token


def test_parse_token_returns_public_id_and_digest() -> None:
    issued = new_token()
    parsed = parse_token(issued.token)
    assert parsed == (issued.token_id, issued.sha256)


def test_parse_token_accepts_underscores_and_dashes_in_the_secret() -> None:
    token_id = uuid4()
    token = f"{TOKEN_PREFIX}{token_id.hex}_{'_-' * 21}_"
    assert parse_token(token) == (token_id, token_digest(token))


@pytest.mark.parametrize(
    "bad",
    [
        "",
        "aqm_",
        "token-cualquiera",
        f"aqm_{uuid4().hex}",
        f"aqm_{uuid4().hex}_corto",
        f"xyz_{uuid4().hex}_{'A' * 43}",
        f"aqm_{uuid4().hex.upper()}_{'A' * 43}",
        f"aqm_{uuid4().hex}_{'A' * 43}\n",
    ],
)
def test_parse_token_rejects_malformed(bad: str) -> None:
    assert parse_token(bad) is None


def test_agent_name_format() -> None:
    assert validate_agent_name("arquiagent-qa") == "arquiagent-qa"
    for bad in ("Arquiagent", "a", "../x", "con espacio", "x" * 41):
        with pytest.raises(ConfigError):
            validate_agent_name(bad)


# ── Configuración ───────────────────────────────────────────


def test_settings_fail_closed_without_database() -> None:
    with pytest.raises(ConfigError, match="AGENT_DATABASE_URL"):
        load_settings({"AGENT_DATABASE_URL": "  "})


def test_settings_defaults_to_loopback_without_asset_dir() -> None:
    settings = load_settings(GOOD_ENV)
    assert settings.host == "127.0.0.1"
    assert settings.port == 8787
    assert settings.asset_dir is None


def test_settings_reads_asset_dir(tmp_path: Any) -> None:
    settings = load_settings({**GOOD_ENV, "ARQUIAGENT_MCP_ASSET_DIR": str(tmp_path)})
    assert settings.asset_dir == tmp_path


def test_settings_rejects_missing_asset_dir(tmp_path: Any) -> None:
    with pytest.raises(ConfigError, match="ARQUIAGENT_MCP_ASSET_DIR"):
        load_settings({**GOOD_ENV, "ARQUIAGENT_MCP_ASSET_DIR": str(tmp_path / "no-existe")})


def test_settings_rejects_bad_port() -> None:
    with pytest.raises(ConfigError):
        load_settings({**GOOD_ENV, "ARQUIAGENT_MCP_PORT": "70000"})


# ── Límite de intentos (D37: 10 fallos por IP en 5 min bloquean 15 min) ──


class _Clock:
    def __init__(self) -> None:
        self.now = 1_000.0

    def __call__(self) -> float:
        return self.now


def test_ten_failures_within_five_minutes_block_the_ip() -> None:
    clock = _Clock()
    limiter = FailureLimiter(clock=clock)
    for _ in range(9):
        assert limiter.record_failure("203.0.113.7") is False
        clock.now += 10
    assert limiter.blocked_for("203.0.113.7") == 0
    assert limiter.record_failure("203.0.113.7") is True
    assert limiter.blocked_for("203.0.113.7") == pytest.approx(900)


def test_failures_outside_the_window_do_not_count() -> None:
    clock = _Clock()
    limiter = FailureLimiter(clock=clock)
    for _ in range(9):
        limiter.record_failure("203.0.113.7")
    clock.now += 301  # los 9 fallos salen de la ventana de 5 min
    assert limiter.record_failure("203.0.113.7") is False
    assert limiter.blocked_for("203.0.113.7") == 0


def test_block_lasts_fifteen_minutes_then_lifts() -> None:
    clock = _Clock()
    limiter = FailureLimiter(clock=clock)
    for _ in range(10):
        limiter.record_failure("203.0.113.7")
    clock.now += 899
    assert limiter.blocked_for("203.0.113.7") == pytest.approx(1)
    clock.now += 1
    assert limiter.blocked_for("203.0.113.7") == 0
    assert limiter.record_failure("203.0.113.7") is False  # el contador partió de cero


def test_block_is_per_ip() -> None:
    limiter = FailureLimiter(clock=_Clock())
    for _ in range(10):
        limiter.record_failure("203.0.113.7")
    assert limiter.blocked_for("203.0.113.7") > 0
    assert limiter.blocked_for("198.51.100.1") == 0


def test_limiter_memory_is_bounded() -> None:
    limiter = FailureLimiter(clock=_Clock(), max_tracked=100)
    for i in range(1_000):
        limiter.record_failure(f"10.0.{i // 250}.{i % 250}")
    assert limiter.tracked() <= 100


# ── Middleware ──────────────────────────────────────────────


class _Recorder:
    def __init__(self) -> None:
        self.scopes: list[Scope] = []

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        self.scopes.append(scope)
        if scope["type"] == "http":
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"ok"})


class _Verifier:
    def __init__(
        self,
        status: TokenStatus = TokenStatus.OK,
        *,
        boom: bool = False,
        by_token: dict[UUID, TokenStatus] | None = None,
    ) -> None:
        self.status = status
        self.boom = boom
        self.by_token = by_token or {}
        self.calls: list[tuple[UUID, str]] = []

    def __call__(self, token_id: UUID, digest: str) -> VerifyResult:
        self.calls.append((token_id, digest))
        if self.boom:
            raise RuntimeError("base caída: postgres://secreto@host/db")
        status = self.by_token.get(token_id, self.status)
        if status is TokenStatus.UNKNOWN:  # como la base: hash distinto o id desconocido, sin fila
            return VerifyResult(status, None)
        identity = AgentIdentity(token_id=token_id, agent="arquiagent-qa", org_id=ORG)
        return VerifyResult(status, identity)


def _run(app: Any, scope: dict[str, Any]) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    return sent


def _http(auth: str | None, ip: str = "203.0.113.7") -> dict[str, Any]:
    headers = [] if auth is None else [(b"authorization", auth.encode("latin-1"))]
    return {
        "type": "http",
        "method": "POST",
        "path": "/mcp",
        "headers": headers,
        "client": (ip, 51000),
    }


def _app(
    verifier: _Verifier | None = None, limiter: FailureLimiter | None = None
) -> tuple[TokenAuth, _Recorder, _Verifier, FailureLimiter]:
    inner = _Recorder()
    verifier = verifier or _Verifier()
    limiter = limiter or FailureLimiter(clock=_Clock())
    return TokenAuth(inner, verifier, limiter), inner, verifier, limiter


def test_valid_token_reaches_the_app_with_the_agent_identity() -> None:
    issued = new_token()
    app, inner, verifier, _ = _app()
    sent = _run(app, _http(f"Bearer {issued.token}"))
    assert sent[0]["status"] == 200
    assert verifier.calls == [(issued.token_id, issued.sha256)]  # al verificador llega el hash
    scope = inner.scopes[0]
    assert scope[IDENTITY_SCOPE_KEY] == AgentIdentity(issued.token_id, "arquiagent-qa", ORG)
    # La sesión MCP queda atada a este token (el SDK compara scope["user"]).
    assert scope["user"].access_token.subject == str(issued.token_id)
    assert scope["user"].access_token.token != issued.token  # el secreto no viaja en el scope


@pytest.mark.parametrize("auth", [None, "Basic abc", "Bearer ", "Bearer no-es-un-token"])
def test_missing_or_malformed_token_is_401_without_querying(auth: str | None) -> None:
    app, inner, verifier, limiter = _app()
    sent = _run(app, _http(auth))
    assert sent[0]["status"] == 401
    assert (b"www-authenticate", b"Bearer") in sent[0]["headers"]
    assert inner.scopes == [] and verifier.calls == []


@pytest.mark.parametrize(
    "status",
    [TokenStatus.UNKNOWN, TokenStatus.EXPIRED, TokenStatus.REVOKED, TokenStatus.OTHER_ORG],
)
def test_rejected_token_is_401_and_never_reaches_the_app(status: TokenStatus) -> None:
    app, inner, _, _ = _app(_Verifier(status))
    sent = _run(app, _http(f"Bearer {new_token().token}"))
    assert sent[0]["status"] == 401
    assert inner.scopes == []


def test_tenth_failure_blocks_the_ip_with_429_without_querying() -> None:
    verifier = _Verifier(TokenStatus.UNKNOWN)
    app, inner, verifier, _ = _app(verifier)
    for _ in range(10):
        assert _run(app, _http(f"Bearer {new_token().token}"))[0]["status"] == 401
    calls = len(verifier.calls)
    verifier.status = TokenStatus.OK  # ni un token válido pasa durante el bloqueo
    sent = _run(app, _http(f"Bearer {new_token().token}"))
    assert sent[0]["status"] == 429
    assert (b"retry-after", b"900") in sent[0]["headers"]
    assert len(verifier.calls) == calls
    assert inner.scopes == []
    # Otra IP no queda bloqueada.
    assert _run(app, _http(f"Bearer {new_token().token}", ip="198.51.100.1"))[0]["status"] == 200


class _SlowVerifier:
    """Verificador lento (simula la base) que mide cuántas consultas corren a la vez."""

    def __init__(
        self,
        status: TokenStatus,
        delay: float = 0.02,
        *,
        by_token: dict[UUID, TokenStatus] | None = None,
    ) -> None:
        self.status = status
        self.by_token = by_token or {}
        self.delay = delay
        self.calls = 0
        self.running = 0
        self.max_running = 0
        self._lock = threading.Lock()

    def __call__(self, token_id: UUID, digest: str) -> VerifyResult:
        with self._lock:
            self.calls += 1
            self.running += 1
            self.max_running = max(self.max_running, self.running)
        try:
            time.sleep(self.delay)
        finally:
            with self._lock:
                self.running -= 1
        status = self.by_token.get(token_id, self.status)
        if status is TokenStatus.UNKNOWN:
            return VerifyResult(status, None)
        identity = AgentIdentity(token_id=token_id, agent="arquiagent-qa", org_id=ORG)
        return VerifyResult(status, identity)


def _burst(app: Any, scopes: list[dict[str, Any]]) -> list[int]:
    """Todas las peticiones a la vez en un mismo loop; devuelve el código HTTP de cada una."""

    async def one(scope: dict[str, Any]) -> int:
        sent: list[dict[str, Any]] = []

        async def receive() -> dict[str, Any]:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: dict[str, Any]) -> None:
            sent.append(message)

        await app(scope, receive, send)
        return int(sent[0]["status"])

    async def everything() -> list[int]:
        return list(await asyncio.gather(*(one(scope) for scope in scopes)))

    return asyncio.run(everything())


def test_concurrent_burst_cannot_bypass_the_failure_limit() -> None:
    """D37 con concurrencia: una ráfaga de una IP no sigue consultando la base tras el bloqueo.

    Solo las consultas que ya estaban en curso al décimo fallo terminan (a lo más
    VERIFY_CONCURRENCY - 1); el resto recibe 429 sin tocar la base.
    """
    verifier = _SlowVerifier(TokenStatus.UNKNOWN)
    app = TokenAuth(_Recorder(), verifier, FailureLimiter(clock=_Clock()))
    statuses = _burst(app, [_http(f"Bearer {new_token().token}") for _ in range(200)])
    assert MAX_FAILURES <= verifier.calls <= MAX_FAILURES + VERIFY_CONCURRENCY - 1
    assert statuses.count(401) == verifier.calls
    assert statuses.count(429) == 200 - verifier.calls
    assert verifier.max_running <= VERIFY_CONCURRENCY


def test_concurrent_valid_requests_wait_their_turn_instead_of_failing() -> None:
    """El tope de consultas simultáneas encola: con tokens válidos ninguna petición se rechaza."""
    verifier = _SlowVerifier(TokenStatus.OK)
    app = TokenAuth(_Recorder(), verifier, FailureLimiter(clock=_Clock()))
    statuses = _burst(app, [_http(f"Bearer {new_token().token}") for _ in range(50)])
    assert statuses == [200] * 50
    assert verifier.calls == 50
    assert verifier.max_running <= VERIFY_CONCURRENCY


def test_concurrent_burst_with_a_stale_token_is_limited_per_token() -> None:
    """D49 con concurrencia: la ráfaga de un token vencido se corta por token y no toca la IP."""
    stale, valid = new_token(), new_token()
    verifier = _SlowVerifier(TokenStatus.OK, by_token={stale.token_id: TokenStatus.EXPIRED})
    limiter = FailureLimiter(clock=_Clock())
    app = TokenAuth(_Recorder(), verifier, limiter, token_limiter=FailureLimiter(clock=_Clock()))
    statuses = _burst(app, [_http(f"Bearer {stale.token}") for _ in range(200)])
    assert MAX_FAILURES <= verifier.calls <= MAX_FAILURES + VERIFY_CONCURRENCY - 1
    assert statuses.count(401) == verifier.calls
    assert statuses.count(429) == 200 - verifier.calls
    assert limiter.blocked_for("203.0.113.7") == 0
    assert _burst(app, [_http(f"Bearer {valid.token}")]) == [200]


# ── D49: qué cuenta para el bloqueo por IP y qué cuenta por token ──

STALE = [TokenStatus.EXPIRED, TokenStatus.REVOKED, TokenStatus.OTHER_ORG]


@pytest.mark.parametrize("status", STALE)
def test_stale_known_token_counts_per_token_never_toward_the_ip(status: TokenStatus) -> None:
    """D49 (a, c): un token real pero vencido, revocado o de otra organización recibe 401 y cuenta
    para su propio límite; nunca bloquea la IP ni a los demás agentes detrás de ella."""
    stale, valid = new_token(), new_token()
    app, _, verifier, limiter = _app(_Verifier(by_token={stale.token_id: status}))
    statuses = [_run(app, _http(f"Bearer {stale.token}"))[0]["status"] for _ in range(15)]
    assert statuses == [401] * MAX_FAILURES + [429] * 5  # al décimo fallo se bloquea ese token
    assert len(verifier.calls) == MAX_FAILURES  # bloqueado, ya no consulta la base
    assert limiter.blocked_for("203.0.113.7") == 0
    assert _run(app, _http(f"Bearer {valid.token}"))[0]["status"] == 200
    # El bloqueo es del token, venga de donde venga.
    assert _run(app, _http(f"Bearer {stale.token}", ip="198.51.100.1"))[0]["status"] == 429


def test_ten_unknown_tokens_within_five_minutes_block_the_ip_for_fifteen_minutes() -> None:
    """D49 (b): los intentos de adivinar (tokens desconocidos) siguen bloqueando la IP."""
    clock = _Clock()
    valid = new_token()
    verifier = _Verifier(TokenStatus.UNKNOWN, by_token={valid.token_id: TokenStatus.OK})
    app, _, _, _ = _app(verifier, FailureLimiter(clock=clock))
    for _ in range(MAX_FAILURES):  # 10 fallos en 4 min
        assert _run(app, _http(f"Bearer {new_token().token}"))[0]["status"] == 401
        clock.now += 25
    blocked_at = clock.now - 25
    assert _run(app, _http(f"Bearer {valid.token}"))[0]["status"] == 429
    clock.now = blocked_at + 899
    assert _run(app, _http(f"Bearer {valid.token}"))[0]["status"] == 429
    clock.now = blocked_at + 900
    assert _run(app, _http(f"Bearer {valid.token}"))[0]["status"] == 200


def test_malformed_tokens_count_toward_the_ip_block() -> None:
    app, _, verifier, limiter = _app()
    for _ in range(MAX_FAILURES):
        assert _run(app, _http("Bearer no-es-un-token"))[0]["status"] == 401
    assert limiter.blocked_for("203.0.113.7") > 0
    assert verifier.calls == []


def test_missing_token_does_not_count_toward_the_ip_block() -> None:
    """D49 cuenta solo intentos de adivinar (desconocidos o malformados); sin token no es uno."""
    app, _, _, limiter = _app()
    for _ in range(15):
        assert _run(app, _http(None))[0]["status"] == 401
    assert limiter.blocked_for("203.0.113.7") == 0
    assert _run(app, _http(f"Bearer {new_token().token}"))[0]["status"] == 200


def test_auth_failures_are_logged_without_the_token(caplog: pytest.LogCaptureFixture) -> None:
    issued = new_token()
    app, _, _, _ = _app(_Verifier(TokenStatus.REVOKED))
    with caplog.at_level(logging.INFO, logger="arquiagent_mcp.auth"):
        _run(app, _http(f"Bearer {issued.token}"))
        _run(app, _http("Bearer basura-que-no-es-token"))
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert "motivo=revoked" in text and "motivo=malformed" in text
    assert "ip=203.0.113.7" in text
    assert str(issued.token_id) in text  # id público: sirve para saber qué token falló
    secret = _secret(issued.token)
    for leaked in (issued.token, secret, issued.sha256, "basura-que-no-es-token"):
        assert leaked not in text


def test_verifier_error_is_503_and_does_not_count_as_failure() -> None:
    clock = _Clock()
    limiter = FailureLimiter(clock=clock)
    app, inner, _, _ = _app(_Verifier(boom=True), limiter)
    for _ in range(12):
        sent = _run(app, _http(f"Bearer {new_token().token}"))
        assert sent[0]["status"] == 503
        assert b"secreto" not in b"".join(m.get("body", b"") for m in sent)
    assert limiter.blocked_for("203.0.113.7") == 0
    assert inner.scopes == []


def test_lifespan_passes_without_token() -> None:
    app, inner, _, _ = _app()
    _run(app, {"type": "lifespan"})
    assert [s["type"] for s in inner.scopes] == ["lifespan"]


def test_websocket_scope_is_closed_without_reaching_the_app() -> None:
    app, inner, _, _ = _app()
    sent = _run(app, {"type": "websocket", "path": "/mcp", "headers": []})
    assert sent == [{"type": "websocket.close", "code": 1008}]
    assert inner.scopes == []
