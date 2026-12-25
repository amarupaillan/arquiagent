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
from render_worker.film import join_frames


def main() -> int:
    parser = argparse.ArgumentParser(description="Render a scene bundle with Cycles")
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--sky", type=Path)
    parser.add_argument("--device", choices=["auto", "cpu", "gpu"], default="auto")
    parser.add_argument("--seconds", type=float, help="most time for the final pass")
    parser.add_argument("--natural", action="store_true", help="marks of use and softer light")
    args = parser.parse_args()
    try:
        bundle = read_bundle(args.bundle.read_bytes())
    except BadBundle as error:
        print(f"bundle: {error}", file=sys.stderr)
        return 2
    # Blender takes seconds to load: only when there is something to render.
    from render_worker.scene import Frames, Photo, render_frames, render_photo

    video = "walk" in bundle.settings
    if video != (args.out.suffix == ".mp4"):
        print("bundle: a walk goes to an .mp4, and a photo does not", file=sys.stderr)
        return 2
    if video and args.seconds is not None:
        print("--seconds is only for a photo", file=sys.stderr)
        return 2
    how = {
        "sky": args.sky.resolve() if args.sky else None,
        "device": args.device,
        "natural": args.natural,
        "on_step": lambda step: print(f"step {step}", flush=True),
    }
    done: Photo | Frames
    with tempfile.TemporaryDirectory(prefix="arquiagent-render-") as folder:
        unpack(bundle, Path(folder))
        out = args.out.resolve()
        if video:
            frames = Path(folder) / "frames"
            frames.mkdir()
            done = render_frames(bundle.settings, Path(folder), frames, **how)
            join_frames(frames, out, bundle.settings["walk"]["fps"])
        else:
            done = render_photo(bundle.settings, Path(folder), out, seconds=args.seconds, **how)
    print(json.dumps(asdict(done)), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
