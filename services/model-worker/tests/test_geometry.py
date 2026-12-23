"""From a cloud of points to a room, against rooms whose truth is known (AC-E4, E5, E6)."""

from __future__ import annotations

import math

import numpy as np
import pytest
from compare import longest_wall, match
from many_rooms import judge
from model_worker.contract import ScanGeometry
from model_worker.errors import ScanError
from model_worker.geometry import build_geometry
from model_worker.geometry.build import _seen_corner
from model_worker.geometry.doubts import doubts
from model_worker.geometry.outline import Line, Side
from model_worker.scene import Floats, Scene, View
from rooms import (
    L_KITCHEN,
    RECT,
    SLANTED,
    Room,
    TrueBox,
    TrueOpening,
    held,
    photograph,
    replace,
)

SEEDS = (1, 2, 3)


def codes(geometry: ScanGeometry) -> set[str]:
    return {w.code for w in geometry.warnings}


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("room", [RECT, L_KITCHEN, SLANTED], ids=["rect", "l", "slanted"])
def test_corners_within_one_percent_of_the_longest_wall(room: Room, seed: int) -> None:
    geometry = build_geometry(photograph(room, seed))
    found = match(geometry, room)
    assert found.errors.max() < 0.01 * longest_wall(room)
    assert all(c.seen for c in geometry.corners)
    assert codes(geometry) == set()


@pytest.mark.parametrize("seed", SEEDS)
def test_floor_is_zero_and_the_ceiling_is_where_it_was(seed: int) -> None:
    geometry = build_geometry(photograph(L_KITCHEN, seed))
    mm = match(geometry, L_KITCHEN).mm
    assert geometry.ceiling is not None
    assert geometry.ceiling.height * mm == pytest.approx(2700, abs=25)
    heights = [p.position.z * mm for p in geometry.photos]
    assert np.mean(heights) == pytest.approx(1500, abs=30)


@pytest.mark.parametrize("seed", SEEDS)
def test_openings_of_the_kitchen(seed: int) -> None:
    geometry = build_geometry(photograph(L_KITCHEN, seed))
    found = match(geometry, L_KITCHEN)
    assert sorted(o.hint for o in geometry.openings) == ["door", "window"]
    for o in geometry.openings:
        wall = (int(o.wall[1:]) - 1 + found.first) % 6
        true = next(t for t in L_KITCHEN.openings if t.wall == wall)
        assert o.hint == ("door" if true.bottom == 0 else "window")
        assert o.offset * found.mm == pytest.approx(true.offset, abs=80)
        assert o.width * found.mm == pytest.approx(true.width, abs=120)
        assert o.bottom * found.mm == pytest.approx(true.bottom, abs=80)
        assert o.height * found.mm == pytest.approx(true.height, abs=120)


@pytest.mark.parametrize("seed", SEEDS)
def test_boxes_of_the_kitchen(seed: int) -> None:
    geometry = build_geometry(photograph(L_KITCHEN, seed))
    found = match(geometry, L_KITCHEN)
    assert len(geometry.boxes) == 4
    for true in L_KITCHEN.boxes:
        middle = np.array([true.x, true.y])
        box = min(
            geometry.boxes,
            key=lambda b: (
                float(np.linalg.norm(found.to_mm(b.center.x, b.center.y) - middle))
                + abs(b.center.z * found.mm - true.z)
            ),
        )
        assert np.linalg.norm(found.to_mm(box.center.x, box.center.y) - middle) < 80
        assert box.center.z * found.mm == pytest.approx(true.z, abs=80)
        assert box.width * found.mm == pytest.approx(true.w, abs=120)
        assert box.depth * found.mm == pytest.approx(true.d, abs=120)
        assert box.height * found.mm == pytest.approx(true.h, abs=100)
        turned = math.degrees(math.atan2(found.turn[1, 0], found.turn[0, 0]))
        off = (box.angle + turned - true.angle + 180) % 360 - 180
        assert abs(off) < 3


def test_tall_furniture_hides_a_stretch_of_wall() -> None:
    room = replace(
        RECT,
        boxes=[
            TrueBox(400, 1500, 0, 1800, 800, 2300, 90),
            TrueBox(1500, 3700, 0, 900, 600, 2000, 0),
        ],
    )
    geometry = build_geometry(photograph(room, 4))
    assert match(geometry, room).errors.max() < 0.01 * 4000
    assert len(geometry.boxes) == 2


def test_a_hood_and_cupboards_up_high_are_not_walls() -> None:
    room = replace(
        RECT,
        boxes=[
            TrueBox(1500, 3700, 0, 2400, 600, 900, 0),
            TrueBox(1500, 3825, 1500, 2400, 350, 950, 0),
        ],
    )
    geometry = build_geometry(photograph(room, 1))
    assert match(geometry, room).errors.max() < 40


