"""Fixtures de base de datos. Requieren ARQUIAGENT_TEST_DATABASE_URL (PostgreSQL 17 con privilegio
CREATE DATABASE y CREATE ROLE). Sin la variable, las pruebas que la usan se omiten con motivo.

Cada sesión crea una base temporal con el stub de Supabase y las migraciones de supabase/, un
login de agente (miembro de agent_role) y el vínculo login -> organización, y lo borra al final.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg
import pytest
from psycopg import sql
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

REPO = Path(__file__).resolve().parents[3]
SUPABASE = REPO / "supabase"
ADMIN_ENV = "ARQUIAGENT_TEST_DATABASE_URL"


@dataclass(frozen=True)
class Tenant:
    org_id: str
    project_id: str
    revision_id: str


@dataclass(frozen=True)
class Harness:
    agent_dsn: str
    admin_dsn: str
    agent_login: str
    own: Tenant
    other: Tenant


def _ddl(*parts: sql.Composable) -> sql.Composed:
    """DDL armado con psycopg.sql: identificadores y literales citados, nunca texto interpolado."""
    return sql.Composed(list(parts))


def _insert_tenant(conn: psycopg.Connection[Any], name: str) -> Tenant:
    org = conn.execute("insert into org (name) values (%s) returning id", (name,)).fetchone()
    assert org is not None
    project = conn.execute(
        "insert into project (org_id, name) values (%s, %s) returning id", (org["id"], name)
    ).fetchone()
    assert project is not None
    revision = conn.execute(
        "insert into revision (org_id, project_id, kind, seq, doc) "
        "values (%s, %s, 'plan', 1, '{\"units\":\"mm\"}'::jsonb) returning id",
        (org["id"], project["id"]),
    ).fetchone()
    assert revision is not None
    return Tenant(str(org["id"]), str(project["id"]), str(revision["id"]))


@pytest.fixture(scope="session")
def harness() -> Iterator[Harness]:
    admin_url = os.environ.get(ADMIN_ENV, "").strip()
    if not admin_url:
        pytest.skip(f"{ADMIN_ENV} no definida: se omiten las pruebas con PostgreSQL")
    tag = uuid.uuid4().hex[:12]
    db_name = f"mcp_{tag}"
    login = f"arquiagent_mcp_{tag}"
    password = uuid.uuid4().hex
    with psycopg.connect(admin_url, autocommit=True) as admin:
        admin.execute(_ddl(sql.SQL("create database "), sql.Identifier(db_name)))
    admin_dsn = make_conninfo(admin_url, dbname=db_name)
    agent_dsn = make_conninfo(admin_url, dbname=db_name, user=login, password=password)
    try:
        with psycopg.connect(admin_dsn, autocommit=True, row_factory=dict_row) as conn:
            conn.execute((SUPABASE / "tests" / "fixtures" / "supabase-stub.sql").read_text("utf-8"))
            for path in sorted((SUPABASE / "migrations").glob("*.sql")):
                conn.execute(path.read_text("utf-8"))
            # El rol agent_role lo crea la migración; el login del servicio es miembro de él.
            conn.execute(
                _ddl(
                    sql.SQL("create role "),
                    sql.Identifier(login),
                    sql.SQL(" login password "),
                    sql.Literal(password),
                    sql.SQL(" in role agent_role"),
                )
            )
            own = _insert_tenant(conn, "Techline prueba")
            other = _insert_tenant(conn, "Otra organización")
            conn.execute(
                "insert into private.agent_org_binding (role_name, org_id) values (%s, %s)",
                (login, own.org_id),
            )
        yield Harness(agent_dsn, admin_dsn, login, own, other)
    finally:
        with psycopg.connect(admin_url, autocommit=True) as admin:
            admin.execute(
                _ddl(
                    sql.SQL("drop database if exists "),
                    sql.Identifier(db_name),
                    sql.SQL(" with (force)"),
                )
            )
            admin.execute(_ddl(sql.SQL("drop role if exists "), sql.Identifier(login)))


@pytest.fixture
def agent_conn(harness: Harness) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """Conexión como el login del agente. Cada prueba se revierte."""
    conn = psycopg.connect(harness.agent_dsn, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()


@pytest.fixture
def admin_conn(harness: Harness) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    conn = psycopg.connect(harness.admin_dsn, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.rollback()
        conn.close()
