"""The way the camera walks in a video: points with their second, and a smooth line through them.

No Blender here: it is only arithmetic, and it is tested as such.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Look:
    """Metres, y up, and the lens in millimetres: the same as the camera of a photo."""

    position: list[float]
    target: list[float]
    lens: float


def frames_of(walk: dict[str, Any]) -> int:
    return int(round(walk["points"][-1]["at"] * walk["fps"])) + 1


def look_at(walk: dict[str, Any], frame: int) -> Look:
    """Where the camera is in a frame. It goes through every point and starts and ends still."""
    points = walk["points"]
    now = min(max(frame / walk["fps"], 0.0), points[-1]["at"])
    i = next((k for k in range(len(points) - 1) if now <= points[k + 1]["at"]), len(points) - 2)
    times = [p["at"] for p in points]
    rows = [[*p["position"], *p["target"], p["lens"]] for p in points]
    span = times[i + 1] - times[i]
    s = (now - times[i]) / span
    # A cubic between two points, with the speed each one has.
    a, b = 2 * s**3 - 3 * s**2 + 1, s**3 - 2 * s**2 + s
    c, d = -2 * s**3 + 3 * s**2, s**3 - s**2
    go, stop = speeds(times, rows, i), speeds(times, rows, i + 1)
    row = [
        a * rows[i][k] + b * span * go[k] + c * rows[i + 1][k] + d * span * stop[k]
        for k in range(7)
    ]
    return Look(row[:3], row[3:6], row[6])


def speeds(times: list[float], rows: list[list[float]], i: int) -> list[float]:
    """Zero where it turns back, so that it never passes a wall that no point passes."""
    if i in (0, len(rows) - 1):
        return [0.0] * 7
    out = []
    for before, here, after in zip(rows[i - 1], rows[i], rows[i + 1], strict=True):
        came = (here - before) / (times[i] - times[i - 1])
        goes = (after - here) / (times[i + 1] - times[i])
        out.append(0.0 if came * goes <= 0 else 2 * came * goes / (came + goes))
    return out
