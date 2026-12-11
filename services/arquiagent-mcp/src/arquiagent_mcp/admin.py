"""Emisión y revocación de tokens de agente (D37). Solo en el servidor; nunca es herramienta MCP.

Uso (en el servidor de trabajo, con la conexión de administración, dueña de las tablas):

    ARQUIAGENT_ADMIN_DATABASE_URL=... uv run python -m arquiagent_mcp.admin issue \\
        --org <uuid> --agent arquiagent-qa
    ... revoke --id <uuid del token>
    ... list [--org <uuid>]

`issue` imprime el token en stdout una sola vez (para pasarlo al gestor de secretos del agente) y
el resto en stderr. La base solo recibe el SHA-256. Emitir un token nuevo revoca el anterior del
mismo agente. Ningún comando imprime hashes.
"""

from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, TextIO
from uuid import UUID

import psycopg
from psycopg.rows import dict_row

from arquiagent_mcp.auth import ConfigError, new_token, validate_agent_name

ADMIN_DSN_ENV = "ARQUIAGENT_ADMIN_DATABASE_URL"
MAX_DAYS = 90


@dataclass(frozen=True)
class IssuedAgentToken:
    token_id: UUID
    token: str
    agent: str
    org_id: UUID
    expires_at: datetime


def issue_token(
    conn: psycopg.Connection[dict[str, Any]], org_id: UUID, agent: str, days: int = MAX_DAYS
) -> IssuedAgentToken:
    """Genera el token (32 bytes aleatorios) y registra solo su hash. Revoca el anterior."""
    agent = validate_agent_name(agent)
    issued = new_token()
    row = conn.execute(
        "select private.agent_token_issue(%s, %s, %s, %s, %s) as expires_at",
        (issued.token_id, org_id, agent, issued.sha256, days),
    ).fetchone()
    assert row is not None
    return IssuedAgentToken(issued.token_id, issued.token, agent, org_id, row["expires_at"])


def revoke_token(conn: psycopg.Connection[dict[str, Any]], token_id: UUID) -> bool:
    """True si el token estaba vigente y quedó revocado."""
    row = conn.execute("select private.agent_token_revoke(%s) as revoked", (token_id,)).fetchone()
    return bool(row is not None and row["revoked"])


def list_tokens(
    conn: psycopg.Connection[dict[str, Any]], org_id: UUID | None = None
) -> list[dict[str, Any]]:
    """Tokens sin hash: id, organización, agente, fechas y revocación."""
    if org_id is None:
        return conn.execute(
            "select id, org_id, agent, created_at, expires_at, revoked_at from private.agent_token "
            "order by created_at"
        ).fetchall()
    return conn.execute(
        "select id, org_id, agent, created_at, expires_at, revoked_at from private.agent_token "
        "where org_id = %s order by created_at",
        (org_id,),
    ).fetchall()


def _state(row: Mapping[str, Any], now: datetime) -> str:
    if row["revoked_at"] is not None:
        return "revocado"
    return "vencido" if row["expires_at"] <= now else "vigente"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m arquiagent_mcp.admin",
        description=f"Tokens de agente de arquiagent-mcp. Requiere {ADMIN_DSN_ENV}.",
    )
    sub = parser.add_subparsers(dest="command", required=True)
    issue = sub.add_parser("issue", help="emite un token (revoca el anterior del agente)")
    issue.add_argument("--org", required=True, type=UUID)
    issue.add_argument("--agent", required=True)
    issue.add_argument("--days", type=int, default=MAX_DAYS, help="vigencia, 1 a 90 días")
    revoke = sub.add_parser("revoke", help="revoca un token por su id")
    revoke.add_argument("--id", required=True, type=UUID)
    listing = sub.add_parser("list", help="lista tokens (sin hashes)")
    listing.add_argument("--org", type=UUID)
    return parser


def main(
    argv: Sequence[str] | None = None,
    *,
    env: Mapping[str, str] | None = None,
    stdout: TextIO | None = None,
    stderr: TextIO | None = None,
) -> int:
    out = stdout or sys.stdout
    err = stderr or sys.stderr
    args = _parser().parse_args(argv)
    dsn = (os.environ if env is None else env).get(ADMIN_DSN_ENV, "").strip()
    if not dsn:
        print(f"falta {ADMIN_DSN_ENV} (conexión de administración del servidor)", file=err)
        return 2
    try:
        if args.command == "issue":
            with psycopg.connect(dsn, row_factory=dict_row) as conn:
                issued = issue_token(conn, args.org, args.agent, args.days)
            # Fuera del bloque: el token se muestra solo después del commit.
            print(issued.token, file=out)
            print(
                f"token {issued.token_id} para {issued.agent} (organización {issued.org_id}),"
                f" vence {issued.expires_at.isoformat()}. Se muestra una sola vez: guárdalo"
                " en el gestor de secretos del agente. El anterior de este agente quedó"
                " revocado.",
                file=err,
            )
            return 0
        with psycopg.connect(dsn, row_factory=dict_row) as conn:
            if args.command == "revoke":
                if revoke_token(conn, args.id):
                    print(f"token {args.id} revocado", file=out)
                    return 0
                print(f"token {args.id} no existe o ya estaba revocado", file=err)
                return 1
            now = conn.execute("select now() as now").fetchone()
            assert now is not None
            for row in list_tokens(conn, args.org):
                print(
                    f"{row['id']}  {row['agent']}  org={row['org_id']}  "
                    f"creado={row['created_at']:%Y-%m-%d}  vence={row['expires_at']:%Y-%m-%d}  "
                    f"{_state(row, now['now'])}",
                    file=out,
                )
            return 0
    except (ConfigError, psycopg.Error) as exc:
        print(f"error: {exc}", file=err)
        return 1


if __name__ == "__main__":  # pragma: no cover - entrada de la CLI
    raise SystemExit(main())
