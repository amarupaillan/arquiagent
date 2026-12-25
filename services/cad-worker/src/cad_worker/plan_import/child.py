"""Proceso hijo que analiza el archivo, con memoria y tiempo acotados (`bootstrap.py`)."""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path
from typing import Any

from cad_worker.plan_import.code_list import read_code_list
from cad_worker.plan_import.crops import crops
from cad_worker.plan_import.model import Refused
from cad_worker.plan_import.photo import to_jpeg
from cad_worker.plan_import.read import Tell, answer

BROKEN = "Ese archivo trae datos que no pude leer. Guárdelo de nuevo en su CAD y vuelva a subirlo."


def _teller(path: str | None) -> Tell | None:
    """Cada avance, en su línea, al final del archivo que mira la app."""

    if not path:
        return None

    def tell(event: dict[str, Any]) -> None:
        line = json.dumps(event, ensure_ascii=False, allow_nan=False) + "\n"
        with Path(path).open("ab") as log:
            log.write(line.encode("utf-8", "replace"))

    return tell


def main() -> int:
    logging.disable(logging.CRITICAL)
    try:
        request = json.loads(sys.stdin.buffer.read())
        path = Path(request["path"])
        if request["kind"] == "photo":
            body = to_jpeg(path)
        elif request["kind"] == "codes":
            body = read_code_list(path, request["as"])
        elif request["kind"] == "crops":
            body = crops(path)
        else:
            body = answer(request, _teller(request.get("progress_path")))
        out = json.dumps(body, ensure_ascii=False, allow_nan=False)
        code = 0
    except Refused as exc:
        out, code = json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), 2
    except (ValueError, ArithmeticError):
        out, code = json.dumps({"ok": False, "error": BROKEN}, ensure_ascii=False), 2
    # Un DXF antiguo puede traer letras mal codificadas: se pierde esa letra y no el plano.
    sys.stdout.buffer.write(out.encode("utf-8", "replace"))
    sys.stdout.buffer.flush()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
