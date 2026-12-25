"""Comando que llama la app: `python -I -m cad_worker.equipment < pedido.json > respuesta.json`."""

from __future__ import annotations

import json
import signal
import sys
from pathlib import Path

from cad_worker.pdf_import.sandbox import CutOff, run_sandboxed

MAX_REQUEST_BYTES = 64 * 1024
TIMEOUT_S = 60.0
MEMORY_BYTES = 2048 * 1024 * 1024
MAX_OUTPUT_BYTES = 200 * 1024 * 1024
CHILD = Path(__file__).with_name("child.py")


def main() -> int:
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
        known = reason if reason in ("flat", "too_heavy") else "damaged"
        if isinstance(exc, CutOff):
            known = "too_heavy"
        out, code = json.dumps({"why": known}).encode("ascii"), 2
    sys.stdout.buffer.write(out)
    sys.stdout.buffer.flush()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
