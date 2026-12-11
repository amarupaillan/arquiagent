"""Tokens de agente contra PostgreSQL (D37). Se omiten sin ARQUIAGENT_TEST_DATABASE_URL.

Reglas: solo se guarda el hash; vence a los 90 días como máximo; se puede revocar; un token
vigente por agente; el token de otra organización no sirve; agent_role no lee hashes ni emite.
"""

from __future__ import annotations

import io
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from arquiagent_mcp.admin import issue_token, list_tokens, main, revoke_token
from arquiagent_mcp.auth import DbTokenVerifier, TokenStatus, parse_token, token_digest
from arquiagent_mcp.service import connect_factory
from mcp_support import _denied
from psycopg.rows import dict_row


@pytest.fixture
def admin(harness: Any) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """Conexión de administración (dueña de las tablas) en autocommit: el verificador usa otra."""
    conn = psycopg.connect(harness.admin_dsn, autocommit=True, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.close()


@pytest.fixture
def verify(harness: Any) -> DbTokenVerifier:
    return DbTokenVerifier(connect_factory(harness.agent_dsn))


def _agent() -> str:
    return f"agente-{uuid4().hex[:8]}"


def _check(verify: DbTokenVerifier, token: str) -> TokenStatus:
    parsed = parse_token(token)
    assert parsed is not None
    return verify(*parsed).status


def test_issued_token_is_stored_only_as_its_sha256(
    admin: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    issued = issue_token(admin, UUID(harness.own.org_id), _agent())
    row = admin.execute(
        "select * from private.agent_token where id = %s", (issued.token_id,)
    ).fetchone()
    assert row is not None
    assert row["token_sha256"] == token_digest(issued.token)
    secret = issued.token[len("aqm_") + 33 :]  # base64url incluye `_`: no partir por `_`
    assert len(secret) == 43
    for value in row.values():
        assert issued.token not in str(value) and secret not in str(value)


def test_valid_token_maps_to_the_agent_and_its_org(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    agent = _agent()
    issued = issue_token(admin, UUID(harness.own.org_id), agent)
    parsed = parse_token(issued.token)
    assert parsed is not None
    result = verify(*parsed)
    assert result.status is TokenStatus.OK
    assert result.identity is not None
    assert result.identity.agent == agent
    assert result.identity.org_id == UUID(harness.own.org_id)
    assert result.identity.token_id == issued.token_id


def test_wrong_secret_for_a_known_id_is_unknown(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    issued = issue_token(admin, UUID(harness.own.org_id), _agent())
    forged = f"aqm_{issued.token_id.hex}_{'A' * 43}"
    parsed = parse_token(forged)
    assert parsed is not None
    result = verify(*parsed)
    assert result.status is TokenStatus.UNKNOWN and result.identity is None


def test_expired_token_is_rejected(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    issued = issue_token(admin, UUID(harness.own.org_id), _agent())
    admin.execute(
        "update private.agent_token set created_at = now() - interval '91 days', "
        "expires_at = now() - interval '1 day' where id = %s",
        (issued.token_id,),
    )
    assert _check(verify, issued.token) is TokenStatus.EXPIRED


def test_revoked_token_is_rejected(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    issued = issue_token(admin, UUID(harness.own.org_id), _agent())
    assert _check(verify, issued.token) is TokenStatus.OK
    assert revoke_token(admin, issued.token_id) is True
    assert _check(verify, issued.token) is TokenStatus.REVOKED
    assert revoke_token(admin, issued.token_id) is False  # ya no estaba vigente


def test_token_of_another_org_is_rejected_by_this_login(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    """El login de base del servidor es de la organización propia: un token ajeno no sirve."""
    issued = issue_token(admin, UUID(harness.other.org_id), _agent())
    assert _check(verify, issued.token) is TokenStatus.OTHER_ORG


def test_new_token_revokes_the_previous_one(
    admin: psycopg.Connection[dict[str, Any]], harness: Any, verify: DbTokenVerifier
) -> None:
    agent = _agent()
    first = issue_token(admin, UUID(harness.own.org_id), agent)
    second = issue_token(admin, UUID(harness.own.org_id), agent)
    assert _check(verify, first.token) is TokenStatus.REVOKED
    assert _check(verify, second.token) is TokenStatus.OK
    active = admin.execute(
        "select count(*) as n from private.agent_token where agent = %s and revoked_at is null",
        (agent,),
    ).fetchone()
    assert active is not None and active["n"] == 1


def test_token_lifetime_is_at_most_90_days(
    admin: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    issued = issue_token(admin, UUID(harness.own.org_id), _agent())
    lifetime = issued.expires_at - datetime.now(UTC)
    assert timedelta(days=89, hours=23) < lifetime <= timedelta(days=90)
    with pytest.raises(psycopg.Error):
        issue_token(admin, UUID(harness.own.org_id), _agent(), days=91)
    with pytest.raises(psycopg.Error):  # la tabla también lo exige
        admin.execute(
            "insert into private.agent_token (id, org_id, agent, token_sha256, expires_at) "
            "values (%s, %s, 'agente-largo', %s, now() + interval '91 days')",
            (uuid4(), harness.own.org_id, "f" * 64),
        )


def test_agent_role_cannot_read_tokens_nor_issue_or_revoke(
    agent_conn: psycopg.Connection[dict[str, Any]], harness: Any
) -> None:
    _denied(agent_conn, "select token_sha256 from private.agent_token", None)
    _denied(agent_conn, "select id from private.agent_token", None)
    _denied(
        agent_conn,
        "select private.agent_token_issue(%s, %s, 'arquiagent-qa', %s)",
        (uuid4(), harness.own.org_id, "e" * 64),
    )
    _denied(agent_conn, "select private.agent_token_revoke(%s)", (uuid4(),))


def test_cli_prints_the_token_once_and_never_the_hash(
    harness: Any, admin: psycopg.Connection[dict[str, Any]], verify: DbTokenVerifier
) -> None:
    env = {"ARQUIAGENT_ADMIN_DATABASE_URL": harness.admin_dsn}
    agent = _agent()
    out, err = io.StringIO(), io.StringIO()
    code = main(
        ["issue", "--org", harness.own.org_id, "--agent", agent], env=env, stdout=out, stderr=err
    )
    assert code == 0
    token = out.getvalue().strip()
    assert _check(verify, token) is TokenStatus.OK
    assert token not in err.getvalue()
    assert token_digest(token) not in out.getvalue() + err.getvalue()

    listing = io.StringIO()
    assert main(["list", "--org", harness.own.org_id], env=env, stdout=listing) == 0
    assert agent in listing.getvalue()
    assert token not in listing.getvalue() and token_digest(token) not in listing.getvalue()

    parsed = parse_token(token)
    assert parsed is not None
    assert main(["revoke", "--id", str(parsed[0])], env=env, stdout=io.StringIO()) == 0
    assert _check(verify, token) is TokenStatus.REVOKED
    tokens = {t["id"]: t for t in list_tokens(admin, UUID(harness.own.org_id))}
    assert tokens[parsed[0]]["revoked_at"] is not None


def test_cli_fails_closed_without_admin_dsn() -> None:
    err = io.StringIO()
    code = main(["list"], env={}, stdout=io.StringIO(), stderr=err)
    assert code == 2
    assert "ARQUIAGENT_ADMIN_DATABASE_URL" in err.getvalue()
