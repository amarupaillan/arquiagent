"""Consumidor y cortes reales del proceso: un worker SIGKILL-ado a mitad de un trabajo no pierde
ni duplica nada. Cada corte se hace con un proceso hijo real (`python -m cad_worker once`)."""

from __future__ import annotations

import hashlib
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import pytest
from cad_worker.artifacts import ArtifactStore
from cad_worker.config import Settings
from cad_worker.consumer import Consumer, HandlerContext
from cad_worker.queue import ClaimedJob, JobQueue

from tests.conftest import SeededDb
from tests.support import connect
from tests.test_queue import enqueue, job_row

LEASE = 1
HEARTBEAT = 0.2


def _env(db: SeededDb, artifacts: Path, imports: Path, crash_at: str | None) -> dict[str, str]:
    env = {
        **os.environ,
        "DATABASE_URL": db.url,
        "CAD_ARTIFACT_DIR": str(artifacts),
        "CAD_IMPORT_DIR": str(imports),
        "CAD_JOB_LEASE_SECONDS": str(LEASE),
        "CAD_JOB_HEARTBEAT_SECONDS": str(HEARTBEAT),
    }
    env.pop("CAD_WORKER_CRASH_AT", None)
    if crash_at is not None:
        env["CAD_WORKER_CRASH_AT"] = crash_at
    return env


def _crashing_worker(db: SeededDb, artifacts: Path, imports: Path, crash_at: str) -> int:
    proc = subprocess.run(
        [sys.executable, "-m", "cad_worker", "once"],
        env=_env(db, artifacts, imports, crash_at),
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    return proc.returncode


def _in_process_worker(db: SeededDb, artifacts: Path, imports: Path) -> Consumer:
    from cad_worker.handlers import build_handlers

    settings = Settings.from_env(_env(db, artifacts, imports, None))
    store = ArtifactStore(artifacts)
    return Consumer(
        database_url=db.url,
        handlers=build_handlers(settings, store),
        lease_seconds=LEASE,
        heartbeat_seconds=HEARTBEAT,
    )


@pytest.mark.parametrize("crash_at", ["claimed", "artifact_published", "before_complete"])
def test_sigkill_mid_job_neither_loses_nor_duplicates(
    seeded: SeededDb, tmp_path: Path, crash_at: str
) -> None:
    artifacts, imports = tmp_path / "art", tmp_path / "in"
    imports.mkdir()
    job_id = enqueue(
        seeded,
        "cad.export",
        idem=f"cad.export:{seeded.revision_id}:dxf:{crash_at}",
        payload={"revision_id": seeded.revision_id, "format": "dxf"},
    )
    rc = _crashing_worker(seeded, artifacts, imports, crash_at)
    assert rc == -9, f"el proceso debía morir por SIGKILL, rc={rc}"
    assert job_row(seeded, job_id)["status"] == "running"

    time.sleep(LEASE + 0.5)  # el lease vence; ningún latido llega
    consumer = _in_process_worker(seeded, artifacts, imports)
    assert consumer.run_once() is True
    assert consumer.run_once() is False  # no queda nada que reclamar

    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    assert row["attempts"] == 2
    result = row["result"]
    artifact = artifacts / result["artifact"]
    assert artifact.is_file()
    assert hashlib.sha256(artifact.read_bytes()).hexdigest() == result["sha256"]
    # Un solo artefacto y ningún temporal huérfano.
    assert sorted(p.name for p in artifacts.iterdir()) == [result["artifact"]]
    with connect(seeded.url) as conn:
        count = conn.execute(
            "select count(*) as n from job where idem_key = %s",
            (f"cad.export:{seeded.revision_id}:dxf:{crash_at}",),
        ).fetchone()
    assert count is not None and count["n"] == 1


def test_job_that_keeps_crashing_fails_after_its_last_attempt(
    seeded: SeededDb, tmp_path: Path
) -> None:
    artifacts, imports = tmp_path / "art", tmp_path / "in"
    imports.mkdir()
    job_id = enqueue(
        seeded,
        "cad.export",
        max_attempts=2,
        payload={"revision_id": seeded.revision_id, "format": "dxf"},
    )
    for _ in range(2):
        assert _crashing_worker(seeded, artifacts, imports, "claimed") == -9
        time.sleep(LEASE + 0.5)
    consumer = _in_process_worker(seeded, artifacts, imports)
    assert consumer.run_once() is False  # agotó intentos: se marca fallido, no se reclama
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["error"] == "lease expirado sin reintentos"
    assert row["attempts"] == 2


def test_heartbeat_keeps_a_long_job_from_being_reclaimed(seeded: SeededDb, tmp_path: Path) -> None:
    job_id = enqueue(seeded, "cad.export")
    seen: dict[str, Any] = {}

    def slow(job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]:
        time.sleep(LEASE * 2.5)  # más que el lease: solo sobrevive por el latido
        with connect(seeded.url) as conn:
            seen["stolen"] = JobQueue(conn, LEASE).claim(["cad.export"])
        return {"ok": True}

    consumer = Consumer(
        database_url=seeded.url,
        handlers={"cad.export": slow},
        lease_seconds=LEASE,
        heartbeat_seconds=HEARTBEAT,
    )
    assert consumer.run_once() is True
    assert seen["stolen"] is None
    row = job_row(seeded, job_id)
    assert row["status"] == "done" and row["attempts"] == 1


def test_handler_error_is_retried_then_recorded(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export", max_attempts=2)

    def broken(job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]:
        raise RuntimeError("disco lleno")

    consumer = Consumer(
        database_url=seeded.url,
        handlers={"cad.export": broken},
        lease_seconds=LEASE,
        heartbeat_seconds=HEARTBEAT,
    )
    assert consumer.run_once() is True
    assert job_row(seeded, job_id)["status"] == "queued"
    assert consumer.run_once() is True
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["error"] == "RuntimeError: disco lleno"
