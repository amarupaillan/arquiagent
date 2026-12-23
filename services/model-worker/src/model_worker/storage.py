"""Where the photos of a scan are kept: a port, and its adapter for Supabase Storage.

The REST calls were read in the source of supabase/storage on 2026-12-22 (`object/listObjects.ts`,
`object/getObject.ts`) and have only run against a local imitation."""

from __future__ import annotations

import http.client
import json
import time
from collections.abc import Callable
from functools import partial
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import quote, urlsplit

from model_worker.errors import ScanError
from model_worker.photos import MAX_FILE_BYTES, MAX_PHOTOS, MAX_TOTAL_BYTES, check_count, check_name

BUCKET = "levanta"
WAITS = (2, 10, 30, 60)
"""Seconds between one try and the next."""
_LIST_BYTES = 4 * 1024 * 1024


class PhotoStore(Protocol):
    def names(self, folder: str, prefix: str, most: int) -> list[str]:
        """Names of the files of `folder` that start with `prefix`, `most` at the most."""
        ...

    def fetch(self, path: str, to: Path, limit: int) -> int:
        """Leaves the file in `to` and returns its size. Over `limit` bytes it stops with a
        `ScanError`."""
        ...


def too_big(name: str) -> ScanError:
    return ScanError("PHOTO_TOO_BIG", f"{name} pesa demasiado.")


def _patiently[T](ask: Callable[[], T]) -> T:
    """The queue gives a job back at once: without waiting here, a short cut would use up all its
    attempts."""
    for wait in WAITS:
        try:
            return ask()
        except StorageError:
            time.sleep(wait)
    return ask()


def download_photos(
    store: PhotoStore, org: str, survey: str, scan: str, count: int, folder: Path
) -> None:
    """The photos of one scan. How many and their names are checked before asking for any."""
    prefix = f"{scan}-"
    listed = _patiently(lambda: store.names(f"{org}/{survey}", prefix, MAX_PHOTOS + 1))
    names = [n for n in listed if n.startswith(prefix)]
    for name in names:
        check_name(name)
    if len(names) < count:
        raise ScanError("PHOTOS_MISSING", f"Llegaron {len(names)} de {count} fotos.")
    if len(names) > count:
        raise ScanError("TOO_MANY_PHOTOS", f"Hay más fotos que las {count} que se avisaron.")
    check_count(count)
    total = 0
    for name in names:
        get = partial(store.fetch, f"{org}/{survey}/{name}", folder / name, MAX_FILE_BYTES)
        total += _patiently(get)
        if total > MAX_TOTAL_BYTES:
            raise ScanError("PHOTOS_TOO_BIG", "Las fotos juntas pesan demasiado.")


class StorageError(Exception):
    """The store did not answer well. Trying later may work. It never carries the key."""


class SupabaseStorage:
    def __init__(self, url: str, key: str, *, bucket: str = BUCKET, timeout: float = 60) -> None:
        parts = urlsplit(url)
        local = parts.hostname in ("localhost", "127.0.0.1")
        if not parts.hostname or not (
            parts.scheme == "https" or (local and parts.scheme == "http")
        ):
            raise ValueError("the address of the storage has to be https")
        self._parts = parts
        self._bucket = bucket
        self._timeout = timeout
        # The new keys (sb_…) are not tokens and go only in `apikey`; the old ones need both.
        self._headers = {"apikey": key}
        if not key.startswith("sb_"):
            self._headers["Authorization"] = f"Bearer {key}"

    def _open(self, method: str, path: str, body: Any = None) -> Any:
        parts = self._parts
        kind = (
            http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
        )
        connection = kind(parts.hostname or "", parts.port, timeout=self._timeout)
        headers = dict(self._headers)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        try:
            connection.request(method, f"/storage/v1/object/{path}", data, headers)
            response = connection.getresponse()
        except (OSError, http.client.HTTPException) as error:
            connection.close()
            raise StorageError(f"no answer: {type(error).__name__}") from error
        if response.status != 200:
            connection.close()
            raise StorageError(f"status {response.status}")
        return response

    def names(self, folder: str, prefix: str, most: int) -> list[str]:
        body = {
            "prefix": folder,
            "search": prefix,
            "limit": most,
            "offset": 0,
            "sortBy": {"column": "name", "order": "asc"},
        }
        try:
            with self._open("POST", f"list/{self._bucket}", body) as response:
                found = json.loads(response.read(_LIST_BYTES))
            return [str(item["name"]) for item in found]
        except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError) as error:
            raise StorageError(f"the list cannot be read: {type(error).__name__}") from error

    def fetch(self, path: str, to: Path, limit: int) -> int:
        size = 0
        try:
            with (
                self._open("GET", f"{self._bucket}/{quote(path)}") as response,
                to.open("wb") as out,
            ):
                expected = response.length
                while chunk := response.read(64 * 1024):
                    size += len(chunk)
                    if size > limit:
                        raise too_big(to.name)
                    out.write(chunk)
        except (OSError, http.client.HTTPException) as error:
            raise StorageError(f"cut in the middle: {type(error).__name__}") from error
        if expected is not None and size != expected:
            raise StorageError("cut in the middle")
        return size
