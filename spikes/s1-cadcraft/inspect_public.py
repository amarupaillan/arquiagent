"""Spike S1 (W06): DXF públicos de planta, leídos como datos.

Nunca se ejecutan ni se importan como código.

- Descarga con curl a un directorio NUEVO y vacío dentro de `.cache/` (ignorado por git).
- Verifica el blob SHA-1 de git y registra sha256, tamaño, URL, commit, licencia y fecha.
- Lee cada archivo con ezdxf. Ejecutar con `python -I` (el contenido es dato, no código).
- Lista lo que ezdxf repara o descarta al leer (auditoría) y el contenido por tipo.
- Importa cada archivo con `cadcraft-cli convert` (CONVERSIÓN de CADCraft) y compara por
  entidad (handle, tipo, capa, geometría) antes y después.

Uso:
    CADCRAFT_CLI=<ruta> uv run python -I inspect_public.py \
        --cache-dir .cache/public-dxf-20261209 --out out/public
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path
from typing import Any

# Con -I el directorio del script no entra en sys.path: lo añadimos a mano (es código nuestro).
sys.path.insert(0, str(Path(__file__).resolve().parent))

from ezdxf.document import Drawing  # noqa: E402
from ezdxf.filemanagement import readfile  # noqa: E402

from audit import audit_summary, reactor_reciprocity  # noqa: E402
from run_spike import CADCRAFT_CLI_SHA256, BinaryVerificationError, sha256_file, verify_binary  # noqa: E402

GEOM_DECIMALS = 3  # tolerancia de comparación de geometría de este script: 0,001 mm

# Fuentes: repositorio con licencia MIT verificada por la API de GitHub; commit fijado.
PUBLIC_SOURCES: list[dict[str, str]] = [
    {
        "file": "test_plan_01.dxf",
        "repo": "https://github.com/swethamo7/ConvertToFrame",
        "commit": "a7a3b60c2eeab4834ea8a8ec7152ed4344083e22",
        "path": "data/input/test_plan_01.dxf",
        "license": "MIT (licencia del repositorio según la API de GitHub, spdx MIT)",
        "blob_sha1": "61e4cc1a66eee37ea94fcde786781f6632be06fe",
    },
    {
        "file": "test_plan_02_gf.dxf",
        "repo": "https://github.com/swethamo7/ConvertToFrame",
        "commit": "a7a3b60c2eeab4834ea8a8ec7152ed4344083e22",
        "path": "data/input/test_plan_02_gf.dxf",
        "license": "MIT (licencia del repositorio según la API de GitHub, spdx MIT)",
        "blob_sha1": "429044474f8f25a06094ca295f0d84f2bac46d3d",
    },
]


def git_blob_sha1(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()  # noqa: S324 - identificador de git  # nosemgrep: python.lang.security.insecure-hash-algorithms.insecure-hash-algorithm-sha1


def download(cache_dir: Path, reuse: bool = False) -> list[dict[str, Any]]:
    """Descarga las fuentes a `cache_dir` (nuevo o vacío). Con `reuse`, verifica los archivos ya
    presentes contra su blob SHA-1 de git en lugar de descargarlos otra vez."""
    if cache_dir.exists() and any(cache_dir.iterdir()) and not reuse:
        raise FileExistsError(f"el directorio de caché no está vacío: {cache_dir}")
    cache_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = cache_dir / "MANIFEST.json"
    if reuse and manifest_path.exists():
        # Con reuse no se vuelve a descargar: la fecha es la de la descarga original.
        fetched = str(json.loads(manifest_path.read_text(encoding="utf-8"))["fetched_utc_date"])
    else:
        fetched = dt.datetime.now(dt.UTC).date().isoformat()
    records: list[dict[str, Any]] = []
    for src in PUBLIC_SOURCES:
        repo_path = src["repo"].split("github.com/")[1]
        url = f"https://raw.githubusercontent.com/{repo_path}/{src['commit']}/{src['path']}"
        target = cache_dir / src["file"]
        if not (reuse and target.exists()):
            subprocess.run(["curl", "-sSL", "--fail", "-o", str(target), url], check=True)
        data = target.read_bytes()
        blob = git_blob_sha1(data)
        if blob != src["blob_sha1"]:
            raise ValueError(f"blob SHA-1 de {src['file']} = {blob}, esperado {src['blob_sha1']}")
        records.append(
            {
                "file": src["file"],
                "url": url,
                "repo": src["repo"],
                "commit": src["commit"],
                "license": src["license"],
                "fetched_utc_date": fetched,
                "bytes": len(data),
                "sha256": sha256_file(target),
                "git_blob_sha1_ok": True,
            }
        )
    if not reuse:
        manifest_path.write_text(
            json.dumps(
                {"fetched_utc_date": fetched, "files": records}, ensure_ascii=False, indent=2
            ),
            encoding="utf-8",
        )
    return records


def describe_source(path: Path) -> dict[str, Any]:
    """Resumen de lo que ezdxf lee (y de lo que repara o descarta en la auditoría)."""
    doc: Drawing = readfile(str(path))
    msp_types = Counter(e.dxftype() for e in doc.modelspace())
    block_types: Counter[str] = Counter()
    user_blocks = [b.name for b in doc.blocks if not b.name.startswith("*")]
    for block in doc.blocks:
        if not block.name.startswith("*"):
            block_types.update(e.dxftype() for e in block)
    audit = audit_summary(doc)
    return {
        "acadver": doc.dxfversion,
        "insunits": int(doc.header.get("$INSUNITS", 0)),
        "layers": sorted(layer.dxf.name for layer in doc.layers),
        "text_styles": sorted(s.dxf.name for s in doc.styles),
        "user_blocks": user_blocks,
        "block_entity_types": dict(block_types),
        "modelspace_types": dict(msp_types),
        "audit": audit,
        "audit_errors": audit["errors"],
        "audit_fixes": audit["fixes"],
    }


def _signature(entity: Any) -> tuple[Any, ...]:
    """Firma geométrica redondeada de una entidad, para comparar antes y después."""
    t = entity.dxftype()
    r = GEOM_DECIMALS
    layer = str(entity.dxf.layer)
    if t == "LWPOLYLINE":
        pts = tuple((round(x, r), round(y, r)) for x, y in entity.get_points(format="xy"))
        return (t, layer, pts)
    if t == "LINE":
        s, e = entity.dxf.start, entity.dxf.end
        return (t, layer, (round(s.x, r), round(s.y, r)), (round(e.x, r), round(e.y, r)))
    if t in ("CIRCLE", "ARC"):
        c = entity.dxf.center
        return (t, layer, round(c.x, r), round(c.y, r), round(float(entity.dxf.radius), r))
    if t in ("TEXT", "MTEXT"):
        text = entity.dxf.text if t == "TEXT" else entity.text
        return (t, layer, str(text))
    if t == "INSERT":
        p = entity.dxf.insert
        return (t, layer, str(entity.dxf.name), round(p.x, r), round(p.y, r))
    if t == "DIMENSION":
        return (t, layer, round(float(entity.get_measurement()), r))
    # MULTILEADER y otros: solo tipo y capa (sin firma geométrica en este script).
    return (t, layer)


def compare_before_after(src: Path, dst: Path) -> dict[str, Any]:
    """Compara por handle y firma geométrica el espacio modelo antes y después de CADCraft."""
    before = readfile(str(src))
    after = readfile(str(dst))
    b_ents = {str(e.dxf.handle): e for e in before.modelspace()}
    a_ents = {str(e.dxf.handle): e for e in after.modelspace()}
    same, changed, missing = 0, [], []
    for handle, b in b_ents.items():
        a = a_ents.get(handle)
        if a is None:
            missing.append(f"{b.dxftype()} handle={handle} capa={b.dxf.layer}")
        elif _signature(a) == _signature(b):
            same += 1
        else:
            changed.append(f"{handle}: {_signature(b)} -> {_signature(a)}")
    extra = [f"{e.dxftype()} handle={h}" for h, e in a_ents.items() if h not in b_ents]
    return {
        "audit_before": audit_summary(before),
        "reactors_before": reactor_reciprocity(before),
        "audit_after": audit_summary(after),
        "reactors_after": reactor_reciprocity(after),
        "types_before": dict(Counter(e.dxftype() for e in b_ents.values())),
        "types_after": dict(Counter(e.dxftype() for e in a_ents.values())),
        "insunits_before": int(before.header.get("$INSUNITS", 0)),
        "insunits_after": int(after.header.get("$INSUNITS", 0)),
        "layers_before": sorted(layer.dxf.name for layer in before.layers),
        "layers_after": sorted(layer.dxf.name for layer in after.layers),
        "entities_before": len(b_ents),
        "entities_after": len(a_ents),
        "same_by_handle_and_geometry": same,
        "changed": changed[:20],
        "changed_total": len(changed),
        "missing_after": missing[:20],
        "missing_total": len(missing),
        "extra_after": extra[:20],
        "extra_total": len(extra),
    }


def convert_with_cadcraft(binary: Path, src: Path, dst: Path) -> dict[str, Any]:
    proc = subprocess.run(
        [str(binary), "convert", str(src), str(dst)], capture_output=True, text=True, check=False
    )
    return {
        "returncode": proc.returncode,
        "stderr_tail": proc.stderr[-300:],
        "out_bytes": dst.stat().st_size if dst.exists() else 0,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--cache-dir", type=Path, required=True, help="directorio NUEVO o vacío dentro de .cache/"
    )
    parser.add_argument(
        "--out", type=Path, required=True, help="directorio de salida (nuevo o vacío)"
    )
    parser.add_argument(
        "--binary",
        type=Path,
        default=Path(os.environ["CADCRAFT_CLI"]) if os.environ.get("CADCRAFT_CLI") else None,
    )
    parser.add_argument(
        "--reuse-cache", action="store_true", help="verificar y reutilizar la caché ya descargada"
    )
    args = parser.parse_args(argv)

    records = download(args.cache_dir.resolve(), reuse=args.reuse_cache)
    summary: dict[str, Any] = {"sources": [], "cadcraft_sha256_expected": CADCRAFT_CLI_SHA256}
    for rec in records:
        path = args.cache_dir.resolve() / rec["file"]
        rec["read_with_ezdxf"] = describe_source(path)
        summary["sources"].append(rec)

    if args.binary is None:
        summary["cadcraft_import"] = "omitido: falta --binary o CADCRAFT_CLI"
    else:
        try:
            verify_binary(args.binary)
        except BinaryVerificationError as exc:
            summary["cadcraft_import"] = f"omitido: {exc}"
        else:
            out = args.out.resolve()
            out.mkdir(parents=True, exist_ok=True)
            imports = []
            for rec in records:
                src = args.cache_dir.resolve() / rec["file"]
                dst = out / f"cadcraft_import_{rec['file']}"
                conv = convert_with_cadcraft(args.binary, src, dst)
                entry: dict[str, Any] = {
                    "file": rec["file"],
                    "conversion": conv,
                    "note": "CONVERSIÓN por CADCraft (DXF->DXF); comparación antes/después",
                }
                if conv["returncode"] == 0 and dst.exists():
                    entry["before_after"] = compare_before_after(src, dst)
                imports.append(entry)
            summary["cadcraft_import"] = imports

    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "public_report.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    for rec in records:
        print(
            f"{rec['file']}: {rec['bytes']} B sha256={rec['sha256'][:12]}... "
            f"licencia={rec['license'][:3]}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
