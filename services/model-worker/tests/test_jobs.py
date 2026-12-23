"""The job `scan.reconstruct`: with an imitation of the database, and with PostgreSQL and the
migrations of the repo when `ARQUIAGENT_TEST_DATABASE_URL` says where (AC-E7)."""

from __future__ import annotations

import json
import os
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, cast

import psycopg
import pytest
from cad_worker.consumer import Consumer, HandlerContext, NonRetryableError, no_checkpoint
from cad_worker.queue import ClaimedJob
from files import jpeg
from model_worker import jobs, storage
from model_worker.errors import ScanError
from model_worker.jobs import JOB_TYPE, LostTurn, ReconstructScan
from model_worker.photos import PhotoFile
from model_worker.pipeline import Pipeline
from model_worker.scene import Scene
from model_worker.storage import StorageError
from rooms import RECT, photograph
from test_storage import Folder

SCENE = photograph(RECT)
COUNT = len(SCENE.views)
ORG, SURVEY, SCAN, JOB = (str(uuid.UUID(int=i)) for i in (1, 2, 3, 4))


@pytest.fixture(autouse=True)
def without_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(storage, "WAITS", (0,))


@dataclass
class Store(Folder):
    org: str = ORG
    survey: str = SURVEY
    down: bool = False

    def names(self, folder: str, prefix: str, most: int) -> list[str]:
        if self.down:
            raise StorageError("no answer")
        assert folder == f"{self.org}/{self.survey}"
        return sorted(self.files)[:most]


@dataclass
class Poses:
    """The invented scene, with the names the photos came with."""

    error: ScanError | None = None
    times: int = 0

    def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
        self.times += 1
        if self.error:
            raise self.error
        from dataclasses import replace

        views = [replace(v, file=p.name) for v, p in zip(SCENE.views, photos, strict=True)]
        return replace(SCENE, views=views)


def photos_of(scan: str, count: int = COUNT) -> dict[str, bytes]:
    return {f"{scan}-{i:03d}.jpg": jpeg() for i in range(count)}


def sql_error(state: str) -> psycopg.Error:
    return psycopg.errors.lookup(state)("boom")


@dataclass
class Database:
    """Answers the two functions and writes down what it was asked."""

    status: str = "running"
    fail_start: str = ""
    fail_finish: str = ""
    finished: list[tuple[Any, ...]] = field(default_factory=list)
    started: list[tuple[Any, ...]] = field(default_factory=list)

    def execute(self, sql: bytes, params: tuple[Any, ...]) -> Database:
        if b"start_scan" in sql:
            self.started.append(params)
            if self.fail_start:
                raise sql_error(self.fail_start)
        else:
            assert b"finish_scan" in sql
            if self.fail_finish:
                raise sql_error(self.fail_finish)
            self.finished.append(params)
        return self

    def fetchone(self) -> dict[str, Any]:
        return {"org_id": ORG, "survey_id": SURVEY, "photo_count": COUNT, "status": self.status}


JOB_ROW = ClaimedJob(
    JOB, JOB_TYPE, None, None, {"org_id": "x", "survey_id": "y", "scan_id": SCAN}, 2, 3
)


def run(
    database: Database,
    store: Store | None = None,
    poses: Poses | None = None,
    job: ClaimedJob = JOB_ROW,
) -> dict[str, Any]:
    handler = ReconstructScan(store or Store(photos_of(SCAN)), Pipeline(poses or Poses()))
    return handler(job, HandlerContext(cast(Any, database), no_checkpoint))


def test_a_scan_is_saved_with_its_turn() -> None:
    database = Database()
    result = run(database)
    turn = (uuid.UUID(SCAN), uuid.UUID(JOB), 2)
    assert database.started == [turn]
    [(*with_turn, geometry, engine, code)] = database.finished
    assert tuple(with_turn) == turn
    assert (engine, code) == ("synthetic 1", None)
    assert len(geometry.obj["walls"]) == 4
    assert geometry.obj["photos"][0]["file"] == f"{SCAN}-000.jpg"
    assert result == {"scan_id": SCAN, "engine": "synthetic 1", "warnings": []}


def test_a_scan_already_ready_is_not_done_again() -> None:
    database, store = Database(status="ready"), Store(photos_of(SCAN))
    assert run(database, store)["repeated"] is True
    assert store.fetched == [] and database.finished == []


