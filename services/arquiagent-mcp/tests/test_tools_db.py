"""Herramientas contra PostgreSQL real con el login del agente (se omiten sin la URL de prueba)."""

from __future__ import annotations

import hashlib
import json
import random
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from arquiagent_mcp.auth import AgentIdentity
from arquiagent_mcp.service import AgentService, InvalidArguments, ToolRejected, connect_factory
from mcp_support import _denied
from psycopg.rows import dict_row

AGENT = "arquiagent-qa"


@pytest.fixture
def asset_dir(tmp_path: Path) -> Path:
    return tmp_path / "assets"


@pytest.fixture
def svc(harness: Any, asset_dir: Path) -> AgentService:
    asset_dir.mkdir()
    return AgentService(connect=connect_factory(harness.agent_dsn), asset_dir=asset_dir)


@pytest.fixture
def me(harness: Any) -> AgentIdentity:
    return AgentIdentity(token_id=uuid4(), agent=AGENT, org_id=UUID(harness.own.org_id))


@pytest.fixture
def admin(harness: Any) -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """Preparación visible para el servicio (otra conexión): autocommit."""
    conn = psycopg.connect(harness.admin_dsn, autocommit=True, row_factory=dict_row)
    try:
        yield conn
    finally:
        conn.close()


def _log_rows(admin: psycopg.Connection[dict[str, Any]], tool: str) -> list[dict[str, Any]]:
    return admin.execute(
        "select agent, tool, result_summary from agent_action_log where tool = %s order by id",
        (tool,),
    ).fetchall()


def _key() -> str:
    return f"k-{uuid4().hex}"


def _proposal(harness: Any, **extra: Any) -> dict[str, Any]:
    return {
        "project_id": harness.own.project_id,
        "revision_id": harness.own.revision_id,
        "ops": [{"op": "wall.delete", "id": "w1"}],
        "idem_key": _key(),
        **extra,
    }


# ── Propuestas y preguntas (siempre pendientes) ─────────────


