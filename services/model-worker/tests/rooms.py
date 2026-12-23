"""Invented rooms with a known truth, in millimetres, photographed by an invented phone.

The points are not painted on the surfaces and handed over: each one exists only if at least two
photos really see it (inside the frame, with nothing in the way). So furniture hides walls, and a
room is as badly seen as it would be with a phone."""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

import numpy as np
from model_worker.scene import Floats, Ints, Scene, View, rotation_matrix

WIDTH_PX, HEIGHT_PX, FOCAL_PX = 1200, 1600, 1150.0
HALL_MM = 1500.0
"""How far behind an opening there is something to see."""


@dataclass(frozen=True)
class TrueOpening:
    wall: int
    offset: float
    width: float
    bottom: float
    height: float


@dataclass(frozen=True)
class TrueBox:
    x: float
    y: float
    z: float
    w: float
    d: float
    h: float
    angle: float


@dataclass(frozen=True)
class Room:
    corners: list[tuple[float, float]]
    height: float = 2700.0
    openings: list[TrueOpening] = field(default_factory=list)
    boxes: list[TrueBox] = field(default_factory=list)
    blank_walls: tuple[int, ...] = ()
    """Walls so smooth that not one point comes out of them."""
    blank_ceiling: bool = False
    blank_floor: bool = False
    per_m2: float = 160.0
    noise_mm: float = 10.0
    loose: float = 0.02
    photos: int = 60


RECT = Room([(0, 0), (0, 4000), (3000, 4000), (3000, 0)])
L_KITCHEN = Room(
    [(0, 0), (0, 4000), (3000, 4000), (3000, 2500), (5000, 2500), (5000, 0)],
    openings=[TrueOpening(5, 3700, 900, 0, 2050), TrueOpening(4, 700, 1200, 1050, 1000)],
    boxes=[
        TrueBox(400, 2000, 0, 900, 800, 1700, 90),
        TrueBox(2600, 350, 0, 2400, 700, 900, 180),
        TrueBox(1500, 3550, 0, 1200, 900, 900, 0),
        TrueBox(1500, 3500, 2000, 1600, 1000, 500, 0),
    ],
)
SLANTED = Room([(0, 0), (0, 3600), (3400, 4600), (4200, 0)])
"""No two walls are square but the first and the last."""


def _box_faces(box: TrueBox) -> list[tuple[Floats, Floats, Floats]]:
    turn = math.radians(box.angle)
    along = np.array([math.cos(turn), math.sin(turn), 0.0])
    back = np.array([-math.sin(turn), math.cos(turn), 0.0])
    up = np.array([0.0, 0.0, 1.0])
    centre = np.array([box.x, box.y, box.z])
    low = centre - along * box.w / 2 - back * box.d / 2
    w, d, h = along * box.w, back * box.d, up * box.h
    faces = [(low, w, h), (low + d, w, h), (low, d, h), (low + w, d, h), (low + h, w, d)]
    return [*faces, (low, w, d)] if box.z > 0 else faces


def _inside(points: Floats, corners: Floats) -> np.ndarray:
    """Even-odd rule."""
    x, y = points[:, 0], points[:, 1]
    result = np.zeros(len(points), dtype=bool)
    for a, b in zip(corners, np.roll(corners, -1, axis=0), strict=True):
        if a[1] == b[1]:
            continue
        crosses = (a[1] > y) != (b[1] > y)
        result ^= crosses & (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])
    return result


def _patch(rng: np.random.Generator, face: tuple[Floats, Floats, Floats], per_m2: float) -> Floats:
    origin, u, v = face
    n = int(np.linalg.norm(u) * np.linalg.norm(v) / 1e6 * per_m2)
    return np.asarray(origin + rng.random((n, 1)) * u + rng.random((n, 1)) * v)


def _through(room: Room, wall: int, along: Floats, height: Floats) -> np.ndarray:
    result = np.zeros(len(along), dtype=bool)
    for o in room.openings:
        if o.wall == wall:
            result |= (
                (along > o.offset)
                & (along < o.offset + o.width)
                & (height > o.bottom)
                & (height < o.bottom + o.height)
            )
    return result


def _surfaces(room: Room, rng: np.random.Generator) -> Floats:
    corners = np.array(room.corners, dtype=np.float64)
    low, high = corners.min(axis=0), corners.max(axis=0)
    flat = [
        np.append(low, 0.0),
        np.array([high[0] - low[0], 0, 0]),
        np.array([0, high[1] - low[1], 0]),
    ]
    parts: list[Floats] = []
    for z, blank in ((0.0, room.blank_floor), (room.height, room.blank_ceiling)):
        points = _patch(rng, (flat[0] + [0, 0, z], flat[1], flat[2]), room.per_m2)
        if not blank:
            parts.append(points[_inside(points, corners)])
    up = np.array([0.0, 0.0, room.height])
    for i, (a, b) in enumerate(zip(corners, np.roll(corners, -1, axis=0), strict=True)):
        along = np.append(b - a, 0.0)
        unit = along / np.linalg.norm(along)
        points = _patch(rng, (np.append(a, 0.0), along, up), room.per_m2)
        reach = (points[:, :2] - a) @ unit[:2]
        if i not in room.blank_walls:
            parts.append(points[~_through(room, i, reach, points[:, 2])])
        out = np.array([-unit[1], unit[0], 0.0]) * HALL_MM
        if any(o.wall == i for o in room.openings):
            wide = (np.append(a, 0.0) + out - along * 0.3, along * 1.6, up)
            parts.append(_patch(rng, wide, room.per_m2))
    for box in room.boxes:
        parts.extend(_patch(rng, face, room.per_m2) for face in _box_faces(box))
    return np.vstack(parts)