def test_same_seed_same_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    scene = photograph(L_KITCHEN, 5)
    assert build_geometry(scene, seed=7).to_json() == build_geometry(scene, seed=7).to_json()
    # With more points than it takes, chance decides which ones stay.
    monkeypatch.setattr("model_worker.geometry.build.MAX_POINTS", 5000)
    fewer = build_geometry(scene, seed=7).to_json()
    assert fewer == build_geometry(scene, seed=7).to_json()
    assert fewer != build_geometry(scene, seed=8).to_json()


def codes_without_exif(scene: Scene) -> set[str]:
    return codes(build_geometry(replace(scene, views=[*map(untold, scene.views)])))


def untold(view: View) -> View:
    return replace(view, orientation=None)


@pytest.mark.parametrize("room", [RECT, L_KITCHEN], ids=["rect", "l"])
@pytest.mark.parametrize("orientation", [1, 3, 6, 8])
def test_the_photos_can_be_stored_in_any_position(orientation: int, room: Room) -> None:
    """Nobody turns the pixels before COLMAP. `match` accepts no mirrored room."""
    geometry = build_geometry(held(photograph(room, 1), orientation))
    assert match(geometry, room).errors.max() < 50
    assert geometry.ceiling is not None and codes(geometry) == set()
    heights = [p.position.z for p in geometry.photos]
    assert np.mean(heights) / geometry.ceiling.height == pytest.approx(1500 / 2700, abs=0.03)


def test_a_few_photos_without_exif_do_not_matter() -> None:
    scene = held(photograph(L_KITCHEN, 1), 3)
    views = [untold(v) if i % 4 == 0 else v for i, v in enumerate(scene.views)]
    geometry = build_geometry(replace(scene, views=views))
    assert match(geometry, L_KITCHEN).errors.max() < 50


@pytest.mark.parametrize("room", [RECT, L_KITCHEN], ids=["rect", "l"])
def test_without_exif_the_photos_are_taken_as_standing(room: Room) -> None:
    assert codes_without_exif(photograph(room, 1)) == set()
    assert codes_without_exif(held(photograph(room, 1), 6)) == set()
    for upside_down in (3, 8):
        assert codes_without_exif(held(photograph(room, 1), upside_down)) == {"ROOM_DOUBTFUL"}


def test_an_exif_that_lies_is_a_warning() -> None:
    scene = held(photograph(L_KITCHEN, 1), 3)
    views = [replace(v, orientation=1) for v in scene.views]
    assert "ROOM_DOUBTFUL" in codes(build_geometry(replace(scene, views=views)))


# ── It does not make things up (AC-E5) ────────────────────────────────────────


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("blank", [0, 1, 2, 3])
def test_a_wall_without_points_is_a_warning(blank: int, seed: int) -> None:
    room = replace(RECT, blank_walls=(blank,))
    geometry = build_geometry(photograph(room, seed))
    weak = [w for w in geometry.walls if w.support < 0.2]
    assert len(geometry.walls) == 4 and len(weak) == 1
    unseen = {c.id for c in geometry.corners if not c.seen}
    assert unseen == {weak[0].from_, weak[0].to}
    assert {"WALL_WEAK", "CORNER_NOT_SEEN", "ROOM_NOT_CLOSED"} <= codes(geometry)
    named = {i for w in geometry.warnings if w.code == "WALL_WEAK" for i in w.ids}
    assert named == {weak[0].id}
    seen_sigma = max(c.sigma for c in geometry.corners if c.seen)
    assert all(c.sigma > 2 * seen_sigma for c in geometry.corners if not c.seen)


def test_a_ceiling_nobody_saw_is_a_warning() -> None:
    geometry = build_geometry(photograph(replace(L_KITCHEN, blank_ceiling=True), 1))
    assert geometry.ceiling is None
    assert "CEILING_NOT_SEEN" in codes(geometry)
    assert match(geometry, L_KITCHEN).errors.max() < 50


def test_a_floor_nobody_saw_fails() -> None:
    with pytest.raises(ScanError) as caught:
        build_geometry(photograph(replace(RECT, blank_floor=True), 1))
    assert caught.value.code == "FLOOR_NOT_SEEN"


def test_too_few_points_fails() -> None:
    with pytest.raises(ScanError) as caught:
        build_geometry(photograph(replace(RECT, per_m2=3), 1))
    assert caught.value.code == "FEW_POINTS"


def test_few_points_is_a_warning_before_it_is_a_failure() -> None:
    geometry = build_geometry(photograph(replace(RECT, per_m2=25), 1))
    assert "FEW_POINTS" in codes(geometry)
    assert match(geometry, RECT).errors.max() < 100


def test_noise_without_a_room_fails_with_a_code() -> None:
    scene = photograph(RECT, 1)
    cloud = np.random.default_rng(0).normal(0, 2, scene.points.shape)
    with pytest.raises(ScanError):
        build_geometry(replace(scene, points=cloud))


def test_nothing_at_all_fails_with_a_code() -> None:
    empty = Scene([], np.zeros((0, 3)), np.zeros((0, 2), dtype=np.int64), ("x", "1"))
    with pytest.raises(ScanError) as caught:
        build_geometry(empty)
    assert caught.value.code == "FEW_POINTS"


