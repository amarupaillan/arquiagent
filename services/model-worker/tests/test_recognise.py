"""What each thing is, asked after the scan is saved: with a program that stands in for the real
one, which is tested in packages/scan-model."""

from __future__ import annotations

import json
import sys
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

import psycopg
import pytest
from cad_worker.consumer import Consumer, HandlerContext, no_checkpoint
from model_worker import storage
from model_worker.config import ConfigError, WorkerSettings
from model_worker.jobs import JOB_TYPE, ReconstructScan
from model_worker.pipeline import Pipeline
from model_worker.process import MIB, Caps
from model_worker.recognise import Recogniser
from test_jobs import JOB_ROW, ORG, SCAN, Database, Live, Poses, Store, live, photos_of, sql_error

__all__ = ["live"]

CAPS = Caps(seconds=20, memory_bytes=512 * MIB)
CALL = {
    "requestId": "r",
    "orgId": ORG,
    "purpose": "scan",
    "source": "llm",
    "provider": "claude-subscription",
    "model": "claude-opus-5-6",
    "inputTokens": 900,
    "outputTokens": 90,
    "latencyMs": 5,
    "usd": 0,
    "ok": True,
    "billing": "subscription",
    "at": "2026-12-23T00:00:00.000Z",
}
BUILT = {"remembered": {}, "room": {"names": {"b1": "el horno"}}}
PROGRAM = """
import json, os, pathlib, sys
mode, folder = sys.argv[1], pathlib.Path(sys.argv[2])
geometry = json.loads((folder / "geometry.json").read_text())
assert all((folder / p["file"]).is_file() for p in geometry["photos"][:12] if p["key"])
if mode == "key":
    (folder / "key.json").write_text(json.dumps({"cache_key": "k1"}))
    sys.exit()
(folder / "calls.json").write_text(json.dumps([CALL]))
if END == "crash":
    sys.exit("a secret of the client")
found = {"cache_key": "k1", "model": "claude-opus-5-6", "built": BUILT}
(folder / "out.json").write_text(
    json.dumps({"recognised": None if END == "cut" else found, "stopped": None})
)
"""


@pytest.fixture(autouse=True)
def without_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(storage, "WAITS", (0,))


def program(folder: Path, end: str = "well") -> Recogniser:
    script = folder / "program.py"
    script.write_text(f"CALL, BUILT, END = {CALL!r}, {BUILT!r}, {end!r}\n{PROGRAM}")
    return Recogniser(sys.executable, CAPS, script=script)


@dataclass
class Tables(Database):
    """The functions of the model too."""

    built: dict[str, Any] | None = None
    fail_save: str = ""
    broken: bool = False
    ledger: list[tuple[Any, ...]] = field(default_factory=list)
    saved: list[tuple[Any, ...]] = field(default_factory=list)
    loading: str | None = None

    def execute(self, sql: bytes, params: tuple[Any, ...]) -> Tables:
        self.loading = None
        if b"load_scan_model" in sql:
            self.loading = params[1]
        elif b"cost_ledger" in sql:
            self.ledger.append(params)
        elif b"save_scan_model" in sql:
            if self.fail_save:
                raise sql_error(self.fail_save)
            self.saved.append(params)
        else:
            super().execute(sql, params)
        return self

    def fetchone(self) -> dict[str, Any]:
        if self.loading is None:
            return super().fetchone()
        geometry = self.finished[0][3].obj
        return {"geometry": geometry, "built": self.built if self.loading == "k1" else None}


def run(tables: Tables, recogniser: Recogniser | None, store: Store | None = None) -> Any:
    handler = ReconstructScan(store or Store(photos_of(SCAN)), Pipeline(Poses()), recogniser)
    return handler(JOB_ROW, HandlerContext(cast(Any, tables), no_checkpoint))