def _hidden(room: Room, camera: Floats, points: Floats) -> np.ndarray:
    """Points that something covers, seen from `camera`."""
    ray = points - camera
    hidden = np.zeros(len(points), dtype=bool)
    with np.errstate(divide="ignore", invalid="ignore"):
        for box in room.boxes:
            turn = math.radians(box.angle)
            axes = np.array(
                [
                    [math.cos(turn), math.sin(turn), 0],
                    [-math.sin(turn), math.cos(turn), 0],
                    [0, 0, 1],
                ]
            )
            centre = np.array([box.x, box.y, box.z + box.h / 2])
            half = np.array([box.w, box.d, box.h]) / 2
            start, step = axes @ (camera - centre), ray @ axes.T
            t1, t2 = (-half - start) / step, (half - start) / step
            enter = np.minimum(t1, t2).max(axis=1)
            leave = np.maximum(t1, t2).min(axis=1)
            hidden |= (enter < leave) & (enter > 0) & (enter < 0.999)
        corners = np.array(room.corners, dtype=np.float64)
        for i, (a, b) in enumerate(zip(corners, np.roll(corners, -1, axis=0), strict=True)):
            along = b - a
            length = float(np.linalg.norm(along))
            unit = along / length
            normal = np.array([-unit[1], unit[0]])
            t = ((a - camera[:2]) @ normal) / (ray[:, :2] @ normal)
            hit = camera + ray * t[:, None]
            reach = (hit[:, :2] - a) @ unit
            on_wall = (t > 0) & (t < 0.999) & (reach > 0) & (reach < length)
            hidden |= on_wall & ~_through(room, i, reach, hit[:, 2])
    return hidden


def _cameras(room: Room, rng: np.random.Generator) -> list[tuple[Floats, Floats]]:
    """Somebody walks around the middle of the room and turns. Portrait, held almost upright."""
    corners = np.array(room.corners, dtype=np.float64)
    centre = corners.mean(axis=0)
    path: list[tuple[Floats, Floats]] = []
    for i in range(room.photos):
        spot = corners[i % len(corners)] * 0.45 + centre * 0.55
        spot = spot + rng.normal(0, 120, 2)
        if not _inside(spot[None], corners)[0]:
            spot = corners.min(axis=0) + 1000.0 + rng.random(2) * 400
        yaw = 2 * math.pi * (i * 0.381966) + rng.normal(0, 0.1)
        pitch = rng.uniform(-0.45, 0.4)
        forward = np.array(
            [math.cos(yaw) * math.cos(pitch), math.sin(yaw) * math.cos(pitch), math.sin(pitch)]
        )
        right = np.cross(forward, [0.0, 0.0, 1.0])
        right /= np.linalg.norm(right)
        roll = rng.normal(0, 0.05)
        down = np.cross(forward, right)
        right, down = (
            right * math.cos(roll) + down * math.sin(roll),
            down * math.cos(roll) - right * math.sin(roll),
        )
        position = np.append(spot, 1500 + rng.normal(0, 60))
        path.append((np.column_stack([right, down, forward]), position))
    return path


_taken: dict[str, Scene] = {}


def photograph(room: Room, seed: int = 1) -> Scene:
    """The scene a reconstruction would give: turned, moved and with no size."""
    key = f"{room} {seed}"
    if key not in _taken:
        _taken[key] = _photograph(room, seed)
    return _taken[key]


def _photograph(room: Room, seed: int) -> Scene:
    rng = np.random.default_rng(seed)
    points = _surfaces(room, rng)
    cameras = _cameras(room, rng)
    seen = np.zeros((len(points), len(cameras)), dtype=bool)
    for j, (rotation, position) in enumerate(cameras):
        local = (points - position) @ rotation
        depth = local[:, 2]
        with np.errstate(divide="ignore", invalid="ignore"):
            u = np.abs(local[:, 0] / depth * FOCAL_PX)
            v = np.abs(local[:, 1] / depth * FOCAL_PX)
        framed = (depth > 200) & (u < WIDTH_PX / 2) & (v < HEIGHT_PX / 2)
        seen[framed, j] = ~_hidden(room, position, points[framed])
    kept = seen.sum(axis=1) >= 2
    points, seen = points[kept], seen[kept]
    points = points + rng.normal(0, room.noise_mm, points.shape)
    loose = int(len(points) * room.loose)
    if loose:
        low, high = points.min(axis=0), points.max(axis=0)
        spread = (high - low) * 0.25
        strays = low - spread + rng.random((loose, 3)) * (high - low + 2 * spread)
        points = np.vstack([points, strays])
        guess = np.zeros((loose, len(cameras)), dtype=bool)
        for row in guess:
            row[rng.choice(len(cameras), 2, replace=False)] = True
        seen = np.vstack([seen, guess])
    sightings: Ints = np.argwhere(seen).astype(np.int64)
    turn = rotation_matrix(rng.normal(size=4))
    size, move = 1 / 730.0, rng.normal(0, 3, 3)
    views = [
        View(
            file=f"foto_{j:03d}.jpg",
            width_px=WIDTH_PX,
            height_px=HEIGHT_PX,
            focal_px=FOCAL_PX,
            rotation=turn @ rotation,
            position=turn @ position * size + move,
        )
        for j, (rotation, position) in enumerate(cameras)
    ]
    return Scene(views, points @ turn.T * size + move, sightings, ("synthetic", "1"))


__all__ = [
    "L_KITCHEN",
    "RECT",
    "SLANTED",
    "Room",
    "TrueBox",
    "TrueOpening",
    "photograph",
    "replace",
]
