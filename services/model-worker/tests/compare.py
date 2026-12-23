"""Puts a measured room on top of the true one: one size, one turn, no mirror."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from model_worker.contract import ScanGeometry
from model_worker.scene import Floats
from rooms import Room, true_positions
from shapely.geometry import Polygon


@dataclass(frozen=True)
class Match:
    mm: float
    """Millimetres per scan unit."""
    turn: Floats
    move: Floats
    first: int
    """True corner where the measured c1 falls."""
    errors: Floats
    """Millimetres, per corner."""

    def to_mm(self, x: float, y: float) -> Floats:
        return np.asarray(self.turn @ np.array([x, y]) * self.mm + self.move)


def match(geometry: ScanGeometry, room: Room, *, use: list[int] | None = None) -> Match:
    """`use`: measured corners that fix the size and the turn (all of them by default)."""
    measured = np.array([[c.x, c.y] for c in geometry.corners])
    n = len(room.corners)
    assert len(measured) == n, f"{len(measured)} esquinas en vez de {n}"
    chosen = use or list(range(n))
    best: Match | None = None
    for first in range(n):
        true = np.roll(np.array(room.corners, dtype=np.float64), -first, axis=0)
        a, b = measured[chosen], true[chosen]
        a0, b0 = a.mean(axis=0), b.mean(axis=0)
        u, s, vt = np.linalg.svd((b - b0).T @ (a - a0))
        flip = np.diag([1.0, float(np.sign(np.linalg.det(u @ vt)))])
        turn = u @ flip @ vt
        mm = float((s * np.diag(flip)).sum() / ((a - a0) ** 2).sum())
        move = b0 - turn @ a0 * mm
        errors = np.linalg.norm(measured @ turn.T * mm + move - true, axis=1)
        if best is None or errors[chosen].sum() < best.errors[chosen].sum():
            best = Match(mm, turn, move, first, errors)
    assert best is not None
    return best


def longest_wall(room: Room) -> float:
    corners = room.corners
    return max(math.dist(a, b) for a, b in zip(corners, corners[1:] + corners[:1], strict=True))


def outline_error(geometry: ScanGeometry, room: Room, seed: int) -> float:
    """How far the outline gets from the true one, or the true one from it, in millimetres. The
    room goes on top of the true one by the positions of the photos."""
    true = true_positions(room, seed)
    a = np.array([[p.position.x, p.position.y, p.position.z] for p in geometry.photos])
    b = np.array([true[p.file] for p in geometry.photos])
    a0, b0 = a.mean(axis=0), b.mean(axis=0)
    u, s, vt = np.linalg.svd((b - b0).T @ (a - a0))
    flip = np.array([1.0, 1.0, np.sign(np.linalg.det(u @ vt))])
    turn, mm = u @ np.diag(flip) @ vt, float((s * flip).sum() / ((a - a0) ** 2).sum())
    corners = np.array([[c.x, c.y, 0.0] for c in geometry.corners])
    found = Polygon(((corners - a0) @ turn.T * mm + b0)[:, :2]).exterior
    wanted = Polygon(room.corners).exterior
    return float(found.segmentize(50).hausdorff_distance(wanted.segmentize(50)))
