"""Arranque del subproceso acotado (D30): fija el límite de memoria y ejecuta un script.

Uso: `python -I bootstrap.py <bytes> <script>`. Corre antes de importar nada del worker y solo usa
la biblioteca estándar. El límite de memoria tiene dos capas:

- Linux: `RLIMIT_AS` (blando y duro). La reserva que lo supera falla y Python lanza MemoryError.
- Todas las plataformas: un vigía revisa la memoria residente máxima (`ru_maxrss`) cada 50 ms y
  otra vez al terminar el script. macOS no aplica `RLIMIT_AS`; allí el vigía es el límite real, y
  hoy los workers corren en el Mac (D46).

Si se supera el límite, el proceso sale con `MEMORY_EXIT_CODE` y el padre descarta su salida."""

from __future__ import annotations

import os
import resource
import runpy
import sys
import threading
import time

MEMORY_EXIT_CODE = 3
POLL_S = 0.05
# ru_maxrss viene en bytes en macOS y en KiB en Linux.
_RSS_UNIT = 1 if sys.platform == "darwin" else 1024


def peak_rss_bytes() -> int:
    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * _RSS_UNIT


def _exit_over_limit() -> None:
    os.write(2, b"limite de memoria superado\n")
    os._exit(MEMORY_EXIT_CODE)


def _watch(limit: int) -> None:
    while True:
        if peak_rss_bytes() > limit:
            _exit_over_limit()
        time.sleep(POLL_S)


def apply_memory_limit(limit: int) -> None:
    """Fija `RLIMIT_AS` donde el núcleo lo aplica y arranca el vigía de memoria residente."""
    if limit <= 0:
        return
    if sys.platform.startswith("linux"):
        _soft, hard = resource.getrlimit(resource.RLIMIT_AS)
        cap = limit if hard == resource.RLIM_INFINITY else min(limit, hard)
        resource.setrlimit(resource.RLIMIT_AS, (cap, cap))
    threading.Thread(target=_watch, args=(limit,), name="vigia-memoria", daemon=True).start()


def main(argv: list[str]) -> None:
    limit = int(argv[1])
    script = argv[2]
    apply_memory_limit(limit)
    sys.argv = [script]
    status: str | int | None = 0
    try:
        runpy.run_path(script, run_name="__main__")
    except SystemExit as exc:
        status = exc.code
    except MemoryError:
        _exit_over_limit()
    if limit > 0 and peak_rss_bytes() > limit:
        _exit_over_limit()
    sys.exit(status)


if __name__ == "__main__":
    main(sys.argv)
