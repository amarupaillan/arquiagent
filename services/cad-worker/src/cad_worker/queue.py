"""Cola de trabajos sobre la tabla `job` (W09) con `SKIP LOCKED`.

Reglas (docs/PLAN.md A14, docs/DATA_MODEL.md):
- Reclamar: un `queued` o un `running` sin latido dentro del lease, con `attempts < max_attempts`.
- Cada reclamo incrementa `attempts`. Ese número es el token de propiedad: latido, cierre y
  fallo solo afectan la fila si siguen `status = 'running' and attempts = <mi intento>`.
  Así un worker cuyo lease venció no puede cerrar un trabajo que ya tomó otro.
- Un `running` vencido sin intentos restantes pasa a `failed` (`reap_expired`).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb


@dataclass(frozen=True)
class ClaimedJob:
    id: str
    type: str
    project_id: str | None
    idem_key: str | None
    payload: dict[str, Any]
    attempts: int
    max_attempts: int


_CLAIM_SQL = """
with candidate as (
  select id from job
  where type = any(%(types)s)
    and attempts < max_attempts
    and (
      status = 'queued'
      or (status = 'running' and heartbeat_at < now() - make_interval(secs => %(lease)s))
    )
  order by created_at
  for update skip locked
  limit 1
)
update job j
   set status = 'running', attempts = j.attempts + 1, heartbeat_at = now()
  from candidate
 where j.id = candidate.id
returning j.id, j.type, j.project_id, j.idem_key, j.payload, j.attempts, j.max_attempts
"""


class JobQueue:
    """Operaciones de cola sobre una conexión. Una conexión por hilo."""

    def __init__(self, conn: psycopg.Connection[dict[str, Any]], lease_seconds: int) -> None:
        if lease_seconds <= 0:
            raise ValueError("lease_seconds debe ser positivo")
        self._conn = conn
        self._lease = lease_seconds

    def claim(self, types: list[str]) -> ClaimedJob | None:
        if not types:
            raise ValueError("se requiere al menos un tipo de trabajo")
        with self._conn.cursor() as cur:
            cur.execute(_CLAIM_SQL, {"types": types, "lease": self._lease})
            row = cur.fetchone()
        if row is None:
            return None
        return ClaimedJob(
            id=str(row["id"]),
            type=str(row["type"]),
            project_id=None if row["project_id"] is None else str(row["project_id"]),
            idem_key=row["idem_key"],
            payload=dict(row["payload"]),
            attempts=int(row["attempts"]),
            max_attempts=int(row["max_attempts"]),
        )

    def heartbeat(self, job: ClaimedJob) -> bool:
        with self._conn.cursor() as cur:
            cur.execute(
                "update job set heartbeat_at = now() "
                "where id = %s and status = 'running' and attempts = %s",
                (UUID(job.id), job.attempts),
            )
            return cur.rowcount == 1

    def complete(self, job: ClaimedJob, result: dict[str, Any]) -> bool:
        with self._conn.cursor() as cur:
            cur.execute(
                "update job set status = 'done', result = %s, error = null, "
                "finished_at = now(), heartbeat_at = now() "
                "where id = %s and status = 'running' and attempts = %s",
                (Jsonb(result), UUID(job.id), job.attempts),
            )
            return cur.rowcount == 1

    def fail(self, job: ClaimedJob, error: str, *, retryable: bool) -> bool:
        """Devuelve el trabajo a `queued` si hay reintentos; si no, lo marca `failed`."""
        retry = retryable and job.attempts < job.max_attempts
        status = "queued" if retry else "failed"
        finished = "null" if retry else "now()"
        with self._conn.cursor() as cur:
            cur.execute(
                f"update job set status = %s, error = %s, finished_at = {finished}, "
                "heartbeat_at = null "
                "where id = %s and status = 'running' and attempts = %s",
                (status, error[:2000], UUID(job.id), job.attempts),
            )
            return cur.rowcount == 1

    def reap_expired(self) -> int:
        """Marca como `failed` los `running` vencidos que ya no tienen reintentos."""
        with self._conn.cursor() as cur:
            cur.execute(
                "update job set status = 'failed', error = 'lease expirado sin reintentos', "
                "finished_at = now() "
                "where status = 'running' and attempts >= max_attempts "
                "and heartbeat_at < now() - make_interval(secs => %s)",
                (self._lease,),
            )
            return cur.rowcount
