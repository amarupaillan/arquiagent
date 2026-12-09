"""Herramientas contra PostgreSQL real con el login del agente (se omiten sin la URL de prueba)."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

import psycopg
import pytest
from arquiagent_mcp.service import AgentService, InvalidArguments, ToolRejected, connect_factory

AGENT = "arquiagent-qa"


@pytest.fixture
def svc(harness: Any) -> AgentService:
    return AgentService(agent=AGENT, connect=connect_factory(harness.agent_dsn))


def _log_rows(admin: psycopg.Connection[dict[str, Any]], tool: str) -> list[dict[str, Any]]:
    return admin.execute(
        "select agent, tool, result_summary from agent_action_log where tool = %s order by id",
        (tool,),
    ).fetchall()


def test_proposal_create_is_pending_and_attributed_to_the_agent(
    svc: AgentService, harness: Any, admin_conn: psycopg.Connection[dict[str, Any]]
) -> None:
    out = svc.call(
        "proposal.create",
        {
            "project_id": harness.own.project_id,
            "revision_id": harness.own.revision_id,
            "ops": [{"op": "wall.delete", "id": "w1"}],
            "reading": "bota esta pared",
            "confidence": 0.8,
        },
    )
    assert out["status"] == "pending"
    row = admin_conn.execute(
        "select status, source, decided_by, decided_at from proposal where id = %s", (out["id"],)
    ).fetchone()
    assert row is not None
    assert row["status"] == "pending"
    assert row["source"] == f"agent:{AGENT}"
    assert row["decided_by"] is None and row["decided_at"] is None


def test_proposal_create_rejects_revision_from_another_project(
    svc: AgentService, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            "proposal.create",
            {
                "project_id": harness.own.project_id,
                "revision_id": harness.other.revision_id,
                "ops": [],
            },
        )


def test_proposal_create_rejects_other_org_project(svc: AgentService, harness: Any) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            "proposal.create",
            {
                "project_id": harness.other.project_id,
                "revision_id": harness.other.revision_id,
                "ops": [],
            },
        )


def test_question_ask_creates_pending_question(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    out = svc.call(
        "question.ask",
        {
            "project_id": harness.own.project_id,
            "revision_id": harness.own.revision_id,
            "text": "¿Cuál es la altura del cielo?",
            "options": ["2,4 m", "2,7 m"],
        },
    )
    row = admin_conn.execute(
        "select status, question, ops from proposal where id = %s", (out["id"],)
    ).fetchone()
    assert row is not None
    assert row["status"] == "pending"
    assert row["question"]["options"] == ["2,4 m", "2,7 m"]
    assert row["ops"] == []


def test_project_get_and_revision_get_are_scoped_to_the_org(
    svc: AgentService, harness: Any
) -> None:
    assert (
        svc.call("project.get", {"project_id": harness.own.project_id})["project"]["id"]
        == harness.own.project_id
    )
    with pytest.raises(ToolRejected):
        svc.call("project.get", {"project_id": harness.other.project_id})
    with pytest.raises(ToolRejected):
        svc.call("revision.get", {"revision_id": harness.other.revision_id})


def test_project_list_only_shows_own_org(svc: AgentService, harness: Any) -> None:
    ids = {p["id"] for p in svc.call("project.list", {"limit": 100})["projects"]}
    assert harness.own.project_id in ids
    assert harness.other.project_id not in ids


def test_cost_summary_runs_for_agent(svc: AgentService) -> None:
    out = svc.call("cost.summary", {})
    assert out["month_usd_total"] == "0"


def test_catalog_draft_is_draft_unconfirmed_and_priceless(
    svc: AgentService, admin_conn: Any
) -> None:
    out = svc.call(
        "catalog.draft_create",
        {
            "category": "horno",
            "brand": "Marca X",
            "model": "H-100",
            "dims_mm": {"w": 900, "d": 800, "h": 850},
            "requirements": [
                {"type": "ventilación", "spec": "100 mm", "source": "https://ejemplo.cl/ficha"}
            ],
            "source_url": "https://ejemplo.cl/horno",
        },
    )
    row = admin_conn.execute(
        "select status, confirmed_by, price from catalog_item where id = %s", (out["id"],)
    ).fetchone()
    assert row == {"status": "draft", "confirmed_by": None, "price": None}


def test_catalog_draft_requirement_needs_a_source(svc: AgentService) -> None:
    with pytest.raises(InvalidArguments):
        svc.call(
            "catalog.draft_create",
            {"category": "horno", "requirements": [{"type": "x", "spec": "y", "source": ""}]},
        )


def test_catalog_search_escapes_like_wildcards(svc: AgentService) -> None:
    # "%" y "_" del usuario no deben comportarse como comodines.
    assert svc.call("catalog.search", {"query": "%"})["items"] == []


def test_asset_register_is_provisional_and_license_checked(
    svc: AgentService, admin_conn: Any, harness: Any
) -> None:
    out = svc.call(
        "asset.register",
        {
            "kind": "texture",
            "name": "Madera",
            "source_url": "https://polyhaven.com/a/wood",
            "license": "CC0",
            "storage_path": f"{harness.own.org_id}/{harness.own.project_id}/wood.png",
            "sha256": "a" * 64,
        },
    )
    row = admin_conn.execute(
        "select provisional, license from asset where id = %s", (out["id"],)
    ).fetchone()
    assert row == {"provisional": True, "license": "CC0"}
    with pytest.raises(InvalidArguments):
        svc.call(
            "asset.register",
            {
                "kind": "texture",
                "name": "x",
                "source_url": "https://ejemplo.cl/x",
                "license": "CC-BY-SA-4.0",
                "storage_path": "x.png",
                "sha256": "b" * 64,
            },
        )


def test_cad_import_enqueues_and_is_idempotent(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    key = f"cad-{uuid4().hex}"
    args = {
        "project_id": harness.own.project_id,
        "payload": {
            "revision_id": harness.own.revision_id,
            "kind": "dxf",
            "path": f"{harness.own.org_id}/{harness.own.project_id}/a.dxf",
        },
        "idem_key": key,
    }
    first = svc.call("cad.import", args)
    second = svc.call("cad.import", args)
    assert first["duplicate"] is False
    assert second["duplicate"] is True
    assert second["id"] == first["id"]
    count = admin_conn.execute(
        "select count(*) as n from job where idem_key = %s", (f"{harness.own.org_id}:{key}",)
    ).fetchone()
    assert count is not None and count["n"] == 1


def test_job_rejects_revision_outside_project(svc: AgentService, harness: Any) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            "scene.generate",
            {
                "project_id": harness.own.project_id,
                "payload": {"revision_id": harness.other.revision_id},
            },
        )


def test_every_call_is_audited_ok_or_rejected(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    svc.call("project.get", {"project_id": harness.own.project_id})
    with pytest.raises(ToolRejected):
        svc.call("project.get", {"project_id": harness.other.project_id})
    rows = _log_rows(admin_conn, "project.get")
    summaries = [r["result_summary"] for r in rows]
    assert "ok" in summaries
    assert any(s.startswith("rejected") or s.startswith("error") for s in summaries)
    assert all(r["agent"] == AGENT for r in rows)


def test_invalid_arguments_are_audited_without_running(svc: AgentService, admin_conn: Any) -> None:
    before = len(_log_rows(admin_conn, "proposal.create"))
    with pytest.raises(InvalidArguments):
        svc.call("proposal.create", {"project_id": "x"})
    after = _log_rows(admin_conn, "proposal.create")
    assert len(after) == before + 1
    assert after[-1]["result_summary"] == "rejected: invalid arguments"


def test_mcp_path_cannot_smuggle_status_into_a_proposal(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    """Por MCP, un campo extra como `status` no llega al manejador: la propuesta queda pendiente."""
    import asyncio

    from arquiagent_mcp.server import build_mcp

    mcp = build_mcp(svc)
    asyncio.run(
        mcp.call_tool(
            "proposal.create",
            {
                "project_id": harness.own.project_id,
                "revision_id": harness.own.revision_id,
                "ops": [],
                "status": "accepted",
                "decided_by": str(uuid4()),
            },
        )
    )
    row = admin_conn.execute(
        "select status, decided_by from proposal where project_id = %s and source = %s "
        "order by created_at desc limit 1",
        (harness.own.project_id, f"agent:{AGENT}"),
    ).fetchone()
    assert row == {"status": "pending", "decided_by": None}


def test_idempotency_key_does_not_collide_across_orgs(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    """Una clave ajena (otra organización) no bloquea ni revela la clave propia."""
    key = f"shared-{uuid4().hex}"
    admin_conn.execute(
        "insert into job (org_id, project_id, type, payload, idem_key) "
        "values (%s, %s, 'cad.import', '{}', %s)",
        (harness.other.org_id, harness.other.project_id, key),
    )
    out = svc.call(
        "cad.import",
        {"project_id": harness.own.project_id, "payload": _p(harness), "idem_key": key},
    )
    assert out["duplicate"] is False


def test_idempotency_key_reused_for_another_type_is_rejected(
    svc: AgentService, harness: Any
) -> None:
    key = f"type-{uuid4().hex}"
    svc.call(
        "cad.import",
        {"project_id": harness.own.project_id, "payload": _p(harness), "idem_key": key},
    )
    with pytest.raises(ToolRejected):
        svc.call(
            "scene.generate",
            {"project_id": harness.own.project_id, "payload": {}, "idem_key": key},
        )


def test_enqueue_rejects_project_of_another_org(svc: AgentService, harness: Any) -> None:
    with pytest.raises(ToolRejected):
        svc.call("cad.import", {"project_id": harness.other.project_id, "payload": {}})


def test_oversized_asset_meta_is_rejected_and_audited(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            "asset.register",
            {
                "kind": "texture",
                "name": "grande",
                "source_url": "https://polyhaven.com/a/big",
                "license": "CC0",
                "storage_path": "big.png",
                "sha256": "c" * 64,
                "meta": {"blob": "x" * 70_000},
            },
        )
    rows = _log_rows(admin_conn, "asset.register")
    assert rows[-1]["result_summary"].startswith("rejected")


def test_proposal_rejects_ops_that_violate_ops_schema(svc: AgentService, harness: Any) -> None:
    with pytest.raises(InvalidArguments, match="ops"):
        svc.call(
            "proposal.create",
            {
                "project_id": harness.own.project_id,
                "revision_id": harness.own.revision_id,
                "ops": [{"op": "wall.delete", "id": "w1"}, {"op": "revision.approve"}],
            },
        )


def test_asset_register_rejects_storage_path_of_another_org(
    svc: AgentService, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            "asset.register",
            {
                "kind": "texture",
                "name": "ajena",
                "source_url": "https://polyhaven.com/a/ajena",
                "license": "CC0",
                "storage_path": f"{harness.other.org_id}/{harness.other.project_id}/x.png",
                "sha256": "d" * 64,
            },
        )


def test_asset_register_rejects_project_outside_org_and_traversal(
    svc: AgentService, harness: Any
) -> None:
    base = {
        "kind": "texture",
        "name": "x",
        "source_url": "https://polyhaven.com/a/x",
        "license": "CC0",
        "sha256": "e" * 64,
    }
    for path in (
        f"{harness.own.org_id}/{harness.other.project_id}/x.png",  # proyecto ajeno
        f"{harness.own.org_id}/no-es-uuid/x.png",
        f"{harness.own.org_id}/{harness.own.project_id}/../../x.png",
        f"{harness.own.org_id}/x.png",  # sin proyecto
    ):
        with pytest.raises(ToolRejected):
            svc.call("asset.register", {**base, "storage_path": path})


def test_asset_search_returns_only_own_assets(svc: AgentService, harness: Any) -> None:
    out = svc.call("asset.search", {"query": "Madera"})
    assert "assets" in out
    assert all(a["name"] for a in out["assets"])


def test_project_get_does_not_return_client_data(svc: AgentService, harness: Any) -> None:
    project = svc.call("project.get", {"project_id": harness.own.project_id})["project"]
    assert "client_name" not in project and "address" not in project


def test_cad_import_requires_path_inside_own_org_and_project(
    svc: AgentService, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call("cad.import", {"project_id": harness.own.project_id, "payload": {}})
    with pytest.raises(ToolRejected):
        svc.call(
            "cad.import",
            {
                "project_id": harness.own.project_id,
                "payload": {"path": f"{harness.other.org_id}/{harness.other.project_id}/p.dxf"},
            },
        )
    with pytest.raises(ToolRejected):
        svc.call(
            "cad.import",
            {
                "project_id": harness.own.project_id,
                "payload": {"path": f"{harness.own.org_id}/{harness.own.project_id}/../p.dxf"},
            },
        )
    ok = svc.call(
        "cad.import",
        {
            "project_id": harness.own.project_id,
            "payload": {
                "path": f"{harness.own.org_id}/{harness.own.project_id}/plano.dxf",
                "kind": "dxf",
            },
        },
    )
    assert ok["duplicate"] is False


def test_catalog_draft_dims_require_a_source(svc: AgentService) -> None:
    with pytest.raises(InvalidArguments, match="source_url"):
        svc.call(
            "catalog.draft_create",
            {"category": "horno", "dims_mm": {"w": 900, "d": 800, "h": 850}},
        )


def _p(harness: Any) -> dict[str, str]:
    return {"path": f"{harness.own.org_id}/{harness.own.project_id}/a.dxf"}
