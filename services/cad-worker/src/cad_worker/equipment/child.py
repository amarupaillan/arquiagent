"""Proceso hijo que lee el DWG, con memoria y tiempo acotados (`bootstrap.py`)."""

from __future__ import annotations

import json
import logging
import os
import sys
import tempfile
from pathlib import Path

from cad_worker.equipment.scene import NoVolume, TooMuch, read_scene


def main() -> int:
    logging.disable(logging.CRITICAL)
    try:
        path = Path(json.loads(sys.stdin.buffer.read())["path"])
        # Los archivos intermedios van junto al original: quien lo puso ahí borra la carpeta entera.
        os.environ["TMPDIR"] = tempfile.tempdir = str(path.parent)
        out, code = json.dumps(read_scene(path).answer(), allow_nan=False), 0
    except NoVolume:
        out, code = json.dumps({"ok": False, "error": "flat"}), 2
    except (TooMuch, MemoryError):
        out, code = json.dumps({"ok": False, "error": "too_heavy"}), 2
    except (ValueError, ArithmeticError, KeyError, IndexError, RuntimeError, OSError):
        out, code = json.dumps({"ok": False, "error": "damaged"}), 2
    sys.stdout.write(out)
    sys.stdout.flush()
    return code


if __name__ == "__main__":
    raise SystemExit(main())
