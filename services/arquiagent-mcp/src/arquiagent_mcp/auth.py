"""Autenticación de agentes en el transporte HTTP (D37).

- Un token por agente: `aqm_<id>_<secreto>`. El id es público (32 hex, para buscar la fila y
  auditar); el secreto son 32 bytes aleatorios generados en el servidor (`admin.py`).
- La base guarda solo el SHA-256 del token completo (`private.agent_token`). El token vence a los
  90 días y se puede revocar. La comparación del hash la hace `private.agent_token_check` en
  tiempo constante; agent_role nunca lee los hashes.
- El token define la identidad del agente (nombre y organización). La organización debe ser la
  del login de base del servidor: cada consulta corre con RLS de esa organización.
- Límite de intentos en el propio servidor: 10 fallos por IP en 5 min bloquean esa IP 15 min.
  Las verificaciones van por turnos (`VERIFY_CONCURRENCY`) y cada una vuelve a mirar el bloqueo
  justo antes de consultar la base: una ráfaga concurrente no se salta el límite.
- Cada fallo queda en el log `arquiagent_mcp.auth` con motivo, IP e id público del token
  (`id_publico`). Nunca el token, el secreto ni su hash.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import math
import re
import secrets
import threading
import time
from collections import deque
from collections.abc import Awaitable, Callable, MutableMapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any
from uuid import UUID, uuid4

import anyio
import psycopg
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.auth.provider import AccessToken
from starlette.authentication import AuthCredentials

log = logging.getLogger("arquiagent_mcp.auth")

TOKEN_PREFIX = "aqm_"
TOKEN_SECRET_BYTES = 32
_TOKEN_RE = re.compile(r"aqm_([0-9a-f]{32})_([A-Za-z0-9_-]{43})")
_AGENT_RE = re.compile(r"[a-z][a-z0-9-]{2,39}")
_IP_SAFE = re.compile(r"[^0-9A-Za-z.:%-]")

# Clave del scope ASGI donde el middleware deja la identidad autenticada del agente.
IDENTITY_SCOPE_KEY = "arquiagent.identity"

MAX_FAILURES = 10
FAILURE_WINDOW_S = 300.0
BLOCK_S = 900.0
# Consultas de verificación a la base al mismo tiempo (todas las IPs). Acota las conexiones que
# abre una ráfaga y no le quita hilos a las herramientas.
VERIFY_CONCURRENCY = 4

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]
Connect = Callable[[], psycopg.Connection[dict[str, Any]]]


class ConfigError(ValueError):
    """Configuración inválida. El servicio no arranca."""


def validate_agent_name(value: str) -> str:
    if not _AGENT_RE.fullmatch(value):
        raise ConfigError("nombre de agente: minúsculas, dígitos y guiones (ej. arquiagent-qa)")
    return value


# ── Tokens ──────────────────────────────────────────────────


@dataclass(frozen=True)
class IssuedToken:
    token_id: UUID
    token: str
    sha256: str


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_token() -> IssuedToken:
    """Token nuevo: id público + 32 bytes aleatorios (`secrets`). Solo el hash va a la base."""
    token_id = uuid4()
    raw = secrets.token_bytes(TOKEN_SECRET_BYTES)
    secret = base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
    token = f"{TOKEN_PREFIX}{token_id.hex}_{secret}"
    return IssuedToken(token_id=token_id, token=token, sha256=token_digest(token))


def parse_token(token: str) -> tuple[UUID, str] | None:
    """(id público, SHA-256 del token) si el formato es válido; None si no."""
    match = _TOKEN_RE.fullmatch(token)
    if match is None:
        return None
    return UUID(hex=match.group(1)), token_digest(token)


@dataclass(frozen=True)
class AgentIdentity:
    token_id: UUID
    agent: str
    org_id: UUID


class TokenStatus(StrEnum):
    OK = "ok"
    REVOKED = "revoked"
    EXPIRED = "expired"
    OTHER_ORG = "other_org"
    UNKNOWN = "unknown"
    MALFORMED = "malformed"
    MISSING = "missing"


@dataclass(frozen=True)
class VerifyResult:
    status: TokenStatus
    identity: AgentIdentity | None


Verifier = Callable[[UUID, str], VerifyResult]


class DbTokenVerifier:
    """Verifica con `private.agent_token_check` usando el login del agente (agent_role)."""

    def __init__(self, connect: Connect) -> None:
        self._connect = connect

    def __call__(self, token_id: UUID, digest: str) -> VerifyResult:
        with self._connect() as conn:
            row = conn.execute(
                "select agent, org_id, status from private.agent_token_check(%s, %s)",
                (token_id, digest),
            ).fetchone()
        if row is None:
            return VerifyResult(TokenStatus.UNKNOWN, None)
        identity = AgentIdentity(token_id, str(row["agent"]), UUID(str(row["org_id"])))
        return VerifyResult(TokenStatus(str(row["status"])), identity)


# ── Límite de intentos ──────────────────────────────────────


@dataclass(frozen=True)
class Limits:
    max_failures: int
    window_s: float
    block_s: float


class FailureLimiter:
    """D37: `max_failures` fallos de una IP dentro de `window_s` la bloquean `block_s` segundos.

    En memoria del proceso (un reinicio limpia los bloqueos). La memoria está acotada a
    `max_tracked` IPs: primero se descartan entradas vencidas y luego las más antiguas.
    """

    def __init__(
        self,
        *,
        max_failures: int = MAX_FAILURES,
        window_s: float = FAILURE_WINDOW_S,
        block_s: float = BLOCK_S,
        clock: Callable[[], float] = time.monotonic,
        max_tracked: int = 10_000,
    ) -> None:
        self._max_failures = max_failures
        self._window_s = window_s
        self._block_s = block_s
        self._clock = clock
        self._max_tracked = max_tracked
        self._failures: dict[str, deque[float]] = {}
        self._blocked: dict[str, float] = {}
        self._lock = threading.Lock()

    def blocked_for(self, ip: str) -> float:
        """Segundos de bloqueo que le quedan a la IP (0 si no está bloqueada)."""
        with self._lock:
            until = self._blocked.get(ip)
            if until is None:
                return 0.0
            remaining = until - self._clock()
            if remaining <= 0:
                del self._blocked[ip]
                return 0.0
            return remaining

    def record_failure(self, ip: str) -> bool:
        """Registra un fallo. True si este fallo dejó bloqueada a la IP."""
        with self._lock:
            now = self._clock()
            if self._blocked.get(ip, 0.0) > now:
                return False
            window = self._failures.setdefault(ip, deque())
            while window and window[0] <= now - self._window_s:
                window.popleft()
            window.append(now)
            if len(window) >= self._max_failures:
                del self._failures[ip]
                self._blocked[ip] = now + self._block_s
                return True
            if self.tracked() > self._max_tracked:
                self._evict(now)
            return False

    @property
    def limits(self) -> Limits:
        return Limits(self._max_failures, self._window_s, self._block_s)

    def tracked(self) -> int:
        return len(self._failures) + len(self._blocked)

    def _evict(self, now: float) -> None:
        for ip in [ip for ip, until in self._blocked.items() if until <= now]:
            del self._blocked[ip]
        for ip in [
            ip for ip, w in self._failures.items() if not w or w[-1] <= now - self._window_s
        ]:
            del self._failures[ip]
        while self.tracked() > self._max_tracked and self._failures:
            del self._failures[next(iter(self._failures))]
        while self.tracked() > self._max_tracked and self._blocked:
            del self._blocked[next(iter(self._blocked))]


# ── Middleware ASGI ─────────────────────────────────────────


class _IpBlocked(Exception):
    """La IP quedó bloqueada mientras la petición esperaba turno para verificar."""

    def __init__(self, remaining: float) -> None:
        super().__init__()
        self.remaining = remaining


class TokenAuth:
    """Exige un token de agente válido en cada petición HTTP. Lifespan pasa sin cambios.

    La IP sale de `scope["client"]`: detrás de Caddy, uvicorn la toma de X-Forwarded-For solo
    si la conexión viene de 127.0.0.1 o ::1 (`forwarded_allow_ips` por defecto).
    """

    def __init__(
        self,
        app: ASGIApp,
        verifier: Verifier,
        limiter: FailureLimiter,
        *,
        verify_concurrency: int = VERIFY_CONCURRENCY,
    ) -> None:
        self._app = app
        self._verifier = verifier
        self._limiter = limiter
        # Hilos propios para verificar: una ráfaga espera aquí, no en el pool de las herramientas.
        self._verify_slots = anyio.CapacityLimiter(verify_concurrency)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "lifespan":
            await self._app(scope, receive, send)
            return
        if scope["type"] != "http":  # websocket u otro: no hay ruta válida
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            return
        ip = _client_ip(scope)
        remaining = self._limiter.blocked_for(ip)
        if remaining > 0:
            await _deny(send, 429, "too_many_failures", retry_after=math.ceil(remaining))
            return
        token_id: UUID | None = None
        try:
            status, identity, token_id = await self._authenticate(scope, ip)
        except _IpBlocked as late:  # se bloqueó mientras esperaba turno
            await _deny(send, 429, "too_many_failures", retry_after=math.ceil(late.remaining))
            return
        except Exception as exc:  # base caída u otro error: no cuenta como fallo del cliente
            log.error("verificación de acceso no disponible: %s", type(exc).__name__)
            await _deny(send, 503, "unavailable")
            return
        if status is not TokenStatus.OK or identity is None:
            blocked = self._limiter.record_failure(ip)
            log.warning(
                "autenticación rechazada: motivo=%s ip=%s id_publico=%s",
                status.value,
                ip,
                token_id or "-",
            )
            if blocked:
                limits = self._limiter.limits
                log.warning(
                    "ip bloqueada %d s tras %d fallos en %d s: ip=%s",
                    limits.block_s,
                    limits.max_failures,
                    limits.window_s,
                    ip,
                )
            await _deny(send, 401, "unauthorized")
            return
        scope[IDENTITY_SCOPE_KEY] = identity
        # El SDK ata cada sesión MCP al principal que la creó (cliente + sujeto). El campo
        # `token` lleva el id público, no el secreto.
        scope["user"] = AuthenticatedUser(
            AccessToken(
                token=str(identity.token_id),
                client_id=identity.agent,
                scopes=[],
                subject=str(identity.token_id),
            )
        )
        scope["auth"] = AuthCredentials([])
        await self._app(scope, receive, send)

    async def _authenticate(
        self, scope: Scope, ip: str
    ) -> tuple[TokenStatus, AgentIdentity | None, UUID | None]:
        authorization = _header(scope, b"authorization")
        if authorization is None:
            return TokenStatus.MISSING, None, None
        if not authorization.startswith("Bearer "):
            return TokenStatus.MALFORMED, None, None
        parsed = parse_token(authorization[len("Bearer ") :].strip())
        if parsed is None:
            return TokenStatus.MALFORMED, None, None
        token_id, digest = parsed
        result = await anyio.to_thread.run_sync(
            self._verify_unless_blocked, ip, token_id, digest, limiter=self._verify_slots
        )
        return result.status, result.identity, token_id

    def _verify_unless_blocked(self, ip: str, token_id: UUID, digest: str) -> VerifyResult:
        """Corre en un hilo con turno. Si la IP se bloqueó mientras esperaba, no consulta."""
        remaining = self._limiter.blocked_for(ip)
        if remaining > 0:
            raise _IpBlocked(remaining)
        return self._verifier(token_id, digest)


def _header(scope: Scope, name: bytes) -> str | None:
    for key, value in scope.get("headers", []):
        if key.lower() == name:
            return bytes(value).decode("latin-1")
    return None


def _client_ip(scope: Scope) -> str:
    client = scope.get("client")
    host = str(client[0]) if client else ""
    return _IP_SAFE.sub("", host)[:64] or "desconocida"


async def _deny(send: Send, status: int, error: str, *, retry_after: int | None = None) -> None:
    body = json.dumps({"error": error}).encode()
    headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode()),
    ]
    if status == 401:
        headers.append((b"www-authenticate", b"Bearer"))
    if retry_after is not None:
        headers.append((b"retry-after", str(retry_after).encode()))
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})