@pytest.mark.parametrize(
    ("files", "code"),
    [
        (photos_of(SCAN, 3), "PHOTOS_MISSING"),
        ({**photos_of(SCAN, COUNT - 1), f"{SCAN}-ñ.jpg": jpeg()}, "BAD_PHOTO_NAME"),
        ({**photos_of(SCAN), f"{SCAN}-000.jpg": b"<html>"}, "NOT_AN_IMAGE"),
        ({**photos_of(SCAN), f"{SCAN}-000.jpg": jpeg(60_000, 60_000)}, "PHOTO_TOO_BIG"),
    ],
)
def test_bad_photos_end_the_scan_before_opening_them(files: dict[str, bytes], code: str) -> None:
    database, poses = Database(), Poses()
    with pytest.raises(NonRetryableError, match=code):
        run(database, Store(files), poses)
    assert [f[3:] for f in database.finished] == [(None, None, code)]
    assert poses.times == 0


def test_what_may_work_later_is_left_to_the_queue() -> None:
    database = Database()
    with pytest.raises(StorageError):
        run(database, Store(photos_of(SCAN), down=True))
    with pytest.raises(ScanError):
        run(database, poses=Poses(ScanError("COLMAP_MISSING", "x", retryable=True)))
    assert database.finished == []


def test_what_would_repeat_is_final() -> None:
    database = Database()
    with pytest.raises(NonRetryableError):
        run(database, poses=Poses(ScanError("TOO_SLOW", "x")))
    assert database.finished[0][3:] == (None, None, "TOO_SLOW")


def test_a_lost_turn_writes_nothing() -> None:
    database, store = Database(fail_start="55000"), Store(photos_of(SCAN))
    with pytest.raises(LostTurn):
        run(database, store)
    assert store.fetched == [] and database.finished == []
    for poses in (Poses(), Poses(ScanError("TOO_SLOW", "x"))):
        with pytest.raises(LostTurn):
            run(Database(fail_finish="55000"), poses=poses)


@pytest.mark.parametrize("state", ["42501", "23503", "23514", "22023"])
def test_what_the_database_refuses_is_not_repeated(state: str) -> None:
    with pytest.raises(NonRetryableError, match=state):
        run(Database(fail_start=state))
    with pytest.raises(NonRetryableError, match=state):
        run(Database(fail_finish=state))


def test_a_database_that_is_down_is_tried_again() -> None:
    with pytest.raises(psycopg.OperationalError):
        run(Database(fail_finish="57P01"))


@pytest.mark.parametrize("payload", [{}, {"scan_id": None}, {"scan_id": 3}, {"scan_id": "x'; --"}])
def test_a_job_without_a_scan(payload: dict[str, Any]) -> None:
    database = Database()
    with pytest.raises(NonRetryableError):
        run(database, job=ClaimedJob(JOB, JOB_TYPE, None, None, payload, 1, 3))
    assert database.started == []


