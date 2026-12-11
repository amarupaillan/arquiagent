"""Fixtures compartidas. Las pruebas de base de datos necesitan ARQUIAGENT_TEST_DATABASE_URL, que
apunta a un PostgreSQL 17 de prueba (con privilegio CREATE DATABASE). Cada prueba crea una base
temporal, aplica el stub de Supabase y las migraciones de supabase/, y la borra al final."""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import psycopg
import pytest
from psycopg.types.json import Jsonb

from tests.support import plant_doc

REPO = Path(__file__).resolve().parents[3]
SUPABASE = REPO / "supabase"
ADMIN_URL_ENV = "ARQUIAGENT_TEST_DATABASE_URL"


def _with_dbname(url: str, name: str) -> str:
    head, _, _ = url.rpartition("/")
    return f"{head}/{name}"


@dataclass(frozen=True)
class SeededDb:
    url: str
    org_id: str
    project_id: str
    revision_id: str


@pytest.fixture
def admin_url() -> str:
    url = os.environ.get(ADMIN_URL_ENV, "").strip()
    if not url:
        pytest.skip(f"{ADMIN_URL_ENV} no definida: se omiten las pruebas con PostgreSQL")
    return url


@pytest.fixture
def seeded(admin_url: str) -> Iterator[SeededDb]:
    name = f"cadw_{uuid.uuid4().hex[:12]}"
    with psycopg.connect(admin_url, autocommit=True) as admin:
        admin.execute(f'create database "{name}"')
    url = _with_dbname(admin_url, name)
    try:
        with psycopg.connect(url, autocommit=True) as conn:
            conn.execute((SUPABASE / "tests" / "fixtures" / "supabase-stub.sql").read_text("utf-8"))
            for path in sorted((SUPABASE / "migrations").glob("*.sql")):
                conn.execute(path.read_text("utf-8"))
            org = conn.execute(
                "insert into org (name) values ('Techline prueba') returning id"
            ).fetchone()
            assert org is not None
            project = conn.execute(
                "insert into project (org_id, name) values (%s, 'Cocina prueba') returning id",
                (org[0],),
            ).fetchone()
            assert project is not None
            plant = plant_doc()
            revision = conn.execute(
                "insert into revision (org_id, project_id, kind, seq, doc) "
                "values (%s, %s, 'plan', 1, %s) returning id",
                (org[0], project[0], Jsonb(plant)),
            ).fetchone()
            assert revision is not None
            yield SeededDb(
                url=url,
                org_id=str(org[0]),
                project_id=str(project[0]),
                revision_id=str(revision[0]),
            )
    finally:
        with psycopg.connect(admin_url, autocommit=True) as admin:
            admin.execute(f'drop database if exists "{name}" with (force)')
