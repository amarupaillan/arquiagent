"""Consumidor genérico de la cola: latido en hilo propio, reintentos e idempotencia.

Un trabajo se ejecuta con su handler; el resultado se registra solo si el token de propiedad
(`attempts`) sigue siendo el nuestro. Si el proceso muere a mitad, el lease vence y otro worker
reclama el trabajo: el handler debe ser idempotente (artefactos con nombre derivado de la clave
de idempotencia, publicados con reemplazo atómico).
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any, Protocol

import psycopg
from psycopg.rows import dict_row

from cad_worker.queue import ClaimedJob, JobQueue

log = logging.getLogger(__name__)

Checkpoint = Callable[[str], None]


def no_checkpoint(_: str) -> None:
    """Punto de control por defecto: no hace nada."""


class NonRetryableError(Exception):
    """Error determinista: el trabajo falla sin reintentos."""


@dataclass(frozen=True)
class HandlerContext:
    conn: psycopg.Connection[dict[str, Any]]
    checkpoint: Checkpoint


class Handler(Protocol):
    def __call__(self, job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]: ...


class Consumer:
    def __init__(
        self,
        *,
        database_url: str,
        handlers: Mapping[str, Handler],
        lease_seconds: int,
        heartbeat_seconds: float,
        checkpoint: Checkpoint = no_checkpoint,
    ) -> None:
        if not handlers:
            raise ValueError("se requiere al menos un handler")
        if not 0 < heartbeat_seconds < lease_seconds:
            raise ValueError("se exige 0 < latido < lease")
        self._url = database_url
        self._handlers = dict(handlers)
        self._lease = lease_seconds
        self._heartbeat = heartbeat_seconds
        self._checkpoint = checkpoint

    def run_once(self) -> bool:
        """Procesa como máximo un trabajo. Devuelve True si reclamó uno."""
        with (
            psycopg.connect(self._url, autocommit=True, row_factory=dict_row) as conn,
            psycopg.connect(self._url, autocommit=True, row_factory=dict_row) as hb_conn,
        ):
            queue = JobQueue(conn, self._lease)
            queue.reap_expired()
            job = queue.claim(sorted(self._handlers))
            if job is None:
                return False
            self._checkpoint("claimed")
            self._execute(job, conn, JobQueue(hb_conn, self._lease), queue)
            return True

    def _execute(
        self,
        job: ClaimedJob,
        conn: psycopg.Connection[dict[str, Any]],
        hb_queue: JobQueue,
        queue: JobQueue,
    ) -> None:
        stop = threading.Event()
        lost = threading.Event()
        beat = threading.Thread(target=self._beat, args=(hb_queue, job, stop, lost), daemon=True)
        beat.start()
        try:
            handler = self._handlers[job.type]
            ctx = HandlerContext(conn=conn, checkpoint=self._checkpoint)
            result = handler(job, ctx)
            stop.set()
            beat.join()
            self._checkpoint("before_complete")
            if not queue.complete(job, result):
                log.warning("job %s: lease perdido antes de cerrar; no se registra", job.id)
        except NonRetryableError as exc:
            stop.set()
            beat.join()
            queue.fail(job, str(exc), retryable=False)
        except Exception as exc:
            stop.set()
            beat.join()
            log.exception("job %s (%s) falló", job.id, job.type)
            queue.fail(job, f"{type(exc).__name__}: {exc}", retryable=True)
        finally:
            stop.set()
            beat.join()

    def _beat(
        self, hb_queue: JobQueue, job: ClaimedJob, stop: threading.Event, lost: threading.Event
    ) -> None:
        while not stop.wait(self._heartbeat):
            try:
                if not hb_queue.heartbeat(job):
                    lost.set()
                    log.warning("job %s: lease perdido (otro worker lo reclamó)", job.id)
                    return
            except psycopg.Error:
                log.exception("job %s: latido fallido, se reintenta", job.id)