def test_a_geometry_that_does_not_fit(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(jobs, "MAX_GEOMETRY_BYTES", 100)
    database = Database()
    with pytest.raises(NonRetryableError):
        run(database)
    assert database.finished[0][3:] == (None, None, "GEOMETRY_TOO_BIG")


# ── With PostgreSQL ──────────────────────────────────────────

SUPABASE = Path(
    os.environ.get("ARQUIAGENT_SUPABASE_DIR") or Path(__file__).resolve().parents[3] / "supabase"
)


@dataclass
class Live:
    url: str
    org: str
    survey: str
    scan: str
    admin: psycopg.Connection[Any]

    def one(self, sql: str, *params: Any) -> Any:
        row = self.admin.execute(sql.encode(), params).fetchone()
        assert row is not None
        return row[0] if len(row) == 1 else row

    def request(self) -> str:
        """What the app does when the photos are up."""
        with self.admin.transaction():
            self.admin.execute("set local role authenticated")
            claims = json.dumps({"sub": str(self.user), "role": "authenticated"})
            self.admin.execute("select set_config('request.jwt.claims', %s, true)", (claims,))
            return str(self.one("select levanta.request_scan(%s)", self.scan))

    user: uuid.UUID = field(default_factory=uuid.uuid4)

    def consume(self, store: Store, poses: Poses) -> bool:
        handler = ReconstructScan(store, Pipeline(poses))
        return Consumer(
            database_url=self.url,
            handlers={JOB_TYPE: handler},
            lease_seconds=60,
            heartbeat_seconds=0.2,
        ).run_once()

    def state(self) -> tuple[Any, ...]:
        return cast(
            tuple[Any, ...],
            self.one(
                "select s.status, s.error_code, s.engine, j.status, j.attempts "
                "from levanta.scan s join public.job j on j.id = s.job_id where s.id = %s",
                self.scan,
            ),
        )


@pytest.fixture
def live() -> Iterator[Live]:
    url = os.environ.get("ARQUIAGENT_TEST_DATABASE_URL", "").strip()
    if not url:
        pytest.skip("ARQUIAGENT_TEST_DATABASE_URL is not set")
    if not list((SUPABASE / "migrations").glob("*_levanta_scan.sql")):
        pytest.skip("the migration of the scans is not in this branch yet")
    name = f"scan_{uuid.uuid4().hex[:12]}"
    base = url.rpartition("/")[0]
    with psycopg.connect(url, autocommit=True) as server:
        server.execute(f'create database "{name}"'.encode())
        try:
            with psycopg.connect(f"{base}/{name}", autocommit=True) as admin:
                stub = SUPABASE / "tests" / "fixtures" / "supabase-stub.sql"
                for path in [stub, *sorted((SUPABASE / "migrations").glob("*.sql"))]:
                    with admin.transaction():
                        admin.execute(path.read_bytes())
                found = Live(f"{base}/{name}", "", str(uuid.uuid4()), str(uuid.uuid4()), admin)
                admin.execute("insert into auth.users (id) values (%s)", (found.user,))
                found.org = str(found.one("insert into org (name) values ('x') returning id"))
                admin.execute(
                    "insert into membership (org_id, user_id, role) values (%s, %s, 'admin')",
                    (found.org, found.user),
                )
                admin.execute(
                    "insert into levanta.survey (id, org_id, name) values (%s, %s, 'x')",
                    (found.survey, found.org),
                )
                admin.execute(
                    "insert into levanta.scan (id, org_id, survey_id, photo_count) "
                    "values (%s, %s, %s, %s)",
                    (found.scan, found.org, found.survey, COUNT),
                )
                yield found
        finally:
            server.execute(f'drop database if exists "{name}" with (force)'.encode())


def test_live_a_scan_ends_ready_and_repeating_does_nothing(live: Live) -> None:
    store, poses = Store(photos_of(live.scan), org=live.org, survey=live.survey), Poses()
    job = live.request()
    assert live.consume(store, poses)
    assert live.state() == ("ready", None, "synthetic 1", "done", 1)
    saved = live.one("select geometry::text from levanta.scan")
    # As if the worker had died after saving: the queue gives the job again.
    live.admin.execute("update job set status = 'queued' where id = %s", (job,))
    assert live.consume(store, poses)
    assert live.state() == ("ready", None, "synthetic 1", "done", 2)
    assert live.one("select geometry::text from levanta.scan") == saved
    assert poses.times == 1
    assert not live.consume(store, poses)


def test_live_bad_photos_end_and_a_passing_error_does_not(live: Live) -> None:
    store = Store(photos_of(live.scan), org=live.org, survey=live.survey, down=True)
    live.request()
    live.consume(store, Poses())
    assert live.state() == ("running", None, None, "queued", 1)
    store.down = False
    store.files[f"{live.scan}-000.jpg"] = b"not an image"
    live.consume(store, Poses())
    assert live.state() == ("failed", "NOT_AN_IMAGE", None, "failed", 2)
    store.files[f"{live.scan}-000.jpg"] = jpeg()
    live.request()
    live.consume(store, Poses())
    assert live.state()[0] == "ready"


def test_live_a_late_worker_writes_nothing(live: Live) -> None:
    store = Store(photos_of(live.scan), org=live.org, survey=live.survey)
    live.request()

    class Slow(Poses):
        def locate(self, photos: list[PhotoFile], work: Path) -> Scene:
            live.admin.execute("update job set attempts = attempts + 1")  # another one took it
            return super().locate(photos, work)

    live.consume(store, Slow())
    assert live.state() == ("running", None, None, "running", 2)
