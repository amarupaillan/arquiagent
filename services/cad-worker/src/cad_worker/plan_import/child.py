"""Proceso hijo que analiza el archivo, con memoria y tiempo acotados (`bootstrap.py`)."""

from __future__ import annotations

import json
import logging
import sys

from cad_worker.plan_import.read import answer


def main() -> int:
    logging.disable(logging.CRITICAL)
    try:
        body = answer(json.loads(sys.stdin.buffer.read()))
        out = json.dumps(body, ensure_ascii=False, allow_nan=False)
        code = 0
    except ValueError as exc:
        out, code = json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), 2
    sys.stdout.buffer.write(out.encode("utf-8"))
    sys.stdout.buffer.flush()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
