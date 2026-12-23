"""After a scan is ready: what each thing in it is, said by the big model from the key photos.

The AI lives in TypeScript, behind `ai-adapter` (AGENTS.md). Here its program is run on a folder
with the geometry and the photos, and what it leaves is written in the database. The program gets
no address and no key: only this side talks with the database and with the store."""

from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb

from model_worker.errors import ScanError
from model_worker.photos import MAX_FILE_BYTES
from model_worker.process import Caps, ProgramError, run
from model_worker.storage import PhotoStore, StorageError
from model_worker.workspace import workspace

log = logging.getLogger(__name__)

SCRIPT = Path(__file__).resolve().parents[4] / "packages/scan-model/scripts/recognise.ts"
MAX_PHOTOS = 12
"""The same as `MAX_PHOTOS` of scan-model: it would not look at more."""


@dataclass(frozen=True)
class Recogniser:
    node: str
    caps: Caps
    env: Mapping[str, str] = field(default_factory=dict)
    script: Path = SCRIPT

    def recognise(
        self, conn: psycopg.Connection[Any], store: PhotoStore, folder: str, org: Any, scan: UUID
    ) -> str:
        """How it went, in one word. It never fails for what the AI, the program or the store do:
        the scan is already saved and is good without this."""
        try:
            return self._recognise(conn, store, folder, org, scan)
        except (ProgramError, StorageError, ScanError, OSError, ValueError, KeyError) as error:
            # Never what the program wrote: it may repeat something of the client.
            log.warning("scan %s stays without names: %s", scan, type(error).__name__)
            return "failed"
        except psycopg.Error as error:
            if conn.broken:
                raise
            log.warning("scan %s stays without names: %s", scan, error.sqlstate)
            return "failed"

    def _recognise(
        self, conn: psycopg.Connection[Any], store: PhotoStore, folder: str, org: Any, scan: UUID
    ) -> str:
        with workspace() as work:
            # As the database gives it, also right after saving it: the key depends on it.
            geometry = _load(conn, scan, "-")["geometry"]
            (work / "geometry.json").write_text(json.dumps(geometry), encoding="utf-8")
            photos = [p["file"] for p in geometry["photos"] if p["key"]][:MAX_PHOTOS]
            for name in photos:
                store.fetch(f"{folder}/{name}", work / name, MAX_FILE_BYTES)
            self._run("key", work)
            key = str(_read(work / "key.json")["cache_key"])
            if _load(conn, scan, key)["built"] is not None:
                return "kept"
            try:
                self._run("run", work, str(org))
            finally:
                # Also when it ended badly: the calls that were made, were made.
                self._count(conn, work / "calls.json", org)
            found = _read(work / "out.json")["recognised"]
            if found is None:
                return "cut"
            conn.execute(
                b"select levanta.save_scan_model(%s, %s, %s, %s::numeric, %s::jsonb)",
                (scan, found["cache_key"], found["model"], _spent(work), Jsonb(found["built"])),
            )
            return "saved"

    def _run(self, mode: str, work: Path, *rest: str) -> None:
        run([self.node, str(self.script), mode, str(work), *rest], work, self.caps, self.env)

    def _count(self, conn: psycopg.Connection[Any], path: Path, org: Any) -> None:
        """One row of the ledger for each call, written as the web writes its own
        (`apps/web/lib/costs/ledger.ts`)."""
        if not path.is_file():
            return
        for call in _read(path):
            ref = {
                "model": call["model"],
                "purpose": call["purpose"],
                "ok": call["ok"],
                "error": call.get("errorCode"),
                "input_tokens": call["inputTokens"],
                "output_tokens": call["outputTokens"],
                "latency_ms": call["latencyMs"],
                "billing": call.get("billing", "metered"),
                "fallback_from": call.get("fallbackFrom"),
            }
            conn.execute(
                b"insert into public.cost_ledger (org_id, source, provider, ref, usd, at)"
                b" values (%s, %s, %s, %s, %s::numeric, %s::timestamptz)",
                (org, call["source"], call["provider"], json.dumps(ref), call["usd"], call["at"]),
            )


def _spent(work: Path) -> float:
    path = work / "calls.json"
    return sum(float(call["usd"]) for call in _read(path)) if path.is_file() else 0.0


def _load(conn: psycopg.Connection[Any], scan: UUID, key: str) -> dict[str, Any]:
    row = conn.execute(b"select * from levanta.load_scan_model(%s, %s)", (scan, key)).fetchone()
    assert row is not None
    return dict(row)


def _read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))
