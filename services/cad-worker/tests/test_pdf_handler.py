"""`cad.import` con `kind: "pdf"` por la cola (W15 + W31). Las pruebas con cola necesitan
ARQUIAGENT_TEST_DATABASE_URL (se omiten sin ella); la de rechazo de ruta no la necesita."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest
from cad_worker.artifacts import ArtifactStore
from cad_worker.config import Settings
from cad_worker.consumer import Consumer, HandlerContext, NonRetryableError
from cad_worker.handlers import build_handlers, make_import_handler
from cad_worker.queue import ClaimedJob

from tests.conftest import SeededDb
from tests.pdf_fixtures import kitchen_plan, write_scan_pdf, write_vector_pdf
from tests.test_queue import enqueue, job_row


def _settings(db: SeededDb, tmp_path: Path) -> Settings:
    return Settings(
        database_url=db.url,
        artifact_dir=tmp_path / "artifacts",
        import_dir=tmp_path / "imports",
        cadcraft_cli=None,
        lease_seconds=5,
        heartbeat_seconds=1,
    )


def _run(db: SeededDb, tmp_path: Path) -> Consumer:
    settings = _settings(db, tmp_path)
    (tmp_path / "imports").mkdir(exist_ok=True)
    return Consumer(
        database_url=db.url,
        handlers=build_handlers(settings, ArtifactStore(settings.artifact_dir)),
        lease_seconds=5,
        heartbeat_seconds=1,
    )


def test_pdf_import_publishes_proposal_json_with_checksum(seeded: SeededDb, tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    (tmp_path / "imports").mkdir(exist_ok=True)
    write_vector_pdf(tmp_path / "imports" / "cocina.pdf", plan)
    job_id = enqueue(seeded, "cad.import", payload={"path": "cocina.pdf", "kind": "pdf"})
    assert _run(seeded, tmp_path).run_once() is True
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    result = row["result"]
    assert result["source_kind"] == "pdf"
    assert result["mode"] == "vector"
    assert result["needs"] == []
    assert result["stats"]["walls"] == 5
    artifact = tmp_path / "artifacts" / result["artifact"]
    assert hashlib.sha256(artifact.read_bytes()).hexdigest() == result["sha256"]
    doc = json.loads(artifact.read_text(encoding="utf-8"))
    assert sum(1 for op in doc["ops"] if op["op"] == "wall.add") == 5


def test_pdf_calibration_from_payload_is_used(seeded: SeededDb, tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    (tmp_path / "imports").mkdir(exist_ok=True)
    write_vector_pdf(tmp_path / "imports" / "sin_cotas.pdf", plan, with_dims=False)
    job_id = enqueue(
        seeded,
        "cad.import",
        payload={
            "path": "sin_cotas.pdf",
            "kind": "pdf",
            "calibration": {"p1": [0, 0], "p2": [340.0, 0], "distance_mm": 6000},
        },
    )
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    assert row["result"]["needs"] == []


def test_invalid_calibration_fails_without_retry(seeded: SeededDb, tmp_path: Path) -> None:
    plan, _ = kitchen_plan()
    (tmp_path / "imports").mkdir(exist_ok=True)
    write_vector_pdf(tmp_path / "imports" / "p.pdf", plan)
    job_id = enqueue(
        seeded,
        "cad.import",
        payload={"path": "p.pdf", "kind": "pdf", "calibration": {"p1": [0, 0]}},
    )
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["attempts"] == 1
    assert "calibración inválida" in row["error"]


def test_scan_pdf_publishes_underlay_png(seeded: SeededDb, tmp_path: Path) -> None:
    (tmp_path / "imports").mkdir(exist_ok=True)
    write_scan_pdf(tmp_path / "imports" / "escaneo.pdf")
    job_id = enqueue(seeded, "cad.import", payload={"path": "escaneo.pdf", "kind": "pdf"})
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    assert row["result"]["mode"] == "scan"
    assert row["result"]["needs"] == ["calibration"]
    png = tmp_path / "artifacts" / row["result"]["underlay_artifact"]
    assert png.read_bytes().startswith(b"\x89PNG")


def test_pdf_import_still_uses_the_import_folder_rule(seeded: SeededDb, tmp_path: Path) -> None:
    (tmp_path / "imports").mkdir(exist_ok=True)
    job_id = enqueue(seeded, "cad.import", payload={"path": "../x.pdf", "kind": "pdf"})
    _run(seeded, tmp_path).run_once()
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert "carpeta de importación" in row["error"]


def test_pdf_import_without_database_rejects_outside_path(tmp_path: Path) -> None:
    """Sin base de datos: el manejador valida la ruta antes de leer el PDF."""
    settings = Settings(
        database_url="postgres://invalid/none",
        artifact_dir=tmp_path / "artifacts",
        import_dir=tmp_path / "imports",
        cadcraft_cli=None,
        lease_seconds=5,
        heartbeat_seconds=1,
    )
    (tmp_path / "imports").mkdir()
    handler = make_import_handler(ArtifactStore(settings.artifact_dir), settings)
    job = ClaimedJob(
        id="00000000-0000-0000-0000-000000000001",
        type="cad.import",
        project_id=None,
        idem_key=None,
        payload={"path": "../fuera.pdf", "kind": "pdf"},
        attempts=1,
        max_attempts=1,
    )
    ctx = HandlerContext(conn=None, checkpoint=lambda _point: None)  # type: ignore[arg-type]
    with pytest.raises(NonRetryableError, match="carpeta de importación"):
        handler(job, ctx)
