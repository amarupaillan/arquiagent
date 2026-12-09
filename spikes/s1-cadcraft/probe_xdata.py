"""Sondeos reproducibles de XDATA, ATTDEF e insert en CADCraft v0.21.0 (spike S1, W06).

Cada sondeo ejecuta un comando y guarda la respuesta cruda en out/probes/xdata_probes.json.
Sirve para citar observaciones con su comando exacto; no sustituye a una prueba de la
documentación oficial de la versión.

Uso:
    CADCRAFT_CLI=<ruta> uv run python probe_xdata.py --out <dir-nuevo-o-vacío>
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from cadcraft_mcp import CadcraftSession
from run_spike import verify_binary

ENTMAKE_XDATA = (
    '(entmake (list (cons 0 "LINE") (cons 8 "0") (cons 10 (list 0.0 0.0 0.0)) '
    '(cons 11 (list 1000.0 0.0 0.0)) (list -3 (list "ARQUIAGENT" (cons 1000 "stable:probe")))))'
)
ENTMAKE_PLAIN = (
    '(entmake (list (cons 0 "LINE") (cons 8 "0") (cons 10 (list 0.0 0.0 0.0)) '
    "(cons 11 (list 1000.0 0.0 0.0))))"
)


def _exec(session: CadcraftSession, command: str, params: dict[str, Any]) -> dict[str, Any]:
    result = session.call_tool("execute", {"command": command, "params": params})
    text = "\n".join(
        c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"
    )
    return {
        "isError": bool(result.get("isError")),
        "text": text[:400],
        "structured": result.get("structuredContent"),
    }


def run_probes(binary: Path, out: Path) -> dict[str, Any]:
    out = out.resolve()
    if out.exists() and any(out.iterdir()):
        raise FileExistsError(f"el directorio de salida no está vacío: {out}")
    out.mkdir(parents=True, exist_ok=True)
    verify_binary(binary)
    session = CadcraftSession(binary, out)
    probes: dict[str, Any] = {}
    try:
        session.call_text("new_drawing", {"metric": True})
        probes["regapp"] = _exec(session, "lisp", {"code": '(regapp "ARQUIAGENT")'})
        probes["entlast_before_xdata"] = _exec(session, "lisp", {"code": "(entlast)"})
        probes["entmake_with_group_-3"] = _exec(session, "lisp", {"code": ENTMAKE_XDATA})
        probes["entlast_after_xdata"] = _exec(session, "lisp", {"code": "(entlast)"})
        probes["entmake_plain"] = _exec(session, "lisp", {"code": ENTMAKE_PLAIN})
        probes["attdef_alone_in_block"] = _exec(
            session, "attdef", {"tag": "EQ_ID", "at": [0, 0], "height": 50}
        )
        probes["block_with_only_attdef"] = _exec(
            session,
            "block",
            {"name": "PROBE_ATT", "base": [0, 0], "handles": ["102"], "keep": "delete"},
        )
        # Bloque SIN ATTDEF (solo un rectángulo) y luego insert con attribs: la observación
        # manual de `unknownTags` se hizo así; aquí queda reproducible.
        rect = _exec(session, "rectang", {"p1": [0, 0], "p2": [100, 100]})
        probes["rect_for_block_without_attdef"] = rect
        rect_handle = (
            json.loads(rect["text"]).get("handle") if rect["text"].startswith("{") else None
        )
        probes["block_without_attdef"] = _exec(
            session,
            "block",
            {"name": "PROBE_NOATT", "base": [0, 0], "handles": [rect_handle], "keep": "delete"},
        )
        probes["insert_without_attdef_in_block"] = _exec(
            session, "insert", {"name": "PROBE_NOATT", "at": [5000, 0], "attribs": {"EQ_ID": "X"}}
        )
        saved = session.call_tool(
            "execute",
            {"command": "saveas", "params": {"path": str(out / "probe.dxf"), "version": "2018"}},
        )
        probes["saveas_dxf_isError"] = bool(saved.get("isError"))
    finally:
        session.close()
    result = {"binary_checked": True, "probes": probes}
    (out / "xdata_probes.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--binary", type=Path, default=None)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    import os

    binary = args.binary or (
        Path(os.environ["CADCRAFT_CLI"]) if os.environ.get("CADCRAFT_CLI") else None
    )
    if binary is None:
        print("falta --binary o CADCRAFT_CLI", file=sys.stderr)
        return 2
    result = run_probes(binary, args.out)
    for name, value in result["probes"].items():
        print(f"{name}: {json.dumps(value, ensure_ascii=False)[:160]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
