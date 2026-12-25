"""The frames, one after the other, as a video that any phone opens."""

from __future__ import annotations

import subprocess
from pathlib import Path


def join_frames(frames: Path, out: Path, fps: int) -> None:
    """`frames` has `00000.jpg` and on, with none missing. Needs `ffmpeg`."""
    there = sorted(p.name for p in frames.glob("*.jpg"))
    if there != [f"{i:05d}.jpg" for i in range(len(there))] or not there:
        raise ValueError("frames are missing")
    # H.264 wants even sides. `faststart`: it starts to play before it is all down.
    size = "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-framerate", str(fps), "-i", str(frames / "%05d.jpg")]
        + ["-vf", size, "-c:v", "libx264", "-crf", "17", "-preset", "slow"]
        + ["-movflags", "+faststart", str(out)],
        check=True,
    )
