"""Comando que llama la app: `python -I -m cad_worker.plan_import < pedido.json > respuesta.json`.

El archivo es entrada no confiable: se analiza en el mismo subproceso acotado de `pdf_import`."""

from __future__ import annotations

import json
import signal
import sys
from pathlib import Path

from cad_worker.pdf_import.sandbox import run_sandboxed

MAX_REQUEST_BYTES = 64 * 1024
TIMEOUT_S = 110.0
MEMORY_BYTES = 2048 * 1024 * 1024
MAX_OUTPUT_BYTES = 60 * 1024 * 1024
CHILD = Path(__file__).with_name("child.py")


def main() -> int:
    # Al cancelar, la app manda SIGTERM: así se corta también el proceso que lee el archivo.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    raw = sys.stdin.buffer.read(MAX_REQUEST_BYTES + 1)
    try:
        if len(raw) > MAX_REQUEST_BYTES:
            raise ValueError("pedido demasiado largo")
        out = run_sandboxed(
            CHILD,
            raw,
            timeout_s=TIMEOUT_S,
            memory_bytes=MEMORY_BYTES,
            max_output_bytes=MAX_OUTPUT_BYTES,
        )
        code = 0
    except ValueError as exc:
        reason = str(exc)
        print(reason, file=sys.stderr)
        # Los motivos del proceso acotado son técnicos: la persona necesita saber qué hacer.
        if reason.startswith("la importación del PDF"):
            reason = (
                "No pude leer ese archivo: es muy grande o está dañado. Exporte solo la planta."
            )
        out, code = json.dumps({"error": reason}, ensure_ascii=False).encode("utf-8"), 2
    sys.stdout.buffer.write(out)
    sys.stdout.buffer.flush()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
