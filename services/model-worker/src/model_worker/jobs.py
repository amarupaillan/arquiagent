"""The job `scan.reconstruct`, on the queue of cad-worker.

Order: claim the job, `levanta.start_scan`, reconstruct, `levanta.finish_scan`, close the job. The
database decides whose turn it is with the job and its attempt, so a late worker changes nothing.
`finish_scan` with an error is final: it is only for what the same photos would repeat. Anything
else goes back to the queue, and when there are no attempts left the database closes the scan.

Once the scan is saved, and only if SCAN_AI says so, the big model says what each thing is
(`recognise.py`). The scan is already ready by then: if that fails, it stays ready without names."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

import psycopg
from cad_worker.consumer import HandlerContext, NonRetryableError
from cad_worker.queue import ClaimedJob
from psycopg.types.json import Jsonb

from model_worker.errors import ScanError
from model_worker.photos import check_photos
from model_worker.pipeline import Pipeline
from model_worker.recognise import Recogniser
from model_worker.storage import PhotoStore, download_photos
from model_worker.workspace import workspace

JOB_TYPE = "scan.reconstruct"
MAX_GEOMETRY_BYTES = 2_000_000
"""A little under the 2 MiB of `levanta.scan`."""


class LostTurn(Exception):
    """Another worker has the scan, or it was cancelled. There is nothing left to write."""


def _call(ctx: HandlerContext, sql: str, params: Sequence[Any]) -> dict[str, Any] | None:
    try:
        return ctx.conn.execute(sql.encode(), params).fetchone()
    except psycopg.Error as error:
        if error.sqlstate == "55000":
            raise LostTurn("the turn for this scan is no longer ours") from error
        if error.sqlstate in ("42501", "23503", "23514", "22023"):
            raise NonRetryableError(f"levanta: {error.sqlstate}") from error
        raise


@dataclass(frozen=True)
class ReconstructScan:
    store: PhotoStore
    pipeline: Pipeline
    recogniser: Recogniser | None = None

    def __call__(self, job: ClaimedJob, ctx: HandlerContext) -> dict[str, Any]:
        try:
            scan = UUID(job.payload["scan_id"])
        except (KeyError, ValueError, TypeError, AttributeError) as error:
            raise NonRetryableError("the job does not say which scan") from error
        turn = (scan, UUID(job.id), job.attempts)
        # Whose it is comes from the database, not from the job.
        row = _call(ctx, "select * from levanta.start_scan(%s, %s, %s)", turn)
        assert row is not None
        if row["status"] == "ready":  # an earlier attempt saved it and died before closing
            return {"scan_id": str(scan), "repeated": True, **self._recognise(ctx, row, scan)}
        try:
            geometry, engine = self._reconstruct(row, str(scan))
        except ScanError as error:
            if error.retryable:
                raise
            self._finish(ctx, turn, None, None, error.code)
            raise NonRetryableError(f"{error.code}: {error.message}") from error
        ctx.checkpoint("reconstructed")
        self._finish(ctx, turn, Jsonb(geometry), engine, None)
        warnings = sorted({w["code"] for w in geometry["warnings"]})
        return {
            "scan_id": str(scan),
            "engine": engine,
            "warnings": warnings,
            **self._recognise(ctx, row, scan),
        }

    def _recognise(self, ctx: HandlerContext, row: dict[str, Any], scan: UUID) -> dict[str, str]:
        if self.recogniser is None:
            return {}
        folder = f"{row['org_id']}/{row['survey_id']}"
        return {"ai": self.recogniser.recognise(ctx.conn, self.store, folder, row["org_id"], scan)}

    def _reconstruct(self, row: dict[str, Any], scan: str) -> tuple[dict[str, Any], str]:
        with workspace() as folder:
            download_photos(
                self.store,
                str(row["org_id"]),
                str(row["survey_id"]),
                scan,
                int(row["photo_count"]),
                folder,
            )
            found = self.pipeline.reconstruct(check_photos(folder))
        geometry: dict[str, Any] = json.loads(found.to_json())
        if len(json.dumps(geometry).encode()) > MAX_GEOMETRY_BYTES:
            raise ScanError("GEOMETRY_TOO_BIG", "La geometría salió demasiado grande.")
        return geometry, f"{found.engine.name} {found.engine.version}"[:120]

    def _finish(
        self,
        ctx: HandlerContext,
        turn: tuple[UUID, UUID, int],
        geometry: Jsonb | None,
        engine: str | None,
        code: str | None,
    ) -> None:
        sql = "select levanta.finish_scan(%s, %s, %s, %s::jsonb, %s::text, %s::text)"
        _call(ctx, sql, (*turn, geometry, engine, code))
