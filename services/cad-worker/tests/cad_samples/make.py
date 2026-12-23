"""Escribe todas las muestras: `uv run python -m tests.cad_samples.make <carpeta> [nombre…]`."""

from __future__ import annotations

import sys
from pathlib import Path

from tests.cad_samples import SAMPLES


def main(args: list[str]) -> int:
    if not args:
        print("Uso: python -m tests.cad_samples.make <carpeta> [nombre…]", file=sys.stderr)
        return 2
    folder = Path(args[0])
    folder.mkdir(parents=True, exist_ok=True)
    for sample in SAMPLES:
        if args[1:] and sample.name not in args[1:]:
            continue
        sample.write_pdf(folder / f"{sample.name}.pdf")
        sample.write_dxf(folder / f"{sample.name}.dxf")
        sample.write_truth(folder / f"{sample.name}.json")
        print(f"{sample.name}: {sample.about}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
