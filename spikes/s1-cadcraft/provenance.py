"""Verifica la procedencia del binario de CADCraft v0.21.0 (spike S1, W06), paso a paso.

1. sha256 del zip contra la constante fijada y contra su línea en `SHA256SUMS.txt`.
2. Extrae `cadcraft-cli` a un directorio NUEVO y comprueba su sha256 fijado.
3. Firma GPG de `SHA256SUMS.txt`: NO se automatiza. Requiere gnupg y la clave de la release;
   el comando exacto queda impreso al final y se anota como paso manual en INFORME.md.

Uso:
    uv run python provenance.py --zip <zip> --sums <SHA256SUMS.txt> --dest <dir-nuevo>
"""

from __future__ import annotations

import argparse
import shutil
import sys
import zipfile
from pathlib import Path

from run_spike import (
    CADCRAFT_CLI_SHA256,
    CADCRAFT_ZIP_NAME,
    CADCRAFT_ZIP_SHA256,
    sha256_file,
)

CLI_MEMBER = "cadcraft-cli-0.21.0-macos-universal/cadcraft-cli"


def check_zip(zip_path: Path, sums_path: Path) -> list[str]:
    problems: list[str] = []
    if zip_path.name != CADCRAFT_ZIP_NAME:
        problems.append(f"nombre de zip inesperado: {zip_path.name}")
    digest = sha256_file(zip_path)
    if digest != CADCRAFT_ZIP_SHA256:
        problems.append(f"sha256 del zip {digest} != {CADCRAFT_ZIP_SHA256}")
    listed = {}
    for line in sums_path.read_text(encoding="utf-8").splitlines():
        parts = line.split()
        if len(parts) == 2:
            listed[parts[1].lstrip("*")] = parts[0]
    if listed.get(CADCRAFT_ZIP_NAME) != CADCRAFT_ZIP_SHA256:
        problems.append(f"SHA256SUMS.txt no lista {CADCRAFT_ZIP_NAME} con el hash fijado")
    return problems


def extract_cli(zip_path: Path, dest: Path) -> Path:
    if dest.exists() and any(dest.iterdir()):
        raise FileExistsError(f"el destino no está vacío: {dest}")
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        zf.extract(CLI_MEMBER, path=dest)
    extracted = dest / CLI_MEMBER
    target = dest / "cadcraft-cli"
    shutil.move(str(extracted), str(target))
    target.chmod(0o755)
    return target


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--zip", type=Path, required=True)
    parser.add_argument("--sums", type=Path, required=True)
    parser.add_argument("--dest", type=Path, required=True)
    args = parser.parse_args(argv)

    problems = check_zip(args.zip, args.sums)
    if problems:
        print("ERROR zip:", *problems, sep="\n  ", file=sys.stderr)
        return 1
    print("zip: sha256 OK y listado en SHA256SUMS.txt")

    binary = extract_cli(args.zip, args.dest.resolve())
    digest = sha256_file(binary)
    if digest != CADCRAFT_CLI_SHA256:
        print(f"ERROR binario: sha256 {digest} != {CADCRAFT_CLI_SHA256}", file=sys.stderr)
        return 1
    print(f"binario: sha256 OK ({digest})")
    print(f"ruta: {binary}")
    print(
        "PASO MANUAL (no automatizado): gpg --import release-signing-key.asc && "
        "gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