def test_proposal_create_is_pending_and_attributed_to_the_agent(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    out = svc.call(me, "proposal.create", _proposal(harness, reading="bota esta pared"))
    assert out["status"] == "pending" and out["duplicate"] is False
    row = admin_conn.execute(
        "select status, source, decided_by, decided_at from proposal where id = %s", (out["id"],)
    ).fetchone()
    assert row is not None
    assert row["status"] == "pending"
    assert row["source"] == f"agent:{AGENT}"
    assert row["decided_by"] is None and row["decided_at"] is None


def test_proposal_create_requires_an_idempotency_key(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    args = _proposal(harness)
    del args["idem_key"]
    with pytest.raises(InvalidArguments, match="idem_key"):
        svc.call(me, "proposal.create", args)


def test_proposal_retry_with_the_same_key_returns_the_same_proposal(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    """D38: si la respuesta se pierde, el reintento con la misma clave no duplica la propuesta."""
    args = _proposal(harness)
    first = svc.call(me, "proposal.create", args)
    second = svc.call(me, "proposal.create", args)
    assert second == {"id": first["id"], "status": "pending", "duplicate": True}
    count = admin_conn.execute(
        "select count(*) as n from proposal where org_id = %s and idem_key = %s",
        (harness.own.org_id, args["idem_key"]),
    ).fetchone()
    assert count is not None and count["n"] == 1


def test_proposal_key_reused_on_another_revision_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any, admin: Any
) -> None:
    other_revision = admin.execute(
        "insert into revision (org_id, project_id, kind, seq, doc) "
        "values (%s, %s, 'scene', %s, '{}') returning id",
        (harness.own.org_id, harness.own.project_id, random.randint(2, 10**9)),
    ).fetchone()
    assert other_revision is not None
    args = _proposal(harness)
    svc.call(me, "proposal.create", args)
    with pytest.raises(ToolRejected, match="clave de idempotencia"):
        svc.call(me, "proposal.create", {**args, "revision_id": str(other_revision["id"])})


def test_proposal_key_reused_with_other_ops_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    """Misma clave con otras operaciones: no se devuelve la propuesta vieja como si fuera esta."""
    args = _proposal(harness)
    svc.call(me, "proposal.create", args)
    with pytest.raises(ToolRejected, match="clave de idempotencia"):
        svc.call(me, "proposal.create", {**args, "ops": [{"op": "wall.delete", "id": "w2"}]})


def test_proposal_key_of_another_agent_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    """Un agente no puede ocupar antes la clave de otro y hacer que sus operaciones se pierdan."""
    args = _proposal(harness)
    svc.call(me, "proposal.create", args)
    other = AgentIdentity(token_id=uuid4(), agent="arquiagent-catalog", org_id=me.org_id)
    with pytest.raises(ToolRejected, match="clave de idempotencia"):
        svc.call(other, "proposal.create", args)


def test_proposal_key_of_another_org_does_not_collide(
    svc: AgentService, me: AgentIdentity, harness: Any, admin: Any
) -> None:
    key = _key()
    admin.execute(
        "insert into proposal (org_id, project_id, revision_id, source, ops, idem_key) "
        "values (%s, %s, %s, 'agent:otro', '[]', %s)",
        (harness.other.org_id, harness.other.project_id, harness.other.revision_id, key),
    )
    out = svc.call(me, "proposal.create", _proposal(harness, idem_key=key))
    assert out["duplicate"] is False


def test_proposal_create_rejects_revision_from_another_project(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(me, "proposal.create", _proposal(harness, revision_id=harness.other.revision_id))


def test_proposal_create_rejects_other_org_project(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            me,
            "proposal.create",
            _proposal(
                harness, project_id=harness.other.project_id, revision_id=harness.other.revision_id
            ),
        )


def test_proposal_rejects_ops_that_violate_ops_schema(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(InvalidArguments, match="ops"):
        svc.call(
            me,
            "proposal.create",
            _proposal(harness, ops=[{"op": "wall.delete", "id": "w1"}, {"op": "revision.approve"}]),
        )


def test_question_ask_creates_pending_question_and_is_idempotent(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    args = {
        "project_id": harness.own.project_id,
        "revision_id": harness.own.revision_id,
        "text": "¿Cuál es la altura del cielo?",
        "options": ["2,4 m", "2,7 m"],
        "idem_key": _key(),
    }
    out = svc.call(me, "question.ask", args)
    assert svc.call(me, "question.ask", args)["id"] == out["id"]
    row = admin_conn.execute(
        "select status, question, ops from proposal where id = %s", (out["id"],)
    ).fetchone()
    assert row is not None
    assert row["status"] == "pending"
    assert row["question"]["options"] == ["2,4 m", "2,7 m"]
    assert row["ops"] == []


def test_question_key_cannot_be_reused_by_a_proposal(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    """Una clave usada por una pregunta no devuelve esa pregunta como si fuera la propuesta."""
    key = _key()
    svc.call(
        me,
        "question.ask",
        {
            "project_id": harness.own.project_id,
            "revision_id": harness.own.revision_id,
            "text": "¿Altura del cielo?",
            "idem_key": key,
        },
    )
    with pytest.raises(ToolRejected, match="clave de idempotencia"):
        svc.call(me, "proposal.create", _proposal(harness, idem_key=key))


def test_question_key_reused_with_another_text_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    args = {
        "project_id": harness.own.project_id,
        "revision_id": harness.own.revision_id,
        "text": "¿Altura del cielo?",
        "idem_key": _key(),
    }
    svc.call(me, "question.ask", args)
    with pytest.raises(ToolRejected, match="clave de idempotencia"):
        svc.call(me, "question.ask", {**args, "text": "¿Tipo de techo?"})


def test_idempotency_key_with_control_characters_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(InvalidArguments, match="idem_key"):
        svc.call(me, "proposal.create", _proposal(harness, idem_key="a\nb"))


# ── Lectura: solo su organización y sin datos del cliente (D36) ──


def test_project_get_and_revision_get_are_scoped_to_the_org(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    project = svc.call(me, "project.get", {"project_id": harness.own.project_id})["project"]
    assert project["id"] == harness.own.project_id
    with pytest.raises(ToolRejected):
        svc.call(me, "project.get", {"project_id": harness.other.project_id})
    with pytest.raises(ToolRejected):
        svc.call(me, "revision.get", {"revision_id": harness.other.revision_id})


def test_revision_get_returns_the_document(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    """D36: el agente lee el documento de la revisión."""
    revision = svc.call(me, "revision.get", {"revision_id": harness.own.revision_id})["revision"]
    assert revision["doc"] == {"units": "mm"}


def test_project_list_only_shows_own_org(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    projects = svc.call(me, "project.list", {"limit": 100})["projects"]
    ids = {p["id"] for p in projects}
    assert harness.own.project_id in ids
    assert harness.other.project_id not in ids
    assert all(set(p) == {"id", "name", "phase", "created_at"} for p in projects)


def test_project_get_returns_only_whitelisted_technical_fields(
    svc: AgentService, me: AgentIdentity, harness: Any, admin: Any
) -> None:
    """D36: lista blanca de campos técnicos; nunca datos del cliente (nombre, dirección...)."""
    settings = {
        "escala": "1:50",
        "tolerancia_mm": 1,
        "capas": {"A-MURO": {"color": 7}},
        "calibracion": {"p1": {"x": 0, "y": 0}, "p2": {"x": 1, "y": 0}, "mmPerUnit": 2.5},
        "fondo": {
            "tipo": "pdf",
            "ruta": f"{harness.own.org_id}/{harness.own.project_id}/plano-cliente.pdf",
            "nombre": "Plano Restaurante Don Ejemplo.pdf",
            "ancho": 842,
            "alto": 595,
            "unidad": "pt",
        },
        "cliente": {"nombre": "Don Ejemplo", "telefono": "+56 9 0000 0000"},
        "contacto": "cliente@ejemplo.invalid",
        "costo_interno": 123,
    }
    admin.execute(
        "update project set client_name = 'Cliente ficticio', address = 'Calle ficticia 1', "
        "settings = %s where id = %s",
        (json.dumps(settings), harness.own.project_id),
    )
    project = svc.call(me, "project.get", {"project_id": harness.own.project_id})["project"]
    assert set(project) == {"id", "name", "phase", "settings", "created_at"}
    assert project["settings"] == {
        "escala": "1:50",
        "tolerancia_mm": 1,
        "capas": {"A-MURO": {"color": 7}},
        "calibracion": {"p1": {"x": 0, "y": 0}, "p2": {"x": 1, "y": 0}, "mmPerUnit": 2.5},
        "fondo": {"tipo": "pdf", "ancho": 842, "alto": 595, "unidad": "pt"},
    }
    text = json.dumps(project)
    for private in ("Cliente ficticio", "Calle ficticia", "Don Ejemplo", "cliente@", "+56 9"):
        assert private not in text


def test_catalog_get_does_not_return_price_or_confirmer(
    svc: AgentService, me: AgentIdentity, harness: Any, admin: Any
) -> None:
    """D36: el precio de proveedor es costo interno; el agente no lo lee."""
    row = admin.execute(
        "insert into catalog_item (org_id, category, brand, price) "
        "values (%s, 'horno', 'Marca X', %s) returning id",
        (harness.own.org_id, json.dumps({"amount": 990000, "currency": "CLP", "kind": "oferta"})),
    ).fetchone()
    assert row is not None
    item = svc.call(me, "catalog.get", {"catalog_item_id": str(row["id"])})["item"]
    assert item["brand"] == "Marca X"
    assert "price" not in item and "confirmed_by" not in item
    assert "990000" not in json.dumps(item)


def test_cost_summary_returns_only_monthly_totals_by_source(
    svc: AgentService, me: AgentIdentity
) -> None:
    out = svc.call(me, "cost.summary", {})
    assert set(out) == {"month_usd_by_source", "month_usd_total"}


def test_asset_search_returns_only_own_assets(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    out = svc.call(me, "asset.search", {"query": "Madera"})
    assert all(a["storage_path"].startswith(harness.own.org_id) for a in out["assets"])


# ── Organización del token (D37) ────────────────────────────


def test_identity_of_another_org_is_refused_and_nothing_runs(
    svc: AgentService, harness: Any, admin_conn: Any
) -> None:
    """El token define la organización; debe ser la del login de base del servidor."""
    stranger = AgentIdentity(token_id=uuid4(), agent=AGENT, org_id=UUID(harness.other.org_id))
    args = _proposal(harness, project_id=harness.other.project_id)
    with pytest.raises(ToolRejected, match="organización"):
        svc.call(stranger, "proposal.create", args)
    found = admin_conn.execute(
        "select count(*) as n from proposal where idem_key = %s", (args["idem_key"],)
    ).fetchone()
    assert found is not None and found["n"] == 0


def test_audit_rows_carry_the_token_agent(svc: AgentService, harness: Any, admin_conn: Any) -> None:
    agent = f"agente-{uuid4().hex[:8]}"
    identity = AgentIdentity(token_id=uuid4(), agent=agent, org_id=UUID(harness.own.org_id))
    svc.call(identity, "project.get", {"project_id": harness.own.project_id})
    rows = admin_conn.execute(
        "select org_id, result_summary from agent_action_log where agent = %s", (agent,)
    ).fetchall()
    assert [(str(r["org_id"]), r["result_summary"]) for r in rows] == [(harness.own.org_id, "ok")]


# ── Catálogo (borrador) ─────────────────────────────────────


def test_catalog_draft_is_draft_unconfirmed_and_priceless(
    svc: AgentService, me: AgentIdentity, admin_conn: Any
) -> None:
    out = svc.call(
        me,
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


def test_catalog_draft_requirement_needs_a_source(svc: AgentService, me: AgentIdentity) -> None:
    with pytest.raises(InvalidArguments):
        svc.call(
            me,
            "catalog.draft_create",
            {"category": "horno", "requirements": [{"type": "x", "spec": "y", "source": ""}]},
        )


def test_catalog_draft_dims_require_a_source(svc: AgentService, me: AgentIdentity) -> None:
    with pytest.raises(InvalidArguments, match="source_url"):
        svc.call(
            me,
            "catalog.draft_create",
            {"category": "horno", "dims_mm": {"w": 900, "d": 800, "h": 850}},
        )


def test_catalog_search_escapes_like_wildcards(svc: AgentService, me: AgentIdentity) -> None:
    # "%" y "_" del usuario no deben comportarse como comodines.
    assert svc.call(me, "catalog.search", {"query": "%"})["items"] == []


# ── Assets: hash calculado por el servidor, licencia provisional (D39) ──


def _stage(asset_dir: Path, harness: Any, name: str, data: bytes) -> str:
    rel = f"{harness.own.org_id}/{harness.own.project_id}/{name}"
    path = asset_dir / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return rel


def _asset(storage_path: str, **extra: Any) -> dict[str, Any]:
    return {
        "kind": "texture",
        "name": "Madera",
        "source_url": "https://polyhaven.com/a/wood",
        "license": "CC0",
        "storage_path": storage_path,
        **extra,
    }


def test_asset_register_hashes_the_file_on_the_server(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path, admin_conn: Any
) -> None:
    data = b"textura de madera de prueba " * 1000
    rel = _stage(asset_dir, harness, f"wood-{uuid4().hex[:6]}.png", data)
    out = svc.call(me, "asset.register", _asset(rel))
    expected = hashlib.sha256(data).hexdigest()
    assert out["sha256"] == expected
    row = admin_conn.execute(
        "select sha256, provisional, license from asset where id = %s", (out["id"],)
    ).fetchone()
    assert row == {"sha256": expected, "provisional": True, "license": "CC0"}


def test_asset_register_does_not_accept_a_client_hash(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path
) -> None:
    rel = _stage(asset_dir, harness, "x.png", b"x")
    with pytest.raises(InvalidArguments, match="sha256"):
        svc.call(me, "asset.register", _asset(rel, sha256="0" * 64))


def test_asset_license_stays_provisional_until_a_person_confirms(
    svc: AgentService,
    me: AgentIdentity,
    harness: Any,
    asset_dir: Path,
    agent_conn: psycopg.Connection[dict[str, Any]],
) -> None:
    rel = _stage(asset_dir, harness, f"p-{uuid4().hex[:6]}.png", b"p")
    out = svc.call(me, "asset.register", _asset(rel))
    assert out["provisional"] is True
    with pytest.raises(InvalidArguments):  # `provisional` no es argumento
        svc.call(me, "asset.register", _asset(rel, provisional=False))
    _denied(agent_conn, "update asset set provisional = false where id = %s", (out["id"],))
    _denied(agent_conn, "update asset set license = 'CC0' where id = %s", (out["id"],))


def test_asset_register_requires_the_file_in_the_org_area(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path, tmp_path: Path
) -> None:
    missing = f"{harness.own.org_id}/{harness.own.project_id}/no-existe.png"
    with pytest.raises(ToolRejected, match="archivo"):
        svc.call(me, "asset.register", _asset(missing))
    outside = tmp_path / "fuera.png"
    outside.write_bytes(b"secreto")
    link = asset_dir / harness.own.org_id / harness.own.project_id / "enlace.png"
    link.parent.mkdir(parents=True, exist_ok=True)
    link.symlink_to(outside)
    with pytest.raises(ToolRejected):
        svc.call(
            me,
            "asset.register",
            _asset(f"{harness.own.org_id}/{harness.own.project_id}/enlace.png"),
        )


def test_asset_register_rejects_a_fifo_without_blocking(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path
) -> None:
    """Un FIFO en el área de assets no debe colgar el hilo esperando un escritor."""
    import os
    import threading

    rel = f"{harness.own.org_id}/{harness.own.project_id}/tuberia-{uuid4().hex[:6]}"
    (asset_dir / rel).parent.mkdir(parents=True, exist_ok=True)
    os.mkfifo(asset_dir / rel)
    outcome: list[BaseException | None] = []

    def call() -> None:
        try:
            svc.call(me, "asset.register", _asset(rel))
            outcome.append(None)
        except BaseException as exc:  # noqa: BLE001 - se inspecciona abajo
            outcome.append(exc)

    worker = threading.Thread(target=call, daemon=True)
    worker.start()
    worker.join(timeout=10)
    if worker.is_alive():  # no dejar el hilo colgado: abrir y cerrar el FIFO como escritor
        os.close(os.open(asset_dir / rel, os.O_WRONLY | os.O_NONBLOCK))
        worker.join(timeout=5)
        pytest.fail("asset.register se bloqueó abriendo un FIFO")
    assert isinstance(outcome[0], ToolRejected)
    assert "archivo regular" in str(outcome[0])


def test_asset_register_rejects_files_over_50_mb(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path
) -> None:
    rel = _stage(asset_dir, harness, "grande.glb", b"")
    with (asset_dir / rel).open("r+b") as handle:  # archivo disperso: no ocupa disco
        handle.truncate(50 * 1024 * 1024 + 1)
    with pytest.raises(ToolRejected, match="50 MB"):
        svc.call(me, "asset.register", _asset(rel, kind="model"))


def test_asset_register_without_asset_area_is_refused(harness: Any, me: AgentIdentity) -> None:
    svc = AgentService(connect=connect_factory(harness.agent_dsn), asset_dir=None)
    rel = f"{harness.own.org_id}/{harness.own.project_id}/x.png"
    with pytest.raises(ToolRejected, match="ARQUIAGENT_MCP_ASSET_DIR"):
        svc.call(me, "asset.register", _asset(rel))


def test_asset_register_rejects_storage_path_of_another_org(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            me,
            "asset.register",
            _asset(f"{harness.other.org_id}/{harness.other.project_id}/x.png", name="ajena"),
        )


def test_asset_register_rejects_project_outside_org_and_traversal(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    for path in (
        f"{harness.own.org_id}/{harness.other.project_id}/x.png",  # proyecto ajeno
        f"{harness.own.org_id}/no-es-uuid/x.png",
        f"{harness.own.org_id}/{harness.own.project_id}/../../x.png",
        f"{harness.own.org_id}/x.png",  # sin proyecto
    ):
        with pytest.raises(ToolRejected):
            svc.call(me, "asset.register", _asset(path))


def test_oversized_asset_meta_is_rejected_and_audited(
    svc: AgentService, me: AgentIdentity, harness: Any, asset_dir: Path, admin_conn: Any
) -> None:
    rel = _stage(asset_dir, harness, "big-meta.png", b"m")
    with pytest.raises(ToolRejected):
        svc.call(me, "asset.register", _asset(rel, meta={"blob": "x" * 70_000}))
    rows = _log_rows(admin_conn, "asset.register")
    assert rows[-1]["result_summary"].startswith("rejected")


# ── Trabajos ────────────────────────────────────────────────


def _p(harness: Any) -> dict[str, str]:
    return {"path": f"{harness.own.org_id}/{harness.own.project_id}/a.dxf"}


def test_cad_import_enqueues_and_is_idempotent(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    key = f"cad-{uuid4().hex}"
    args = {
        "project_id": harness.own.project_id,
        "payload": {"revision_id": harness.own.revision_id, "kind": "dxf", **_p(harness)},
        "idem_key": key,
    }
    first = svc.call(me, "cad.import", args)
    second = svc.call(me, "cad.import", args)
    assert first["duplicate"] is False
    assert second["duplicate"] is True
    assert second["id"] == first["id"]
    count = admin_conn.execute(
        "select count(*) as n from job where idem_key = %s", (f"{harness.own.org_id}:{key}",)
    ).fetchone()
    assert count is not None and count["n"] == 1


def test_job_rejects_revision_outside_project(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(
            me,
            "scene.generate",
            {
                "project_id": harness.own.project_id,
                "payload": {"revision_id": harness.other.revision_id},
            },
        )


def test_idempotency_key_does_not_collide_across_orgs(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    """Una clave ajena (otra organización) no bloquea ni revela la clave propia."""
    key = f"shared-{uuid4().hex}"
    admin_conn.execute(
        "insert into job (org_id, project_id, type, payload, idem_key) "
        "values (%s, %s, 'cad.import', '{}', %s)",
        (harness.other.org_id, harness.other.project_id, key),
    )
    out = svc.call(
        me,
        "cad.import",
        {"project_id": harness.own.project_id, "payload": _p(harness), "idem_key": key},
    )
    assert out["duplicate"] is False


def test_idempotency_key_reused_for_another_type_is_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    key = f"type-{uuid4().hex}"
    svc.call(
        me,
        "cad.import",
        {"project_id": harness.own.project_id, "payload": _p(harness), "idem_key": key},
    )
    with pytest.raises(ToolRejected):
        svc.call(
            me,
            "scene.generate",
            {"project_id": harness.own.project_id, "payload": {}, "idem_key": key},
        )


def test_enqueue_rejects_project_of_another_org(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(me, "cad.import", {"project_id": harness.other.project_id, "payload": {}})


def test_cad_import_requires_path_inside_own_org_and_project(
    svc: AgentService, me: AgentIdentity, harness: Any
) -> None:
    with pytest.raises(ToolRejected):
        svc.call(me, "cad.import", {"project_id": harness.own.project_id, "payload": {}})
    for path in (
        f"{harness.other.org_id}/{harness.other.project_id}/p.dxf",
        f"{harness.own.org_id}/{harness.own.project_id}/../p.dxf",
    ):
        with pytest.raises(ToolRejected):
            svc.call(
                me, "cad.import", {"project_id": harness.own.project_id, "payload": {"path": path}}
            )
    ok = svc.call(
        me,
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


# ── Auditoría ───────────────────────────────────────────────


def test_every_call_is_audited_ok_or_rejected(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    svc.call(me, "project.get", {"project_id": harness.own.project_id})
    with pytest.raises(ToolRejected):
        svc.call(me, "project.get", {"project_id": harness.other.project_id})
    rows = _log_rows(admin_conn, "project.get")
    summaries = [r["result_summary"] for r in rows]
    assert "ok" in summaries
    assert any(s.startswith("rejected") or s.startswith("error") for s in summaries)


def test_invalid_arguments_are_audited_without_running(
    svc: AgentService, me: AgentIdentity, admin_conn: Any
) -> None:
    before = len(_log_rows(admin_conn, "proposal.create"))
    with pytest.raises(InvalidArguments):
        svc.call(me, "proposal.create", {"project_id": "x"})
    after = _log_rows(admin_conn, "proposal.create")
    assert len(after) == before + 1
    assert after[-1]["result_summary"] == "rejected: invalid arguments"


def test_mcp_path_cannot_smuggle_status_into_a_proposal(
    svc: AgentService, me: AgentIdentity, harness: Any, admin_conn: Any
) -> None:
    """Por MCP, un campo extra como `status` no llega al manejador: la propuesta queda pendiente."""
    import asyncio

    from arquiagent_mcp.server import build_mcp

    mcp = build_mcp(svc, identity_of=lambda _ctx: me)
    args = _proposal(harness, ops=[])
    asyncio.run(
        mcp.call_tool("proposal.create", {**args, "status": "accepted", "decided_by": str(uuid4())})
    )
    row = admin_conn.execute(
        "select status, decided_by from proposal where org_id = %s and idem_key = %s",
        (harness.own.org_id, args["idem_key"]),
    ).fetchone()
    assert row == {"status": "pending", "decided_by": None}
