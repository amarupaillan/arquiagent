"""How often does a wrong room look like a good one? Not part of the tests: it takes a minute.

    uv run python services/model-worker/tests/many_rooms.py <first seed> <seeds> [processes]
        [-v] [--upside-down]

Invented rooms of four shapes in eight situations. The room that comes out is put on top of the
true one with the positions of the photos, which are known. It is wrong when its outline is off by
more than 3 % of the longest wall. The table counts the wrong ones that carry no warning, and also
the good ones that carry one: a warning that is always there says nothing.

With `--upside-down` the photos are on their head and do not say so: every room is wrong."""

from __future__ import annotations

import math
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from itertools import product

import numpy as np
from compare import longest_wall, outline_error
from model_worker.errors import ScanError
from model_worker.geometry import build_geometry
from rooms import Room, TrueBox, TrueOpening, floor_free, held, photograph, replace
from shapely.geometry import Polygon

SHAPES = ("rect", "L", "U", "slanted")
SITUATIONS = (
    "clean",
    "window",
    "furniture",
    "uneven",
    "smooth",
    "mixed",
    "mirror",
    "mirror+mixed",
)
ABOUT_THE_OUTLINE = {
    "WALL_WEAK",
    "CORNER_NOT_SEEN",
    "ROOM_NOT_CLOSED",
    "FEW_POINTS",
    "ROOM_DOUBTFUL",
}
Corners = list[tuple[float, float]]


def _corners(shape: str, rng: np.random.Generator) -> Corners:
    w, d = rng.uniform(2600, 5000), rng.uniform(2800, 5500)
    if shape == "rect":
        return [(0, 0), (0, d), (w, d), (w, 0)]
    if shape == "slanted":
        return [(0, 0), (0, d), (w, d * rng.uniform(1.12, 1.35)), (w * rng.uniform(1, 1.25), 0)]
    w, d = rng.uniform(4200, 6500), rng.uniform(4000, 6000)
    if shape == "L":
        x, y = w * rng.uniform(0.4, 0.6), d * rng.uniform(0.4, 0.6)
        return [(0, 0), (0, d), (x, d), (x, y), (w, y), (w, 0)]
    left, right = rng.uniform(0.3, 0.38) * w, rng.uniform(0.62, 0.7) * w
    y = d * rng.uniform(0.4, 0.55)
    return [(0, 0), (0, d), (left, d), (left, y), (right, y), (right, d), (w, d), (w, 0)]


def _hole(
    corners: Corners, wall: int, rng: np.random.Generator, share: tuple[float, float], kind: str
) -> TrueOpening:
    long = math.dist(corners[wall], corners[(wall + 1) % len(corners)])
    width = long * rng.uniform(*share)
    offset = rng.uniform(0.05, 0.95) * (long - width)
    if kind == "door":
        return TrueOpening(wall, offset, min(width, 1000), 0, 2050)
    bottom = rng.uniform(850, 1100) if kind == "window" else rng.uniform(100, 1000)
    return TrueOpening(wall, offset, width, bottom, rng.uniform(1900, 2150) - bottom)


def _box(corners: Corners, wall: int, rng: np.random.Generator) -> TrueBox:
    a, b = np.array(corners[wall]), np.array(corners[(wall + 1) % len(corners)])
    long = float(np.linalg.norm(b - a))
    unit = (b - a) / long
    w, d = min(long * rng.uniform(0.3, 0.6), 2600), rng.uniform(500, 750)
    h = float(rng.choice([900, 900, 1800, 2100]))
    middle = a + unit * rng.uniform(w / 2, long - w / 2) + np.array([unit[1], -unit[0]]) * d / 2
    return TrueBox(
        float(middle[0]), float(middle[1]), 0, w, d, h, math.degrees(math.atan2(unit[1], unit[0]))
    )


