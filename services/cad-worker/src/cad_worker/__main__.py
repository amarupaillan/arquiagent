"""CLI del cad-worker.

    python -m cad_worker serve   consume la cola en bucle
    python -m cad_worker once    procesa como máximo un trabajo y sale

Variables: DATABASE_URL, CAD_ARTIFACT_DIR, CAD_IMPORT_DIR, CADCRAFT_CLI (opcional),
CAD_JOB_LEASE_SECONDS, CAD_JOB_HEARTBEAT_SECONDS. El worker usa una conexión con privilegios
de service_role (BYPASSRLS); nunca se expone a un navegador.

`CAD_WORKER_CRASH_AT=<punto>` es inyección de fallos para pruebas: el proceso se mata con SIGKILL
al llegar a ese punto (claimed, artifact_published, before_complete). Sin la variable no hace nada.
"""

from __future__ import annotations

import logging
import os
import signal
import sys
import time

from cad_worker.artifacts import ArtifactStore
from cad_worker.config import Settings
from cad_worker.consumer import Checkpoint, Consumer
from cad_worker.handlers import build_handlers

CRASH_POINTS = ("claimed", "artifact_published", "before_complete")


def crash_checkpoint(point: str | None) -> Checkpoint:
    def checkpoint(name: str) -> None:
        if point is not None and name == point:
            os.kill(os.getpid(), signal.SIGKILL)

    return checkpoint


def build_consumer(settings: Settings, *, crash_at: str | None = None) -> Consumer:
    store = ArtifactStore(settings.artifact_dir)
    if crash_at is not None and crash_at not in CRASH_POINTS:
        raise ValueError(f"punto de fallo desconocido: {crash_at}")
    return Consumer(
        database_url=settings.database_url,
        handlers=build_handlers(settings, store),
        lease_seconds=settings.lease_seconds,
        heartbeat_seconds=settings.heartbeat_seconds,
        checkpoint=crash_checkpoint(crash_at),
    )


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args not in (["serve"], ["once"]):
        print("uso: python -m cad_worker serve|once", file=sys.stderr)
        return 2
    logging.basicConfig(level=logging.INFO, format='{"level":"%(levelname)s","msg":"%(message)s"}')
    settings = Settings.from_env()
    consumer = build_consumer(settings, crash_at=os.environ.get("CAD_WORKER_CRASH_AT") or None)
    if args == ["once"]:
        consumer.run_once()
        return 0
    try:
        while True:
            if not consumer.run_once():
                time.sleep(settings.poll_seconds)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
