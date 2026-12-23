"""What `uv run python -m model_worker` does with each word:

doctor                          what is there and what is missing
reconstruct <photos> <out.json>   one folder of photos, by hand
once | serve                    one job of the queue, or all of them"""

from __future__ import annotations

import importlib.util
import logging
import shutil
import signal
import sys
import tempfile
import time
from pathlib import Path

import psycopg
from cad_worker.consumer import Consumer

from model_worker.config import ConfigError, Settings, WorkerSettings
from model_worker.dense import Modal
from model_worker.errors import ScanError
from model_worker.jobs import JOB_TYPE, ReconstructScan
from model_worker.photos import check_photos
from model_worker.poses import INSTALL, PYCOLMAP, Colmap
from model_worker.storage import SupabaseStorage
from model_worker.workspace import clean_leftovers, workspace

log = logging.getLogger(__name__)

USAGE = (
    "uso: uv run python -m model_worker doctor | reconstruct <fotos> <salida.json> | once | serve"
)


def doctor(settings: Settings) -> int:
    """Says what is there and what is missing. It installs nothing."""
    ready = True
    poses = settings.poses
    if isinstance(poses, Colmap):
        with workspace() as folder:
            version = poses.version(folder)
        ready = version == PYCOLMAP
        if ready:
            print(f"OK     pycolmap {version} en {poses.python}")
        else:
            there = f"hay {version}, hace falta {PYCOLMAP}" if version else "no está"
            print(f"FALTA  pycolmap: {there}. Se buscó en {poses.python}")
            print(
                "       Para instalarlo (gratis, 21 MB de descarga más numpy, solo en esa carpeta):"
            )
            for line in INSTALL.splitlines():
                print(f"         {line}")
    else:
        print("OK     posiciones del teléfono: las fotos tienen que venir con poses.json")
    if isinstance(settings.dense, Modal) and importlib.util.find_spec("modal") is None:
        print(f"FALTA  {settings.dense_note}. No está el paquete modal (ver README).")
        print("       Se puede reconstruir igual, sin ese paso.")
    else:
        print(f"OK     {settings.dense_note}")
    free = shutil.disk_usage(tempfile.gettempdir()).free / 1e9
    print(f"{'OK    ' if free > 5 else 'POCO  '} {free:.0f} GB libres en el disco")
    print("Listo para reconstruir." if ready else "Todavía no se puede reconstruir.")
    return 0 if ready else 1


def reconstruct(settings: Settings, folder: Path, output: Path) -> int:
    if not folder.is_dir():
        print(f"No existe la carpeta {folder}", file=sys.stderr)
        return 1
    start = time.monotonic()
    geometry = settings.pipeline.reconstruct(check_photos(folder))
    output.write_text(geometry.to_json() + "\n", encoding="utf-8")
    found = (
        f"{len(geometry.walls)} muros, {len(geometry.openings)} vanos, "
        f"{len(geometry.boxes)} bultos, {len(geometry.photos)} fotos ubicadas"
    )
    print(f"{found}, en {time.monotonic() - start:.0f} s: {output}")
    for warning in geometry.warnings:
        print(f"Aviso {warning.code} {' '.join(warning.ids)}: {warning.message}")
    return 0


def work(settings: Settings, worker: WorkerSettings, *, forever: bool) -> int:
    if not isinstance(settings.poses, Colmap):
        raise ConfigError("La cola todavía no trae las posiciones del teléfono: usa pycolmap.")
    # Better not to start than to spend the attempts of every scan.
    if doctor(settings):
        return 1
    print(
        "OK     la IA dice qué es cada cosa: las fotos clave se le mandan a Claude"
        if worker.recogniser
        else "OK     sin IA: SCAN_AI está apagado y ninguna foto se le manda"
    )
    store = SupabaseStorage(worker.storage_url, worker.storage_key)
    consumer = Consumer(
        database_url=worker.database_url,
        handlers={JOB_TYPE: ReconstructScan(store, settings.pipeline, worker.recogniser)},
        lease_seconds=worker.lease_seconds,
        heartbeat_seconds=worker.heartbeat_seconds,
    )
    if not forever:
        consumer.run_once()
        return 0
    while True:
        try:
            if consumer.run_once():
                continue
        except psycopg.OperationalError as error:
            log.warning("the database does not answer: %s", type(error).__name__)
        time.sleep(worker.poll_seconds)


def _stop(number: int, frame: object) -> None:
    raise SystemExit(128 + number)


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    # Asked to stop, it leaves as from any other error: the program it runs is killed and the photos
    # are deleted on the way out.
    signal.signal(signal.SIGTERM, _stop)
    try:
        if args and args[0] != "doctor" and (left := clean_leftovers()):
            log.info("deleted %d folders of a worker that was killed", left)
        match args:
            case ["doctor"]:
                return doctor(Settings.from_env())
            case ["reconstruct", folder, output]:
                return reconstruct(Settings.from_env(), Path(folder), Path(output))
            case ["once" | "serve" as mode]:
                return work(Settings.from_env(), WorkerSettings.from_env(), forever=mode == "serve")
    except ScanError as error:
        print(f"{error.code}: {error.message}", file=sys.stderr)
        return 1
    except ConfigError as error:
        print(error, file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130
    print(USAGE, file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
