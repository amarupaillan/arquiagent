"""Mínimo privilegio efectivo de agent_role en PostgreSQL (migración W17 sobre la de W09).

Solo comprueba permisos de la base: lo que el rol no puede leer o escribir, aunque el
código se equivoque. Requiere ARQUIAGENT_TEST_DATABASE_URL (se omite con motivo si falta).
"""

from __future__ import annotations

from typing import Any

import psycopg
import pytest
from mcp_support import _denied

# Lecturas que el agente no debe tener (columna o tabla).
DENIED_READS = [
    "select id from agent_task",
    "select input from agent_task",
    "select id from agent_action_log",
    "select id from render_job",
    "select id from render_batch",
    "select id from stroke",
    "select domain from source_allowlist",
    "select id from org",
    "select transcript from intent",
    "select snapshot_path from intent",
    "select payload from job",
    "select result from job",
    "select error from job",
    "select cost_usd from proposal",
    "select client_name from project",
    "select address from project",
    "select provider from cost_ledger",
    "select ref from cost_ledger",
    "select created_by from project",
    "select decided_by from proposal",
    "select price from catalog_item",
    "select confirmed_by from catalog_item",
    "select * from catalog_item",
    "select token_sha256 from private.agent_token",
    "select id, agent from private.agent_token",
]

ALLOWED_READS = [
    "select id, name, phase, settings from project",
    "select id, project_id, status, ops from proposal",
    "select id, project_id from intent",
    "select id, type, status, idem_key from job",
    "select usd, source, at from cost_ledger",
    "select id, doc, ops from revision",
    "select id, kind, name, license, provisional from asset",
    "select id, category, brand, model, sku, dims_mm, requirements, source_url, status "
    "from catalog_item",
    "select id, idem_key from proposal",
]


@pytest.mark.parametrize("sql", DENIED_READS)
def test_agent_cannot_read_restricted_table_or_column(
    agent_conn: psycopg.Connection[dict[str, Any]], sql: str
) -> None:
    _denied(agent_conn, sql, None)


@pytest.mark.parametrize("sql", ALLOWED_READS)
def test_agent_can_read_what_its_tools_need(
    agent_conn: psycopg.Connection[dict[str, Any]], sql: str
) -> None:
    agent_conn.execute(sql).fetchall()  # no debe lanzar
    agent_conn.rollback()


def test_agent_cannot_insert_confirmed_catalog_item(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "insert into catalog_item (org_id, category, status) values (%s, 'horno', 'confirmed')",
        (harness.own.org_id,),
    )


def test_agent_cannot_insert_a_catalog_price(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    """D36: el precio es costo interno; el agente no lo lee ni lo escribe."""
    _denied(
        agent_conn,
        "insert into catalog_item (org_id, category, price) values (%s, 'horno', %s)",
        (harness.own.org_id, '{"amount": 1, "currency": "CLP"}'),
    )


def test_agent_cannot_insert_non_provisional_asset(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "insert into asset (org_id, kind, name, source_url, license, storage_path, sha256, "
        "provisional) values (%s, 'texture', 'x', 'https://ejemplo.cl/x', 'CC0', 'p', %s, false)",
        (harness.own.org_id, "f" * 64),
    )


def test_agent_cannot_insert_proposal_for_another_org(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "insert into proposal (org_id, project_id, revision_id, source, ops) "
        "values (%s, %s, %s, 'agent:x', '[]')",
        (harness.other.org_id, harness.other.project_id, harness.other.revision_id),
    )


def test_agent_cannot_write_audit_log_for_another_org(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(
        agent_conn,
        "insert into agent_action_log (org_id, agent, tool, args) values (%s, 'x', 'x', '{}')",
        (harness.other.org_id,),
    )
