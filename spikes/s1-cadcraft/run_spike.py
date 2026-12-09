"""Spike S1 (W06): escribe la planta de prueba con CADCraft v0.21.0 sin interfaz y la verifica.

Pasos:
1. Verifica el binario por sha256 (y su versión por el handshake MCP). Si no coincide, no ejecuta.
2. Crea un dibujo métrico y aplica los pasos de plant_w04_spec.py por MCP (stdio).
3. Guarda DXF 2018 (`saveas`), DWG 2018 (`saveas`) y PDF (`export`).
4. DXF: lo relee con ezdxf y compara por entidad (compare.py).
5. XDATA: CADCraft v0.21.0 no escribe XDATA (ver INFORME). Para no perder el stable_id,
   una COPIA del DXF se sella con ezdxf (postproceso, NO es salida de CADCraft) y se compara.
6. DWG: ezdxf no lo lee. Se verifica la cabecera (AC1032) y se convierte con
   `cadcraft-cli convert` a DXF: eso es una CONVERSIÓN de CADCraft, no una verificación
   independiente. Se marca así en el informe.
7. PDF: solo se verifica la cabecera %PDF y el tamaño; el contenido no se mide.

Uso:
    uv run python run_spike.py --binary <ruta>/cadcraft-cli --out <dir-nuevo-o-vacío>
    (o CADCRAFT_CLI=<ruta> uv run python run_spike.py --out <dir>)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from ezdxf.filemanagement import readfile

from audit import audit_summary, reactor_reciprocity
from cadcraft_mcp import CadcraftError, CadcraftSession
from compare import ComparisonReport, compare_document, format_table
from plant_w04_spec import (
    ATTR_TAG,
    EQUIPMENT_BLOCK,
    LAYERS,
    MM_INSUNITS,
    ORIGIN_NOTE,
    build_plant,
)

# Procedencia fijada (ver INFORME.md y versions.lock.md).
CADCRAFT_TAG = "v0.21.0"
CADCRAFT_COMMIT = "8c0f7658a3cadea9c9b303bd1cc80b5108328bc6"
CADCRAFT_VERSION = "0.21.0"
CADCRAFT_ZIP_NAME = "cadcraft-cli-0.21.0-macos-universal.zip"
CADCRAFT_ZIP_SHA256 = "18419d96cc384c04c1939c35e3e73fd1958f195440a36d67004469122ff4b202"
CADCRAFT_CLI_SHA256 = "d429ec597ecf5f0968c2fcf99b9b8775419aed33ef5f6574cfc362a6c7b1de2a"
XDATA_APP = "ARQUIAGENT"


class BinaryVerificationError(RuntimeError):
    pass


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_binary(path: Path) -> str:
    """Comprueba el sha256 del binario fijado. Devuelve el sha256 calculado."""
    if not path.is_file():
        raise BinaryVerificationError(f"no existe el binario: {path}")
    digest = sha256_file(path)
    if digest != CADCRAFT_CLI_SHA256:
        raise BinaryVerificationError(
            f"sha256 de {path} = {digest}, esperado {CADCRAFT_CLI_SHA256} ({CADCRAFT_TAG}); "
            "no se ejecuta"
        )
    return digest


@dataclass
class FileRecord:
    name: str
    bytes: int
    sha256: str
    header: str = ""


@dataclass
class RunReport:
    origin_note: str
    cadcraft: dict[str, str]
    binary_sha256: str
    server_version: str
    steps_ok: int = 0
    step_errors: list[str] = field(default_factory=list)
    handles: dict[str, str | None] = field(default_factory=dict)
    files: list[FileRecord] = field(default_factory=list)
    dwg_conversion: dict[str, Any] = field(default_factory=dict)
    comparison_cadcraft: str = ""
    comparison_sealed: str = ""
    diffs_cadcraft: list[str] = field(default_factory=list)
    diffs_sealed: list[str] = field(default_factory=list)
    extra_modelspace: list[str] = field(default_factory=list)
    unmeasured: list[str] = field(default_factory=list)
    expected_steps: int = 0
    # Medido con ezdxf sobre el DXF escrito por CADCraft (conteos de doc.audit()).
    audit_cadcraft: dict[str, Any] = field(default_factory=dict)
    reactors_cadcraft: dict[str, Any] = field(default_factory=dict)
    # Aplicaciones XDATA registradas en el DXF y cuántas entidades las llevan.
    xdata_apps_cadcraft: dict[str, int] = field(default_factory=dict)
    xdata_arquiagent_cadcraft: int = 0


def _file_record(path: Path, header_bytes: int = 0) -> FileRecord:
    header = ""
    if header_bytes:
        with path.open("rb") as fh:
            header = fh.read(header_bytes).decode("latin-1", errors="replace")
    return FileRecord(path.name, path.stat().st_size, sha256_file(path), header)


def _resolve(value: Any, handles: dict[str, str | None]) -> Any:
    if isinstance(value, str) and value.startswith("$ref:"):
        label = value[len("$ref:") :]
        if handles.get(label) is None:
            raise CadcraftError(f"referencia sin handle: {label}")
        return handles[label]
    if isinstance(value, list):
        return [_resolve(v, handles) for v in value]
    if isinstance(value, dict):
        return {k: _resolve(v, handles) for k, v in value.items()}
    return value


def _has_error_field(result_text: str) -> bool:
    """Algunas respuestas de `execute` (p. ej. lisp) traen un campo `error` sin `isError`."""
    try:
        data = json.loads(result_text)
    except json.JSONDecodeError:
        return False
    return isinstance(data, dict) and bool(data.get("error"))


def _handle_from(result_text: str) -> str | None:
    """Extrae el handle de la respuesta JSON de `execute` (handle, insert u object)."""
    try:
        data = json.loads(result_text)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    for key in ("handle", "insert", "object"):
        value = data.get(key)
        if isinstance(value, str) and value:
            return value
    return None


def _draw(session: CadcraftSession, report: RunReport) -> None:
    steps, _ = build_plant()
    for st in steps:
        args = _resolve(st.arguments, report.handles)
        try:
            if st.tool == "execute":
                result = session.call_tool("execute", args)
                text = "\n".join(
                    c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"
                )
                if result.get("isError") or _has_error_field(text):
                    raise CadcraftError(text)
                handle = _handle_from(text) if st.label else None
            else:
                handle = None
                session.call_text(st.tool, args)
            if st.label:
                report.handles[st.label] = handle
            report.steps_ok += 1
        except CadcraftError as exc:
            report.step_errors.append(f"{st.tool} {st.note or st.label or ''}: {exc}")
            raise


def run(binary: Path, out: Path) -> tuple[RunReport, ComparisonReport, ComparisonReport]:
    """Ejecuta el spike completo en `out` (directorio nuevo o vacío). Devuelve los informes."""
    # Ruta absoluta: CADCraft resuelve las rutas relativas contra su propio cwd (la salida).
    out = out.resolve()
    if out.exists() and any(out.iterdir()):
        raise FileExistsError(f"el directorio de salida no está vacío: {out}")
    out.mkdir(parents=True, exist_ok=True)
    digest = verify_binary(binary)

    session = CadcraftSession(binary, out)
    server = session.initialize_result["serverInfo"]
    if server.get("version") != CADCRAFT_VERSION:
        session.close()
        raise BinaryVerificationError(
            f"versión de CADCraft {server.get('version')} != {CADCRAFT_VERSION}"
        )

    report = RunReport(
        origin_note=ORIGIN_NOTE,
        cadcraft={
            "tag": CADCRAFT_TAG,
            "commit": CADCRAFT_COMMIT,
            "zip_sha256": CADCRAFT_ZIP_SHA256,
        },
        binary_sha256=digest,
        server_version=str(server.get("version")),
    )
    steps, expected = build_plant()
    report.expected_steps = len(steps)
    try:
        _draw(session, report)
        dxf = out / "plant_w04_cadcraft.dxf"
        dwg = out / "plant_w04_cadcraft.dwg"
        pdf = out / "plant_w04_cadcraft.pdf"
        for target in (dxf, dwg):
            saved = session.call_tool(
                "execute", {"command": "saveas", "params": {"path": str(target), "version": "2018"}}
            )
            if saved.get("isError"):
                raise CadcraftError(f"saveas {target.name}: {saved}")
        export_result = session.call_tool(
            "execute", {"command": "export", "params": {"path": str(pdf), "format": "pdf"}}
        )
        if export_result.get("isError"):
            report.step_errors.append(f"export pdf: {export_result}")
    finally:
        session.close()

    for path, hb in ((dxf, 0), (dwg, 6), (pdf, 5)):
        if path.exists():
            report.files.append(_file_record(path, hb))

    # DWG: sin relectura directa. Conversión explícita con CADCraft (no verificación independiente).
    dwg_out = out / "plant_w04_from_dwg_conversion.dxf"
    proc = subprocess.run(
        [str(binary), "convert", str(dwg), str(dwg_out)],
        capture_output=True,
        text=True,
        check=False,
    )
    report.dwg_conversion = {
        "returncode": proc.returncode,
        "stderr_tail": proc.stderr[-300:],
        "note": "CONVERSIÓN por CADCraft (DWG->DXF); no es verificación independiente",
    }
    if proc.returncode != 0:
        report.step_errors.append(f"convert DWG->DXF rc={proc.returncode}: {proc.stderr[-200:]}")

    doc = readfile(str(dxf))
    report.audit_cadcraft = audit_summary(doc)
    report.reactors_cadcraft = reactor_reciprocity(doc)
    xdata_counts: dict[str, int] = {}
    for app in doc.appids:
        name = str(app.dxf.name)
        n = sum(1 for e in doc.modelspace() if e.has_xdata(name))
        if n:
            xdata_counts[name] = n
    report.xdata_apps_cadcraft = xdata_counts
    report.xdata_arquiagent_cadcraft = xdata_counts.get(XDATA_APP, 0)
    layers = list(LAYERS.keys())
    blocks = {EQUIPMENT_BLOCK: ("LWPOLYLINE", f"ATTDEF:{ATTR_TAG}")}
    cad = compare_document(
        expected,
        doc,
        report.handles,
        expected_layers=layers,
        expected_insunits=MM_INSUNITS,
        expected_blocks=blocks,
    )
    report.comparison_cadcraft = format_table(cad)
    report.diffs_cadcraft = cad.all_diffs
    report.extra_modelspace = cad.extra_modelspace

    # Copia sellada: postproceso con ezdxf, NO es salida de CADCraft.
    sealed_path = out / "plant_w04_sealed_copy.dxf"
    sealed = readfile(str(dxf))
    if XDATA_APP not in sealed.appids:
        sealed.appids.new(XDATA_APP)
    for sid, handle in report.handles.items():
        if handle is None or sid.startswith("def-"):
            continue
        entity = sealed.entitydb.get(handle)
        if entity is not None and sid in {e.stable_id for e in expected}:
            entity.set_xdata(XDATA_APP, [(1000, sid)])
    sealed.saveas(str(sealed_path))
    sealed_doc = readfile(str(sealed_path))
    sealed_cmp = compare_document(
        expected,
        sealed_doc,
        report.handles,
        expected_layers=layers,
        expected_insunits=MM_INSUNITS,
        expected_blocks=blocks,
    )
    report.comparison_sealed = format_table(sealed_cmp)
    report.diffs_sealed = sealed_cmp.all_diffs
    report.files.append(_file_record(sealed_path, 0))

    report.unmeasured = [
        "DWG: sin relectura directa (ezdxf no lee DWG); solo cabecera y conversión de CADCraft",
        "PDF: sin medir contenido; solo cabecera y tamaño",
        "XDATA ARQUIAGENT: CADCraft v0.21.0 no la escribe en esta planta "
        "(ver xdata_apps_cadcraft); "
        "el sellado es postproceso con ezdxf. CADCraft sí escribe XDATA de app CADCRAFT en cotas.",
    ]
    (out / "run_report.json").write_text(
        json.dumps(asdict(report), ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return report, cad, sealed_cmp


def _default_binary() -> Path | None:
    env = os.environ.get("CADCRAFT_CLI")
    return Path(env) if env else None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--binary", type=Path, default=_default_binary())
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.binary is None:
        print("falta --binary o CADCRAFT_CLI", file=sys.stderr)
        return 2
    try:
        report, cad, sealed = run(args.binary, args.out)
    except (BinaryVerificationError, FileExistsError, CadcraftError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    print(f"CADCraft {report.server_version} sha256={report.binary_sha256[:12]}...")
    print(f"pasos OK: {report.steps_ok}; errores de pasos: {len(report.step_errors)}")
    print(
        f"entidades esperadas: {len(cad.entities)}; "
        f"diferencias (CADCraft, sin XDATA): {len(cad.geometry_diffs)}"
    )
    print(f"diferencias XDATA en salida CADCraft: {len(cad.xdata_diffs)}")
    print(
        f"diferencias en copia sellada: {len(sealed.geometry_diffs)} contenido, "
        f"{len(sealed.xdata_diffs)} XDATA"
    )
    print(f"DWG conversión rc={report.dwg_conversion.get('returncode')}")
    print(
        f"auditoría ezdxf (salida CADCraft): fixes={report.audit_cadcraft['fixes']} "
        f"errors={report.audit_cadcraft['errors']}; "
        f"reactores no recíprocos={report.reactors_cadcraft['non_reciprocal_count']}"
    )
    if report.step_errors or report.steps_ok != report.expected_steps:
        print(f"FALLO: errores de paso={report.step_errors}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
