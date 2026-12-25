import copy
import subprocess
from pathlib import Path
from typing import Any

import pytest
from test_bundle import changed, pack

from render_worker.bundle import BadBundle, read_bundle
from render_worker.film import join_frames
from render_worker.walk import frames_of, look_at


def point(at: float, x: float, z: float = 0, lens: float = 24) -> dict[str, Any]:
    return {"at": at, "position": [x, 1.6, z], "target": [x, 1, z - 3], "lens": lens}


WALK: dict[str, Any] = {"fps": 10, "points": [point(0, 0), point(1, 1), point(3, 5, lens=35)]}


def test_it_goes_through_every_point_at_its_second() -> None:
    assert frames_of(WALK) == 31
    for one in WALK["points"]:
        seen = look_at(WALK, round(one["at"] * 10))
        assert seen.position == pytest.approx(one["position"])
        assert seen.target == pytest.approx(one["target"])
        assert seen.lens == pytest.approx(one["lens"])


def test_it_never_jumps_nor_turns_back_and_starts_and_ends_slowly() -> None:
    x = [look_at(WALK, i).position[0] for i in range(31)]
    steps = [b - a for a, b in zip(x, x[1:], strict=False)]
    assert min(steps) >= 0
    assert max(steps) < 0.4
    assert steps[0] < 0.05 and steps[-1] < 0.05


def test_it_does_not_pass_where_no_point_passes() -> None:
    """A smooth line that swings wide goes through the walls."""
    walk = {"fps": 10, "points": [point(0, 0), point(1, 4), point(1.5, 4, 3), point(4, 4, 3.1)]}
    for i in range(frames_of(walk)):
        x, _, z = look_at(walk, i).position
        assert -1e-9 <= x <= 4 + 1e-9
        assert -1e-9 <= z <= 3.1 + 1e-9


def broken(**more: Any) -> dict[str, Any]:
    return {**copy.deepcopy(WALK), **more}


@pytest.mark.parametrize(
    "walk",
    [
        None,
        {},
        broken(fps=0),
        broken(fps=61),
        broken(fps=24.5),
        broken(points=[]),
        broken(points=[point(0, 0)]),
        broken(points=[point(1, 0), point(2, 0)]),
        broken(points=[point(0, 0), point(0, 1)]),
        broken(points=[point(0, 0), point(121, 1)]),
        broken(points=[point(0, 0), point(1, float("nan"))]),
        broken(points=[point(0, 0), point(1, 1, lens=2)]),
        broken(points=[point(i / 10, 0) for i in range(101)]),
    ],
)
def test_a_walk_that_makes_no_sense_is_turned_down(walk: Any) -> None:
    with pytest.raises(BadBundle):
        read_bundle(pack(changed(walk=walk)))


def test_a_good_walk_comes_in() -> None:
    assert read_bundle(pack(changed(walk=WALK))).settings["walk"] == WALK


def test_a_missing_frame_is_not_hidden(tmp_path: Path) -> None:
    for name in ("00000.jpg", "00002.jpg"):
        (tmp_path / name).write_bytes(b"")
    with pytest.raises(ValueError, match="missing"):
        join_frames(tmp_path, tmp_path / "out.mp4", 10)


def test_the_frames_become_a_video(tmp_path: Path) -> None:
    make = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=65x49:r=10:d=1"]
    subprocess.run([*make, "-start_number", "0", str(tmp_path / "%05d.jpg")], check=True)
    out = tmp_path / "out.mp4"
    join_frames(tmp_path, out, 10)
    ask = ["ffprobe", "-v", "error", "-count_frames", "-show_entries"]
    told = subprocess.run(
        [*ask, "stream=width,height,pix_fmt,nb_read_frames", "-of", "csv=p=0", str(out)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    assert told == "64,48,yuv420p,10"