def test_photos_left_out_are_counted() -> None:
    geometry = build_geometry(photograph(RECT, 1), photos_sent=75)
    warning = next(w for w in geometry.warnings if w.code == "PHOTOS_NOT_PLACED")
    assert "15" in warning.message


# ── An outline that closed well can be wrong (AC-E5) ──────────────────────────


@pytest.mark.parametrize(
    "case",
    [
        ("U", "window", 1),
        ("U", "mixed", 2),
        ("U", "mirror", 2),
        ("rect", "mirror", 0),
        ("rect", "mirror+mixed", 1),
        ("L", "mirror+mixed", 2),
    ],
    ids=str,
)
def test_a_wrong_room_does_not_look_like_a_good_one(case: tuple[str, str, int]) -> None:
    """These came out wrong and without a warning. `many_rooms.py` measures it over hundreds."""
    assert judge(case)[1] != "wrong"


def test_what_is_seen_in_a_mirror_does_not_bend_the_outline() -> None:
    assert judge(("U", "mirror", 3))[1] == "good+"


@pytest.mark.parametrize("width", [1000, 2600])
def test_a_mirror_does_not_make_the_room_bigger(width: float) -> None:
    room = replace(RECT, mirrors=[TrueOpening(0, 700, width, 600, 1400)], around=True)
    geometry = build_geometry(photograph(room, 1))
    assert match(geometry, room).errors.max() < 0.01 * longest_wall(room)
    [doubt] = [w for w in geometry.warnings if w.code == "ROOM_DOUBTFUL"]
    assert "espejo" in doubt.message and "ventana" in doubt.message


SQUARE = [(0.0, 0.0), (0.0, 2.0), (2.0, 2.0), (2.0, 0.0)]


def outline(corners: list[tuple[float, float]]) -> list[Side]:
    ends = corners[1:] + corners[:1]
    return [
        Side(wall(a, b), np.array(a), np.array(b), 1.0) for a, b in zip(corners, ends, strict=True)
    ]


def wall(a: tuple[float, float], b: tuple[float, float]) -> Line:
    start, end = np.array(a), np.array(b)
    long = float(np.linalg.norm(end - start))
    return Line(start, (end - start) / long, 0.01, 0.0, long)


def along(corners: list[tuple[float, float]]) -> Floats:
    pairs = zip(corners, corners[1:] + corners[:1], strict=True)
    return np.vstack([np.linspace(a, b, 100) for a, b in pairs])


STANDING = np.array([[0.5, 0.5, 0.8], [0.5, 1.5, 0.8], [1.5, 1.5, 0.8], [1.5, 0.5, 0.8]])


def test_a_good_outline_has_no_doubts() -> None:
    sides = outline(SQUARE)
    found = doubts(sides, [s.line for s in sides], along(SQUARE), STANDING)
    assert found.reasons(1.6) == []


@pytest.mark.parametrize("what", ["outside", "unused", "gap", "far"])
def test_each_doubt(what: str) -> None:
    corners, cameras = SQUARE, STANDING
    if what == "far":
        corners = [(0.0, 0.0), (0.0, 4.0), (2.0, 4.0), (2.0, 0.0)]
    if what == "outside":
        cameras = np.vstack([STANDING, [[3.0, 1.0, 0.8]]])
    sides, walls = outline(corners), along(corners)
    lines = [s.line for s in sides]
    if what == "unused":
        lines.append(wall((1.0, 0.2), (1.0, 1.5)))
    if what == "gap":
        walls = walls[~((walls[:, 0] == 0) & (abs(walls[:, 1] - 1) < 0.4))]
    says = {"outside": "fuera", "unused": "sin usar", "gap": "no se vio muro", "far": "acercó"}
    [reason] = doubts(sides, lines, walls, cameras).reasons(1.6)
    assert says[what] in reason


def test_a_corner_with_nothing_around_was_not_seen() -> None:
    one, two = outline(SQUARE)[:2]
    for plan in (np.zeros((0, 2)), np.array([[0.0, 1.9]] * 5)):
        assert not _seen_corner(np.array([0.0, 2.0]), one, two, plan)


# ── Key photos (AC-E6) ────────────────────────────────────────────────────────


@pytest.mark.parametrize("seed", SEEDS)
def test_key_photos_show_every_wall_and_box(seed: int) -> None:
    geometry = build_geometry(photograph(L_KITCHEN, seed))
    keys = [p for p in geometry.photos if p.key]
    assert 8 <= len(keys) <= 12
    shown = {i for p in keys for i in p.sees}
    assert {w.id for w in geometry.walls} | {b.id for b in geometry.boxes} <= shown


def test_photos_say_what_they_see() -> None:
    geometry = build_geometry(photograph(L_KITCHEN, 1))
    assert len(geometry.photos) == 60
    for box in geometry.boxes:
        assert box.photos == [p.id for p in geometry.photos if box.id in p.sees]
        assert box.photos
