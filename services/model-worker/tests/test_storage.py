"""Photos through the port, and the adapter against an imitation of Supabase Storage (AC-E7)."""

from __future__ import annotations

import json
import threading
from collections.abc import Iterator
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from model_worker import storage
from model_worker.errors import ScanError
from model_worker.storage import StorageError, SupabaseStorage, download_photos

ORG, SURVEY, SCAN = "org-1", "survey-1", "scan-1"


@dataclass
class Folder:
    """The port, in memory."""

    files: dict[str, bytes]
    fetched: list[str] = field(default_factory=list)

    def names(self, folder: str, prefix: str, most: int) -> list[str]:
        assert folder == f"{ORG}/{SURVEY}"
        return sorted(self.files)[:most]

    def fetch(self, path: str, to: Path, limit: int) -> int:
        self.fetched.append(path)
        return to.write_bytes(self.files[path.rpartition("/")[2]])


def names(count: int) -> list[str]:
    return [f"{SCAN}-{i:03d}.jpg" for i in range(1, count + 1)]


def get(store: Folder, count: int, folder: Path) -> None:
    download_photos(store, ORG, SURVEY, SCAN, count, folder)


def test_only_the_photos_of_this_scan(tmp_path: Path) -> None:
    store = Folder(dict.fromkeys([*names(6), "other-001.jpg", f"{SCAN}.glb"], b"x"))
    get(store, 6, tmp_path)
    assert sorted(p.name for p in tmp_path.iterdir()) == names(6)
    assert store.fetched[0] == f"{ORG}/{SURVEY}/{SCAN}-001.jpg"


@pytest.mark.parametrize(
    ("files", "count", "code"),
    [
        (names(6), 7, "PHOTOS_MISSING"),
        (names(6), 5, "TOO_MANY_PHOTOS"),
        ([], 6, "PHOTOS_MISSING"),
        (names(3), 3, "FEW_PHOTOS"),
        ([f"{SCAN}-{i:04d}.jpg" for i in range(450)], 450, "PHOTOS_MISSING"),
        ([f"{SCAN}-{i:04d}.jpg" for i in range(401)], 401, "TOO_MANY_PHOTOS"),
        ([*names(5), f"{SCAN}-a b.jpg"], 6, "BAD_PHOTO_NAME"),
        ([*names(5), f"{SCAN}-1/../../x.jpg"], 6, "BAD_PHOTO_NAME"),
        ([*names(5), f"{SCAN}-6.html"], 6, "BAD_PHOTO_NAME"),
    ],
)
def test_nothing_is_fetched_when_the_list_is_wrong(
    tmp_path: Path, files: list[str], count: int, code: str
) -> None:
    store = Folder(dict.fromkeys(files, b"x"))
    with pytest.raises(ScanError) as caught:
        get(store, count, tmp_path)
    assert caught.value.code == code
    assert store.fetched == []


