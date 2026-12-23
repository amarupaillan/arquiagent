"""Renders one block on this machine: the backup of the cloud, and how the photo is tested.

    python -m render_worker.cli scene.bundle --out photo.jpg --sky patio.hdr

The last line of the output is a JSON with what it took.
"""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
from dataclasses import asdict
from pathlib import Path

from render_worker.bundle import BadBundle, read_bundle, unpack


def main() -> int:
    parser = argparse.ArgumentParser(description="Render a scene bundle with Cycles")
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--sky", type=Path)
    parser.add_argument("--device", choices=["auto", "cpu", "gpu"], default="auto")
    parser.add_argument("--seconds", type=float, help="most time for the final pass")
    args = parser.parse_args()
    try:
        bundle = read_bundle(args.bundle.read_bytes())
    except BadBundle as error:
        print(f"bundle: {error}", file=sys.stderr)
        return 2
    # Blender takes seconds to load: only when there is something to render.
    from render_worker.scene import render_photo

    with tempfile.TemporaryDirectory(prefix="arquiagent-render-") as folder:
        unpack(bundle, Path(folder))
        photo = render_photo(
            bundle.settings,
            Path(folder),
            args.out.resolve(),
            sky=args.sky.resolve() if args.sky else None,
            device=args.device,
            seconds=args.seconds,
            on_step=lambda step: print(f"step {step}", flush=True),
        )
    print(json.dumps(asdict(photo)), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
