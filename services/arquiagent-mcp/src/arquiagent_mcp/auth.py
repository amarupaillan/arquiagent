"""Autenticación del transporte HTTP: un token de agente por servicio.

El servidor solo guarda el SHA-256 del token (`ARQUIAGENT_MCP_TOKEN_SHA256`); el token en claro
vive en el cliente (Raven) y en el gestor de secretos. Sin hash configurado el servicio no arranca
(falla cerrado).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

_HASH_RE = re.compile(r"^[0-9a-f]{64}$")
_AGENT_RE = re.compile(r"^[a-z][a-z0-9-]{2,39}$")

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]


class ConfigError(ValueError):
    """Configuración inválida. El servicio no arranca."""


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def validate_digest(value: str) -> str:
    value = value.strip().lower()
    if not _HASH_RE.fullmatch(value):
        raise ConfigError(
            "ARQUIAGENT_MCP_TOKEN_SHA256 debe ser un SHA-256 en hexadecimal (64 caracteres)"
        )
    return value


def validate_agent_name(value: str) -> str:
    if not _AGENT_RE.fullmatch(value):
        raise ConfigError(
            "ARQUIAGENT_MCP_AGENT debe ser minúsculas, dígitos y guiones (ej. arquiagent-qa)"
        )
    return value


def bearer_matches(authorization: str | None, expected_digest: str) -> bool:
    """True solo si el encabezado trae `Bearer <token>` cuyo SHA-256 coincide (tiempo constante)."""
    if not authorization or not authorization.startswith("Bearer "):
        return False
    presented = token_digest(authorization[len("Bearer ") :].strip())
    return hmac.compare_digest(presented, expected_digest)


class BearerAuth:
    """Middleware ASGI: exige el token en cada petición HTTP. Lifespan pasa sin cambios."""

    def __init__(
        self, app: Callable[[Scope, Receive, Send], Awaitable[None]], expected_digest: str
    ) -> None:
        self._app = app
        self._digest = validate_digest(expected_digest)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "lifespan":
            await self._app(scope, receive, send)
            return
        if scope["type"] != "http":  # websocket u otro: no hay ruta válida sin token
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        raw = headers.get(b"authorization")
        authorization = raw.decode("latin-1") if raw is not None else None
        if not bearer_matches(authorization, self._digest):
            body = json.dumps({"error": "unauthorized"}).encode()
            await send(
                {
                    "type": "http.response.start",
                    "status": 401,
                    "headers": [
                        (b"content-type", b"application/json"),
                        (b"www-authenticate", b"Bearer"),
                        (b"content-length", str(len(body)).encode()),
                    ],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return
        await self._app(scope, receive, send)