def test_it_stops_when_all_together_are_too_heavy(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(storage, "MAX_TOTAL_BYTES", 25)
    store = Folder(dict.fromkeys(names(6), b"x" * 10))
    with pytest.raises(ScanError) as caught:
        get(store, 6, tmp_path)
    assert caught.value.code == "PHOTOS_TOO_BIG"
    assert len(store.fetched) == 3


@dataclass
class Shaky(Folder):
    """Fails this many times before each good answer."""

    cuts: int = 1
    left: int = 0

    def _cut(self) -> None:
        self.left = self.cuts if self.left == 0 else self.left - 1
        if self.left:
            raise StorageError("no answer")

    def names(self, folder: str, prefix: str, most: int) -> list[str]:
        self._cut()
        return super().names(folder, prefix, most)

    def fetch(self, path: str, to: Path, limit: int) -> int:
        to.write_bytes(b"half")
        self._cut()
        return super().fetch(path, to, limit)


def test_a_short_cut_is_waited_out(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    waited: list[float] = []
    monkeypatch.setattr("time.sleep", waited.append)
    get(Shaky(dict.fromkeys(names(6), b"x"), cuts=2), 6, tmp_path)
    assert waited == [2, 10] * 7
    assert {p.read_bytes() for p in tmp_path.iterdir()} == {b"x"}


def test_a_long_cut_goes_back_to_the_queue(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    waited: list[float] = []
    monkeypatch.setattr("time.sleep", waited.append)
    with pytest.raises(StorageError):
        get(Shaky(dict.fromkeys(names(6), b"x"), cuts=99), 6, tmp_path)
    assert waited == [2, 10, 30, 60]


def test_a_photo_that_is_wrong_is_not_asked_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def never(_: float) -> None:
        raise AssertionError("it waited")

    monkeypatch.setattr("time.sleep", never)
    with pytest.raises(ScanError):
        get(Folder(dict.fromkeys(names(6), b"x")), 7, tmp_path)


# ── Supabase ─────────────────────────────────────────────────


@dataclass
class Server:
    url: str
    asked: list[dict[str, Any]]
    answer: dict[str, Any]


@pytest.fixture
def server() -> Iterator[Server]:
    asked: list[dict[str, Any]] = []
    answer: dict[str, Any] = {"status": 200, "body": b"", "length": None}

    class Handler(BaseHTTPRequestHandler):
        def reply(self) -> None:
            size = int(self.headers.get("Content-Length") or 0)
            asked.append(
                {
                    "line": f"{self.command} {self.path}",
                    "apikey": self.headers.get("apikey"),
                    "authorization": self.headers.get("Authorization"),
                    "body": json.loads(self.rfile.read(size)) if size else None,
                }
            )
            self.send_response(answer["status"])
            self.send_header("Content-Length", str(answer["length"] or len(answer["body"])))
            self.end_headers()
            self.wfile.write(answer["body"])

        do_GET = do_POST = reply

        def log_message(self, format: str, *args: Any) -> None:
            pass

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield Server(f"http://127.0.0.1:{httpd.server_port}", asked, answer)
    httpd.shutdown()
    httpd.server_close()


def test_the_list(server: Server) -> None:
    server.answer["body"] = json.dumps([{"name": "a.jpg", "id": "1"}, {"name": "b.jpg"}]).encode()
    store = SupabaseStorage(server.url, "sb_secret_x")
    assert store.names("org/survey", "scan-", 401) == ["a.jpg", "b.jpg"]
    [asked] = server.asked
    assert asked["line"] == "POST /storage/v1/object/list/levanta"
    assert asked["body"]["prefix"] == "org/survey"
    assert asked["body"]["search"] == "scan-"
    assert asked["body"]["limit"] == 401
    assert (asked["apikey"], asked["authorization"]) == ("sb_secret_x", None)


def test_a_photo(server: Server, tmp_path: Path) -> None:
    server.answer["body"] = b"x" * 100_000
    store = SupabaseStorage(server.url, "eyJold")
    assert store.fetch("org/survey/a.jpg", tmp_path / "a.jpg", 200_000) == 100_000
    assert (tmp_path / "a.jpg").read_bytes() == b"x" * 100_000
    [asked] = server.asked
    assert asked["line"] == "GET /storage/v1/object/levanta/org/survey/a.jpg"
    assert (asked["apikey"], asked["authorization"]) == ("eyJold", "Bearer eyJold")


def test_a_photo_too_heavy_is_not_fetched_whole(server: Server, tmp_path: Path) -> None:
    server.answer["body"] = b"x" * 300_000
    with pytest.raises(ScanError) as caught:
        SupabaseStorage(server.url, "k").fetch("o/s/a.jpg", tmp_path / "a.jpg", 100_000)
    assert caught.value.code == "PHOTO_TOO_BIG"
    assert (tmp_path / "a.jpg").stat().st_size <= 100_000


@pytest.mark.parametrize(
    "change", [{"status": 500}, {"status": 401}, {"status": 302}, {"length": 9}]
)
def test_a_bad_answer_can_be_tried_again(
    server: Server, tmp_path: Path, change: dict[str, Any]
) -> None:
    server.answer.update({"body": b"[]", **change})
    store = SupabaseStorage(server.url, "the-key")
    with pytest.raises(StorageError) as caught:
        store.fetch("o/s/a.jpg", tmp_path / "a.jpg", 100)
    assert "the-key" not in str(caught.value)


@pytest.mark.parametrize("body", [b"nope", b'{"a": 1}', b"[1]"])
def test_a_list_that_is_not_one(server: Server, body: bytes) -> None:
    server.answer["body"] = body
    with pytest.raises(StorageError):
        SupabaseStorage(server.url, "k").names("o/s", "x", 5)


def test_no_server() -> None:
    with pytest.raises(StorageError):
        SupabaseStorage("http://127.0.0.1:1", "k").names("o/s", "x", 5)


@pytest.mark.parametrize("url", ["http://example.com", "ftp://example.com", "", "example.com"])
def test_the_key_only_travels_encrypted(url: str) -> None:
    with pytest.raises(ValueError):
        SupabaseStorage(url, "k")
