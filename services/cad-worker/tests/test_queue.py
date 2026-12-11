"""Cola sobre Postgres real: reclamo, latido, propiedad (attempts), reintentos e idempotencia."""

from __future__ import annotations

import time
from typing import Any

import psycopg
import pytest
from cad_worker.queue import JobQueue
from psycopg.types.json import Jsonb

from tests.conftest import SeededDb
from tests.support import connect


def enqueue(
    db: SeededDb,
    job_type: str,
    *,
    idem: str | None = None,
    max_attempts: int = 2,
    payload: dict[str, Any] | None = None,
) -> str:
    with connect(db.url) as conn:
        row = conn.execute(
            "insert into job (org_id, project_id, type, payload, idem_key, max_attempts) "
            "values (%s, %s, %s, %s, %s, %s) returning id",
            (db.org_id, db.project_id, job_type, Jsonb(payload or {}), idem, max_attempts),
        ).fetchone()
    assert row is not None
    return str(row["id"])


def job_row(db: SeededDb, job_id: str) -> dict[str, Any]:
    with connect(db.url) as conn:
        row = conn.execute(
            "select status, attempts, error, result, heartbeat_at, finished_at "
            "from job where id = %s",
            (job_id,),
        ).fetchone()
    assert row is not None
    return row


def test_claim_takes_oldest_queued_job_and_counts_the_attempt(seeded: SeededDb) -> None:
    first = enqueue(seeded, "cad.export")
    enqueue(seeded, "cad.export")
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=60)
        job = queue.claim(["cad.export"])
    assert job is not None and job.id == first
    assert job.attempts == 1
    assert job_row(seeded, first)["status"] == "running"


def test_claim_ignores_other_types_and_returns_none_when_empty(seeded: SeededDb) -> None:
    enqueue(seeded, "scene.generate")
    with connect(seeded.url) as conn:
        assert JobQueue(conn, lease_seconds=60).claim(["cad.export"]) is None


def test_complete_records_result_only_for_the_owner(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export")
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=60)
        job = queue.claim(["cad.export"])
        assert job is not None
        assert queue.complete(job, {"artifact": "x.dxf"}) is True
        assert queue.complete(job, {"artifact": "otro"}) is False  # ya cerrado
    row = job_row(seeded, job_id)
    assert row["status"] == "done"
    assert row["result"] == {"artifact": "x.dxf"}
    assert row["finished_at"] is not None


def test_expired_lease_is_reclaimed_and_old_owner_is_fenced_out(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export", max_attempts=3)
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=1)
        old = queue.claim(["cad.export"])
        assert old is not None
        time.sleep(1.2)
        new = queue.claim(["cad.export"])
        assert new is not None and new.id == job_id and new.attempts == 2
        # El dueño anterior ya no puede latir, cerrar ni fallar el trabajo.
        assert queue.heartbeat(old) is False
        assert queue.complete(old, {"artifact": "viejo"}) is False
        assert queue.fail(old, "tarde", retryable=True) is False
        assert queue.heartbeat(new) is True
    assert job_row(seeded, job_id)["status"] == "running"


def test_fail_requeues_retryable_jobs_until_attempts_run_out(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export", max_attempts=2)
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=60)
        first = queue.claim(["cad.export"])
        assert first is not None
        assert queue.fail(first, "boom", retryable=True) is True
        assert job_row(seeded, job_id)["status"] == "queued"
        second = queue.claim(["cad.export"])
        assert second is not None and second.attempts == 2
        assert queue.fail(second, "boom otra vez", retryable=True) is True
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["error"] == "boom otra vez"


def test_non_retryable_failure_is_final_at_once(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export", max_attempts=5)
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=60)
        job = queue.claim(["cad.export"])
        assert job is not None
        queue.fail(job, "formato no disponible", retryable=False)
    assert job_row(seeded, job_id)["status"] == "failed"


def test_reap_fails_expired_jobs_without_attempts_left(seeded: SeededDb) -> None:
    job_id = enqueue(seeded, "cad.export", max_attempts=1)
    with connect(seeded.url) as conn:
        queue = JobQueue(conn, lease_seconds=1)
        assert queue.claim(["cad.export"]) is not None
        time.sleep(1.2)
        assert queue.claim(["cad.export"]) is None  # sin intentos: no se reclama
        assert queue.reap_expired() == 1
    row = job_row(seeded, job_id)
    assert row["status"] == "failed"
    assert row["error"] == "lease expirado sin reintentos"


def test_idempotency_key_is_unique_per_job(seeded: SeededDb) -> None:
    enqueue(seeded, "cad.export", idem="cad.export:rev:dxf")
    with pytest.raises(psycopg.errors.UniqueViolation):
        enqueue(seeded, "cad.export", idem="cad.export:rev:dxf")
