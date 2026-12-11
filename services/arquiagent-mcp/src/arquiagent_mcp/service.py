"""Despacho de herramientas: valida, abre transacción como `agent_role`, ejecuta y audita.

La identidad (agente y organización) llega del token verificado por `auth.TokenAuth` (D37). La
organización del token debe ser la del login de base del servidor (`private.agent_org_id()`); si
no coincide, la llamada se rechaza antes de ejecutar nada.

Cada llamada que llega a validar argumentos (ok, rechazada o fallida) deja una fila en
`agent_action_log` con el nombre del agente del token. La auditoría va en una transacción propia,
así que sobrevive al rollback de la herramienta. Lo que no tiene organización (login sin binding)
no puede auditarse porque `org_id` es obligatorio: en ese caso la llamada se rechaza y no se
ejecuta. Un nombre de herramienta desconocido no llega aquí (FastMCP lo rechaza antes).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import ValidationError

from arquiagent_mcp.auth import AgentIdentity
from arquiagent_mcp.tools import TOOLS, Ctx, DomainRejected, ToolSpec

log = logging.getLogger("arquiagent_mcp")

Connect = Callable[[], psycopg.Connection[dict[str, Any]]]

MAX_AUDIT_ARG_BYTES = 8_000
MAX_DEPTH = 32


class UnknownTool(Exception):
    pass


class InvalidArguments(Exception):
    pass


class ToolRejected(Exception):
    """Mensaje seguro para devolver al agente. Nunca incluye detalles internos de la base."""


class AgentService:
    def __init__(
        self,
        connect: Connect,
        tools: tuple[ToolSpec, ...] = TOOLS,
        asset_dir: Path | None = None,
    ) -> None:
        self._connect = connect
        self._tools = {t.name: t for t in tools}
        self._asset_dir = asset_dir

    @property
    def tool_names(self) -> tuple[str, ...]:
        return tuple(self._tools)

    def spec(self, name: str) -> ToolSpec:
        try:
            return self._tools[name]
        except KeyError as exc:
            raise UnknownTool(name) from exc

    def call(self, identity: AgentIdentity, name: str, raw_args: dict[str, Any]) -> dict[str, Any]:
        spec = self.spec(name)
        try:
            args = spec.args.model_validate(_checked_plain(raw_args))
            payload = args.model_dump(mode="json")
        except ValidationError as exc:
            self._audit_only(identity, name, {}, "rejected: invalid arguments")
            fields = "; ".join(
                f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors()
            )
            raise InvalidArguments(f"argumentos inválidos: {fields}") from exc
        except InvalidArguments as exc:
            self._audit_only(identity, name, {}, "rejected: invalid arguments")
            raise InvalidArguments(str(exc)) from exc
        try:
            with self._connect() as conn:
                org_id = _agent_org(conn, identity)
                ctx = Ctx(conn=conn, org_id=org_id, agent=identity.agent, asset_dir=self._asset_dir)
                result = spec.handler(ctx, args)
                _audit(conn, org_id, identity.agent, name, payload, "ok")
            return result
        except ToolRejected:
            raise  # organización del login o del token: ya trae su mensaje
        except DomainRejected as exc:
            self._audit_only(identity, name, payload, f"rejected: {exc}")
            raise ToolRejected(str(exc)) from exc
        except psycopg.Error as exc:
            # Permisos de agent_role, RLS o CHECK: el rechazo es el comportamiento esperado.
            log.warning("tool %s rechazada por la base: %s", name, type(exc).__name__)
            self._audit_only(identity, name, payload, f"error: {type(exc).__name__}")
            raise ToolRejected("la base rechazó la operación") from exc
        except Exception:
            log.exception("error interno en la herramienta %s", name)
            self._audit_only(identity, name, payload, "error: internal")
            raise ToolRejected("error interno; la llamada no se ejecutó") from None

    def _audit_only(
        self, identity: AgentIdentity, name: str, args: dict[str, Any], summary: str
    ) -> None:
        try:
            with self._connect() as conn:
                _audit(conn, _agent_org(conn, identity), identity.agent, name, args, summary)
        except ToolRejected:
            # Login sin organización u organización distinta: ese mensaje es el que corresponde.
            raise
        except psycopg.Error:
            log.error("no se pudo registrar en agent_action_log la llamada %s", name)
            raise ToolRejected("no se pudo registrar la llamada; no se ejecutó nada") from None


def _checked_plain(value: Any, depth: int = 0) -> Any:
    """Rechaza NUL (no admitido en texto de Postgres) y anidación excesiva antes de la base."""
    if depth > MAX_DEPTH:
        raise InvalidArguments("argumentos demasiado anidados")
    if isinstance(value, str):
        if "\x00" in value:
            raise InvalidArguments("argumentos con caracteres no admitidos")
        return value
    if isinstance(value, dict):
        return {str(k): _checked_plain(v, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [_checked_plain(v, depth + 1) for v in value]
    return value


def _agent_org(conn: psycopg.Connection[dict[str, Any]], identity: AgentIdentity) -> UUID:
    """Organización del login de base; debe ser la del token (D37, defensa en profundidad).

    `private.agent_token_check` ya rechaza un token de otra organización en el middleware; este
    control cubre una identidad que llegue por otro camino.
    """
    row = conn.execute("select private.agent_org_id() as org_id").fetchone()
    org_id = None if row is None else row["org_id"]
    if org_id is None:
        raise ToolRejected("este login de agente no tiene organización asignada")
    if UUID(str(org_id)) != identity.org_id:
        log.warning(
            "identidad de otra organización: agent=%s id_publico=%s",
            identity.agent,
            identity.token_id,
        )
        raise ToolRejected("el token del agente es de otra organización que este servidor")
    return identity.org_id


def _audit(
    conn: psycopg.Connection[dict[str, Any]],
    org_id: UUID,
    agent: str,
    tool: str,
    args: dict[str, Any],
    summary: str,
) -> None:
    stored = _bounded_args(args)
    conn.execute(
        "insert into agent_action_log (org_id, agent, tool, args, result_summary) "
        "values (%s, %s, %s, %s, %s)",
        (org_id, agent, tool, Jsonb(stored), summary[:500]),
    )


def _bounded_args(args: dict[str, Any]) -> dict[str, Any]:
    """Argumentos completos si caben; si no, metadatos (no guardar 4 MiB por llamada)."""
    encoded = json.dumps(args, default=str, ensure_ascii=False)
    if len(encoded.encode("utf-8")) <= MAX_AUDIT_ARG_BYTES:
        return args
    return {"_truncated": True, "bytes": len(encoded.encode("utf-8")), "keys": sorted(args)}


def connect_factory(dsn: str) -> Connect:
    def connect() -> psycopg.Connection[dict[str, Any]]:
        return psycopg.connect(dsn, row_factory=dict_row)

    return connect