def _furnished(room: Room, count: int, rng: np.random.Generator) -> Room:
    whole = Polygon(room.corners)
    taken = {o.wall for o in [*room.openings, *room.mirrors]}
    for _ in range(40):
        if len(room.boxes) == count:
            break
        wall = int(rng.integers(len(room.corners)))
        if wall in taken:
            continue
        more = replace(room, boxes=[*room.boxes, _box(room.corners, wall, rng)])
        try:
            stand = floor_free(more, 450.0)
        except ValueError:
            continue
        if whole.difference(stand.buffer(1500)).area < 0.01 * whole.area:
            room, taken = more, taken | {wall}
    return room


def piece(shape: str, situation: str, seed: int) -> Room:
    rng = np.random.default_rng([seed, SHAPES.index(shape), SITUATIONS.index(situation)])
    corners = _corners(shape, rng)
    n = len(corners)
    room = Room(
        corners,
        height=rng.uniform(2300, 3000),
        per_m2=rng.uniform(90, 200),
        noise_mm=rng.uniform(5, 15),
        photos=int(rng.integers(60, 90)),
        around=True,
    )
    walls = [int(i) for i in rng.permutation(n)]
    mixed = "mixed" in situation
    if "mirror" in situation:
        room = replace(room, mirrors=[_hole(corners, walls.pop(), rng, (0.12, 0.8), "mirror")])
    if situation == "window" or mixed:
        holes = [_hole(corners, walls.pop(), rng, (0.25, 0.6), k) for k in ("window", "door")]
        room = replace(room, openings=holes)
    if situation == "furniture" or mixed:
        room = _furnished(room, int(rng.integers(1, 4)), rng)
    if situation == "uneven" or mixed:
        room = replace(room, texture=tuple(np.exp(rng.uniform(-1.6, 0.7, n + 2)).tolist()))
    if situation == "smooth":
        texture = [1.0] * (n + 2)
        texture[walls.pop()] = rng.uniform(0, 0.06)
        room = replace(room, texture=tuple(texture))
    return room


def judge(
    case: tuple[str, str, int], upside_down: bool = False
) -> tuple[tuple[str, str, int], str, float, str]:
    room = piece(*case)
    try:
        scene = photograph(room, case[2])
        if upside_down:
            views = [replace(v, orientation=None) for v in held(scene, 3).views]
            scene = replace(scene, views=views)
        geometry = build_geometry(scene)
    except ScanError as error:
        return case, "failed", 0.0, error.code
    off = outline_error(geometry, room, case[2]) / longest_wall(room)
    said = sorted({w.code for w in geometry.warnings} & ABOUT_THE_OUTLINE)
    return (
        case,
        ("wrong" if off > 0.03 or upside_down else "good") + ("+" if said else ""),
        off,
        " ".join(said),
    )


def main() -> None:
    numbers = [int(a) for a in sys.argv[1:] if not a.startswith("-")]
    first, count, processes = (*numbers, 4)[:3]
    ask = partial(judge, upside_down="--upside-down" in sys.argv)
    cases = list(product(SHAPES, SITUATIONS, range(first, first + count)))
    with ProcessPoolExecutor(processes) as pool:
        results = list(pool.map(ask, cases, chunksize=4))
    for case, verdict, off, said in results:
        if verdict == "wrong" or "-v" in sys.argv:
            print(f"{verdict:7} {case[0]:8}{case[1]:13}{case[2]:4} {100 * off:5.1f} % {said}")
    print(f"\n{'':14}rooms  wrong, no warning  wrong, warned  good, warned  no result")

    def row(name: str, chosen: list[str]) -> None:
        c, n = Counter(chosen), len(chosen)
        good = c["good"] + c["good+"]
        print(
            f"{name:14}{n:5}  {c['wrong']:5} ({100 * c['wrong'] / n:4.1f} %)   {c['wrong+']:10}"
            f"  {c['good+']:6} of {good:3}  {c['failed']:9}"
        )

    for shape in SHAPES:
        row(shape, [v for c, v, *_ in results if c[0] == shape])
    for situation in SITUATIONS:
        row(situation, [v for c, v, *_ in results if c[1] == situation])
    row("no mirror", [v for c, v, *_ in results if "mirror" not in c[1]])
    row("mirror", [v for c, v, *_ in results if "mirror" in c[1]])


if __name__ == "__main__":
    main()