def test_the_answer_and_its_calls_are_kept(tmp_path: Path) -> None:
    tables = Tables()
    assert run(tables, program(tmp_path))["ai"] == "saved"
    [(scan, key, model, usd, built)] = tables.saved
    assert (str(scan), key, model, usd) == (SCAN, "k1", "claude-opus-5-6", 0)
    assert built.obj == BUILT
    [(org, source, provider, ref, cost, _)] = tables.ledger
    assert (org, source, provider, cost) == (ORG, "llm", "claude-subscription", 0)
    assert json.loads(ref)["input_tokens"] == 900


def test_without_permission_no_photo_is_even_asked_for() -> None:
    tables, store = Tables(), Store(photos_of(SCAN))
    assert "ai" not in run(tables, None, store)
    assert len(store.fetched) == len(photos_of(SCAN))
    assert tables.ledger == tables.saved == []


def test_what_is_already_there_is_not_asked_again(tmp_path: Path) -> None:
    tables = Tables(built=BUILT)
    assert run(tables, program(tmp_path))["ai"] == "kept"
    assert tables.ledger == tables.saved == []


@pytest.mark.parametrize(("end", "said"), [("crash", "failed"), ("cut", "cut")])
def test_the_scan_stays_ready_when_the_ai_does_not_answer(
    tmp_path: Path, caplog: pytest.LogCaptureFixture, end: str, said: str
) -> None:
    tables = Tables()
    assert run(tables, program(tmp_path, end))["ai"] == said
    assert len(tables.finished) == 1 and tables.saved == []
    assert len(tables.ledger) == 1, "a call that was made is counted"
    assert "secret" not in caplog.text


def test_what_the_database_refuses_does_not_undo_the_scan(tmp_path: Path) -> None:
    assert run(Tables(fail_save="23514"), program(tmp_path))["ai"] == "failed"
    with pytest.raises(psycopg.Error):
        run(Tables(fail_save="57P01", broken=True), program(tmp_path))


def test_it_is_off_unless_asked_for(tmp_path: Path) -> None:
    env = {
        "DATABASE_URL": "postgresql://u@h/d",
        "SCAN_STORAGE_URL": "https://x",
        "SCAN_STORAGE_KEY": "sb_secret_x",
        "PATH": str(tmp_path),
        "HOME": "/home/x",
    }
    assert WorkerSettings.from_env(env).recogniser is None
    with pytest.raises(ConfigError, match="node y claude"):
        WorkerSettings.from_env({**env, "SCAN_AI": "claude-cli"})
    with pytest.raises(ConfigError):
        WorkerSettings.from_env({**env, "SCAN_AI": "yes"})
    for name in ("node", "claude"):
        (tmp_path / name).write_text("#!/bin/sh\n")
        (tmp_path / name).chmod(0o755)
    found = WorkerSettings.from_env({**env, "SCAN_AI": "claude-cli"}).recogniser
    assert found is not None
    assert found.env == {"PATH": str(tmp_path), "HOME": "/home/x"}, "no address and no key"


def test_live_the_model_is_saved_once(live: Live, tmp_path: Path) -> None:
    store = Store(photos_of(live.scan), org=live.org, survey=live.survey)
    job = live.request()
    handler = ReconstructScan(store, Pipeline(Poses()), program(tmp_path))
    consumer = Consumer(
        database_url=live.url,
        handlers={JOB_TYPE: handler},
        lease_seconds=60,
        heartbeat_seconds=0.2,
    )
    assert consumer.run_once()
    assert live.state()[0] == "ready"
    assert live.one("select built from levanta.scan_model") == BUILT
    assert live.one("select count(*), sum(usd) from public.cost_ledger") == (1, 0)
    # The queue gives it again: the answer is there, and nobody is asked.
    live.admin.execute("update job set status = 'queued' where id = %s", (uuid.UUID(job),))
    assert consumer.run_once()
    assert live.one("select result->>'ai' from public.job") == "kept"
    assert live.one("select count(*) from public.cost_ledger") == 1
