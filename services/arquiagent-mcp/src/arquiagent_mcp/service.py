"""Despacho de herramientas: valida, abre transacción como `agent_role`, ejecuta y audita.

Cada llamada (ok, rechazada o fallida) deja una fila en `agent_action_log`. La auditoría va en
una transacción propia, así que sobrevive al rollback de la herramienta.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import ValidationError

from arquiagent_mcp.tools import TOOLS, Ctx, DomainRejected, ToolSpec

log = logging.getLogger("arquiagent_mcp")

Connect = Callable[[], psycopg.Connection[dict[str, Any]]]


class UnknownTool(Exception):
    pass


class InvalidArguments(Exception):
    pass


class ToolRejected(Exception):
    """Mensaje seguro para devolver al agente. No incluye detalles internos de la base."""


class AgentService:
    def __init__(self, agent: str, connect: Connect, tools: tuple[ToolSpec, ...] = TOOLS) -> None:
        self._agent = agent
        self._connect = connect
        self._tools = {t.name: t for t in tools}

    @property
    def tool_names(self) -> tuple[str, ...]:
        return tuple(self._tools)

    def spec(self, name: str) -> ToolSpec:
        try:
            return self._tools[name]
        except KeyError as exc:
            raise UnknownTool(name) from exc

    def call(self, name: str, raw_args: dict[str, Any]) -> dict[str, Any]:
        spec = self.spec(name)
        try:
            args = spec.args.model_validate(raw_args)
        except ValidationError as exc:
            self._audit_only(name, raw_args, "rejected: invalid arguments")
            fields = ", ".join(".".join(str(p) for p in e["loc"]) for e in exc.errors())
            raise InvalidArguments(f"argumentos inválidos: {fields}") from exc
        payload = args.model_dump(mode="json")
        try:
            with self._connect() as conn:
                org_id = _agent_org(conn)
                result = spec.handler(Ctx(conn=conn, org_id=org_id, agent=self._agent), args)
                _audit(conn, org_id, self._agent, name, payload, "ok")
            return result
        except DomainRejected as exc:
            self._audit_only(name, payload, f"rejected: {exc}")
            raise ToolRejected(str(exc)) from exc
        except psycopg.Error as exc:
            # Permisos de agent_role, RLS o CHECK: el rechazo es el comportamiento esperado.
            log.warning("tool %s rechazada por la base: %s", name, type(exc).__name__)
            self._audit_only(name, payload, f"error: {type(exc).__name__}")
            raise ToolRejected("la base rechazó la operación") from exc

    def _audit_only(self, name: str, args: dict[str, Any], summary: str) -> None:
        try:
            with self._connect() as conn:
                _audit(conn, _agent_org(conn), self._agent, name, args, summary)
        except psycopg.Error:
            log.error("no se pudo registrar en agent_action_log la llamada %s", name)
            raise ToolRejected("no se pudo registrar la llamada; no se ejecutó nada") from None


def _agent_org(conn: psycopg.Connection[dict[str, Any]]) -> UUID:
    row = conn.execute("select private.agent_org_id() as org_id").fetchone()
    org_id = None if row is None else row["org_id"]
    if org_id is None:
        raise ToolRejected("este login de agente no tiene organización asignada")
    return UUID(str(org_id))


def _audit(
    conn: psycopg.Connection[dict[str, Any]],
    org_id: UUID,
    agent: str,
    tool: str,
    args: dict[str, Any],
    summary: str,
) -> None:
    conn.execute(
        "insert into agent_action_log (org_id, agent, tool, args, result_summary) "
        "values (%s, %s, %s, %s, %s)",
        (org_id, agent, tool, Jsonb(args), summary[:500]),
    )


def connect_factory(dsn: str) -> Connect:
    def connect() -> psycopg.Connection[dict[str, Any]]:
        return psycopg.connect(dsn, row_factory=dict_row)

    return connect
