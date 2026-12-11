"""Proceso hijo de la importación de PDF (lo lanza `sandbox.import_pdf_sandboxed` a través de
`bootstrap.py`, que ya fijó el límite de memoria).

Lee por stdin un JSON `{path, page, calibration}` y escribe por stdout un JSON en UTF-8:
`{"ok": true, "document": {...}, "png_b64": "..." | null}` (código 0) o
`{"ok": false, "error": "..."}` (código 2) cuando el PDF se rechaza con un motivo claro.
Cualquier otra salida (señal, memoria, código 1) la interpreta el padre."""

from __future__ import annotations

import base64
import json
import logging
import sys
from pathlib import Path
from typing import Any

from cad_worker.pdf_import.propose import import_pdf
from cad_worker.pdf_import.scale import Calibration


def _calibration(raw: Any) -> Calibration | None:
    if raw is None:
        return None
    return Calibration(
        p1=(float(raw["p1"][0]), float(raw["p1"][1])),
        p2=(float(raw["p2"][0]), float(raw["p2"][1])),
        distance_mm=float(raw["distance_mm"]),
    )


def encode(body: dict[str, Any]) -> bytes:
    """JSON estricto en UTF-8 (bytes explícitos: el entorno del hijo no define la configuración
    regional). `NaN` e `Infinity` no son JSON: ni el worker ni la app los aceptarían."""
    try:
        return json.dumps(body, ensure_ascii=False, allow_nan=False).encode("utf-8")
    except ValueError as exc:
        raise ValueError(f"la propuesta tiene números no finitos (NaN o infinito): {exc}") from exc


def _emit(data: bytes) -> None:
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def main() -> int:
    # pdfminer escribe un aviso por cada operador mal formado: un PDF hostil de pocos KB comprimido
    # puede producir GB por stderr. El hijo no usa esos avisos (el motivo de un rechazo va en el
    # JSON de error), así que se apaga el registro entero.
    logging.disable(logging.CRITICAL)
    try:
        req = json.loads(sys.stdin.buffer.read())
        result = import_pdf(
            Path(req["path"]),
            _calibration(req.get("calibration")),
            int(req.get("page", 0)),
        )
        png_b64 = base64.b64encode(result.png).decode("ascii") if result.png is not None else None
        response = encode({"ok": True, "document": result.document, "png_b64": png_b64})
    except ValueError as exc:
        _emit(encode({"ok": False, "error": str(exc)}))
        return 2
    _emit(response)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
