"""`cad.import` con `kind: "pdf"` por la cola (W15 + W31). Las pruebas con cola necesitan
ARQUIAGENT_TEST_DATABASE_URL (se omiten sin ella); la de rechazo de ruta no la necesita."""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path
from typing import Any

import pdfplumber
import pypdfium2
import pytest
from cad_worker.artifacts import ArtifactStore
from cad_worker.config import Settings
from cad_worker.consumer import Consumer, Handler, HandlerContext, NonRetryableError
from cad_worker.handlers import build_handlers, make_import_handler
from cad_worker.pdf_import.sandbox import CHILD_SCRIPT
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


# --- Sin base de datos: el manejador directo -------------------------------------------------

_CTX = HandlerContext(conn=None, checkpoint=lambda _point: None)  # type: ignore[arg-type]


def _direct_handler(tmp_path: Path) -> Handler:
    settings = Settings(
        database_url="postgres://invalid/none",
        artifact_dir=tmp_path / "artifacts",
        import_dir=tmp_path / "imports",
        cadcraft_cli=None,
        lease_seconds=5,
        heartbeat_seconds=1,
    )
    (tmp_path / "imports").mkdir(exist_ok=True)
    return make_import_handler(ArtifactStore(settings.artifact_dir), settings)


def _job(payload: dict[str, Any], number: int = 1) -> ClaimedJob:
    return ClaimedJob(
        id=f"00000000-0000-0000-0000-{number:012d}",
        type="cad.import",
        project_id=None,
        idem_key=None,
        payload=payload,
        attempts=1,
        max_attempts=1,
    )


def test_handler_parses_the_pdf_only_in_the_subprocess(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Si el manejador volviera a analizar el PDF en el proceso del worker, esta prueba falla: en
    el proceso de la prueba pdfplumber y pypdfium2 quedan inutilizables, y el hijo, que es otro
    proceso, no se entera."""
    plan, _ = kitchen_plan()
    handler = _direct_handler(tmp_path)
    write_vector_pdf(tmp_path / "imports" / "cocina.pdf", plan)

    def in_process(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("el PDF se analizó en el proceso del worker")

    monkeypatch.setattr(pdfplumber, "open", in_process)
    monkeypatch.setattr(pypdfium2, "PdfDocument", in_process)
    launched: list[list[str]] = []
    original = subprocess.Popen

    def spy(args: Any, *rest: Any, **kwargs: Any) -> subprocess.Popen[Any]:
        launched.append([str(arg) for arg in args])
        return original(args, *rest, **kwargs)

    monkeypatch.setattr(subprocess, "Popen", spy)
    summary = handler(_job({"path": "cocina.pdf", "kind": "pdf"}), _CTX)
    assert summary["stats"]["walls"] == 5
    assert [str(CHILD_SCRIPT) in args for args in launched] == [True]


def test_calibrated_and_plain_imports_keep_separate_artifacts(tmp_path: Path) -> None:
    """Sin idem_key, la clave del artefacto incluye la calibración: dos trabajos sobre el mismo
    archivo y página no se pisan, y el sha256 de cada uno sigue siendo el de su archivo
    (CONTEXT, regla 5)."""
    plan, _ = kitchen_plan()
    handler = _direct_handler(tmp_path)
    write_vector_pdf(tmp_path / "imports" / "cocina.pdf", plan)
    plain = handler(_job({"path": "cocina.pdf", "kind": "pdf"}, 1), _CTX)
    calibration = {"p1": [0, 0], "p2": [100.0, 0], "distance_mm": 4000}
    calibrated = handler(
        _job({"path": "cocina.pdf", "kind": "pdf", "calibration": calibration}, 2), _CTX
    )
    assert plain["artifact"] != calibrated["artifact"]
    for summary in (plain, calibrated):
        data = (tmp_path / "artifacts" / summary["artifact"]).read_bytes()
        assert hashlib.sha256(data).hexdigest() == summary["sha256"]


@pytest.mark.parametrize(
    "calibration",
    [
        {"p1": [0, 0], "p2": [10**400, 0], "distance_mm": 1000},  # no cabe en un float
        {"p1": [0, 0], "p2": [1e-300, 0], "distance_mm": 1e10},  # escala infinita
    ],
)
def test_calibration_out_of_float_range_fails_without_retry(
    tmp_path: Path, calibration: dict[str, Any]
) -> None:
    plan, _ = kitchen_plan()
    handler = _direct_handler(tmp_path)
    write_vector_pdf(tmp_path / "imports" / "cocina.pdf", plan)
    with pytest.raises(NonRetryableError, match="calibración inválida"):
        handler(_job({"path": "cocina.pdf", "kind": "pdf", "calibration": calibration}), _CTX)
