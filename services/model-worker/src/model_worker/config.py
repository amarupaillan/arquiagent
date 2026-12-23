"""Settings from the environment. The process does not know where it runs: this says it."""

from __future__ import annotations

import math
import os
import shlex
import shutil
from collections.abc import Mapping
from dataclasses import dataclass

from psycopg import ProgrammingError
from psycopg.conninfo import make_conninfo

from model_worker.dense import Command, Dense, Modal
from model_worker.pipeline import Pipeline
from model_worker.poses import Colmap, Phone, PoseSource, find_python
from model_worker.process import MIB, Caps
from model_worker.recognise import SCRIPT, Recogniser


class ConfigError(Exception):
    """A setting is missing or makes no sense. The message is for the person."""


class _Env:
    def __init__(self, env: Mapping[str, str]) -> None:
        self._env = env

    def text(self, name: str) -> str:
        return self._env.get(name, "").strip()

    def need(self, name: str) -> str:
        if not (value := self.text(name)):
            raise ConfigError(f"Falta {name}.")
        return value

    def number(self, name: str, default: float, low: float, high: float) -> float:
        text = self.text(name)
        try:
            value = float(text) if text else default
        except ValueError:
            value = math.nan
        if not low <= value <= high:
            raise ConfigError(f"{name} tiene que ser un número entre {low:g} y {high:g}.")
        return value

    def choice(self, name: str, options: tuple[str, ...]) -> str:
        value = self.text(name) or options[0]
        if value not in options:
            raise ConfigError(f"{name} puede ser: {', '.join(options)}.")
        return value


@dataclass(frozen=True)
class Settings:
    """What it takes to go from a folder of photos to a geometry."""

    poses: PoseSource
    dense: Dense | None
    dense_note: str
    """In plain words, for `doctor`."""

    @classmethod
    def from_env(cls, source: Mapping[str, str] | None = None) -> Settings:
        env = _Env(os.environ if source is None else source)
        caps = Caps(
            seconds=env.number("SCAN_MAX_MINUTES", 60, 1, 24 * 60) * 60,
            memory_bytes=int(env.number("SCAN_MEMORY_MB", 4096, 512, 1024 * 1024)) * MIB,
            threads=int(env.number("SCAN_THREADS", 2, 1, 64)),
        )
        poses: PoseSource = Phone()
        if env.choice("SCAN_POSES", ("pycolmap", "phone")) == "pycolmap":
            poses = Colmap(find_python(env.text("SCAN_COLMAP_PYTHON") or None), caps)
        dense, note = _dense(env, caps)
        return cls(poses, dense, note)

    @property
    def pipeline(self) -> Pipeline:
        return Pipeline(self.poses, self.dense)


def _dense(env: _Env, caps: Caps) -> tuple[Dense | None, str]:
    where = env.choice("SCAN_DENSE", ("none", "command", "modal"))
    if where == "none":
        return None, "sin paso denso: es lo normal"
    if where == "command":
        command = env.need("SCAN_DENSE_COMMAND")
        try:
            argv = shlex.split(command)
        except ValueError:
            raise ConfigError("SCAN_DENSE_COMMAND tiene una comilla sin cerrar.") from None
        program = shutil.which(argv[0])
        if program is None:
            raise ConfigError(f"SCAN_DENSE_COMMAND: no se encontró {argv[0]}.")
        return Command((os.path.abspath(program), *argv[1:]), caps), f"comando local {program}"
    minutes = env.number("SCAN_DENSE_MAX_MINUTES", 0, 0, 60)
    usd = env.number("SCAN_DENSE_MAX_USD", 0, 0, 5)
    if not (minutes and usd):
        return None, (
            "Modal está apagado: faltan los topes SCAN_DENSE_MAX_MINUTES y SCAN_DENSE_MAX_USD"
        )
    modal = Modal(minutes, usd)
    return modal, f"Modal, hasta {modal.seconds} s y {usd:g} USD por escaneo"


def _stay_alive(url: str) -> str:
    """A scan leaves its connection quiet for many minutes: without this the network may drop it
    and the result would have nowhere to go."""
    try:
        return make_conninfo(
            url, keepalives=1, keepalives_idle=30, keepalives_interval=10, keepalives_count=5
        )
    except ProgrammingError:
        # The error of the library repeats pieces of the address, and the password is in it.
        raise ConfigError("DATABASE_URL no se entiende. Hay que copiarla de nuevo.") from None


@dataclass(frozen=True)
class WorkerSettings:
    """What it takes to serve the queue, besides `Settings`."""

    database_url: str
    storage_url: str
    storage_key: str
    lease_seconds: int = 120
    heartbeat_seconds: float = 20.0
    poll_seconds: float = 5.0
    recogniser: Recogniser | None = None

    @classmethod
    def from_env(cls, source: Mapping[str, str] | None = None) -> WorkerSettings:
        env = _Env(os.environ if source is None else source)
        return cls(
            database_url=_stay_alive(env.need("DATABASE_URL")),
            storage_url=env.need("SCAN_STORAGE_URL"),
            storage_key=env.need("SCAN_STORAGE_KEY"),
            recogniser=_recogniser(env),
        )


def _recogniser(env: _Env) -> Recogniser | None:
    """Off unless it is asked for by name: with it, the key photos of a client go to the AI, and
    that is for Amaru to decide."""
    if env.choice("SCAN_AI", ("off", "claude-cli")) == "off":
        return None
    path = env.need("PATH")
    node = shutil.which("node", path=path)
    if node is None or shutil.which("claude", path=path) is None:
        raise ConfigError("SCAN_AI=claude-cli necesita node y claude en el PATH.")
    if not SCRIPT.is_file():
        raise ConfigError(f"SCAN_AI=claude-cli necesita el repo completo: falta {SCRIPT}.")
    caps = Caps(
        seconds=env.number("SCAN_AI_MAX_MINUTES", 20, 1, 60) * 60,
        memory_bytes=int(env.number("SCAN_MEMORY_MB", 4096, 512, 1024 * 1024)) * MIB,
        threads=int(env.number("SCAN_THREADS", 2, 1, 64)),
    )
    # What the command needs to find its session, and nothing else: not the database, not the store.
    names = ("PATH", "HOME", "USER", "LOGNAME", "LANG", "SCULTA_BIN")
    return Recogniser(node, caps, {name: env.text(name) for name in names if env.text(name)})
