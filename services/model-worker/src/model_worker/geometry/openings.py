"""Doors, windows and passes: where the photos saw something behind a wall, the wall has a hole."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np

from model_worker.geometry.groups import touching
from model_worker.geometry.outline import ON_WALL, Side
from model_worker.scene import Floats, Ints

GAP = 0.06
"""Two sight lines closer than this go through the same hole."""
MIN_RAYS = 12

Hint = Literal["door", "window", "pass", "unknown"]


@dataclass(frozen=True)
class Hole:
    side: int
    offset: float
    width: float
    bottom: float
    height: float
    sigma: float
    hint: Hint
    views: Ints
    """How many sight lines of each photo go through it."""


def _crossings(sides: list[Side], start: Floats, end: Floats) -> tuple[Ints, Floats]:
    """First side that each sight line crosses on its way out (-1: none), and where on it."""
    first = np.full(len(start), -1, dtype=np.int64)
    nearest = np.full(len(start), np.inf)
    spot = np.zeros((len(start), 2))
    step = end - start
    for i, side in enumerate(sides):
        span = side.end - side.start
        length = float(np.linalg.norm(span))
        unit = span / length
        out = np.array([-unit[1], unit[0]])
        with np.errstate(divide="ignore", invalid="ignore"):
            t = ((side.start - start[:, :2]) @ out) / (step[:, :2] @ out)
            hit = start + step * t[:, None]
        along = (hit[:, :2] - side.start) @ unit
        beyond = (end[:, :2] - side.start) @ out
        good = (t > 0) & (t < 1) & (t < nearest) & (along > 0) & (along < length)
        good &= beyond > 1.5 * ON_WALL
        first[good], nearest[good] = i, t[good]
        spot[good] = np.column_stack([along[good], hit[good, 2]])
    return first, spot


def _edge(low: float, wall: Floats, limit: float) -> tuple[float, float]:
    """The edge of a hole is between the last sight line and the first point of wall, and that
    stretch is its error. `low` is the lower end of what was seen through; mirror the numbers for
    the upper one. With no wall on that side, the hole reaches `limit`."""
    outside = np.sort(wall[wall < low + GAP / 2])
    if len(outside) < 3:  # one or two are strays
        return limit, 0.0
    nearest = min(float(outside[-3]), low)
    return (low + nearest) / 2, (low - nearest) / 12**0.5


def find_openings(
    sides: list[Side], points: Floats, cameras: Floats, sightings: Ints, top: float, known_top: bool
) -> list[Hole]:
    start, end = cameras[sightings[:, 1]], points[sightings[:, 0]]
    first, spot = _crossings(sides, start, end)
    holes: list[Hole] = []
    for i, side in enumerate(sides):
        if side.support < 0.2:
            continue  # with no wall there is no hole
        mine = (first == i) & (spot[:, 1] > 0) & (spot[:, 1] < top)
        if mine.sum() < MIN_RAYS:
            continue
        length = float(np.linalg.norm(side.end - side.start))
        unit = (side.end - side.start) / length
        out = np.array([-unit[1], unit[0]])
        near = np.abs((points[:, :2] - side.start) @ out) < ON_WALL
        wall = np.column_stack([(points[near, :2] - side.start) @ unit, points[near, 2]])
        seen, who = spot[mine], sightings[mine, 1]
        for inside in touching(np.column_stack([seen, np.zeros(len(seen))]), GAP):
            if len(inside) < MIN_RAYS:
                continue
            (left, bottom), (right, upper) = (
                np.quantile(seen[inside], q, axis=0) for q in (0.005, 0.995)
            )
            level = wall[(wall[:, 1] > bottom) & (wall[:, 1] < upper), 0]
            above = wall[(wall[:, 0] > left) & (wall[:, 0] < right), 1]
            # Something in front can hide the wall under a window: then its sill is where the
            # sight lines end, and it is not taken for a door.
            before = -((points[:, :2] - side.start) @ out)
            t = (points[:, :2] - side.start) @ unit
            hides = (before > ON_WALL) & (before < 0.5) & (t > left) & (t < right)
            hides &= (points[:, 2] > 1.5 * ON_WALL) & (points[:, 2] < bottom)
            sill = float(bottom) if hides.sum() > 5 else 0.0
            left, e1 = _edge(float(left), level, 0.0)
            right, e2 = _edge(-float(right), -level, -length)
            bottom, e3 = _edge(float(bottom), above[above > 1.5 * ON_WALL], sill)
            upper, e4 = _edge(-float(upper), -above, -top)
            left, right = max(left, 0.0), min(-right, length)
            bottom, upper = max(bottom, 0.0), min(-upper, top)
            in_hole = (wall[:, 0] > left) & (wall[:, 0] < right)
            in_hole &= (wall[:, 1] > bottom) & (wall[:, 1] < upper)
            size = (right - left) * (upper - bottom)
            if in_hole.sum() > 0.3 * len(wall) * size / (length * top * side.support):
                continue  # there is wall there: those sight lines are wrong
            if right - left < 0.15 * top or upper - bottom < 0.15 * top:
                continue
            holes.append(
                Hole(
                    side=i,
                    offset=left,
                    width=right - left,
                    bottom=bottom,
                    height=upper - bottom,
                    sigma=float(np.hypot(max(e1, e2, e3, e4), side.line.spread)),
                    hint=_hint(right - left, bottom, upper, top, known_top),
                    views=np.bincount(who[inside], minlength=len(cameras)),
                )
            )
    return holes


def _hint(width: float, bottom: float, upper: float, top: float, known_top: bool) -> Hint:
    if bottom > 0.1 * top:
        return "window"
    if not known_top:
        return "unknown"
    return "pass" if upper > 0.95 * top or width > 0.75 * top else "door"
