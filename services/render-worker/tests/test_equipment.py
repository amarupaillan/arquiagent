"""The equipment we draw keeps the sizes it is asked for. It needs Blender, and not a picture."""

import sys
from collections.abc import Callable
from functools import partial
from pathlib import Path

import pytest

bpy = pytest.importorskip("bpy")
sys.path.insert(0, str(Path(__file__).parents[1] / "tools"))

import equipment  # noqa: E402

# What an iPad can hold of a single piece, among the tens of a kitchen.
MOST_ON_SCREEN = 8000


def drawn(
    draw: Callable[[], None], out: Path, *, for_screen: bool
) -> tuple[int, list[tuple[float, float]]]:
    """Triangles, and the least and the most of x, y (up) and z of the file, mm."""
    count = equipment.export(draw, out, for_screen=for_screen)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(out))
    points = [
        thing.matrix_world @ vertex.co
        for thing in bpy.context.scene.objects
        if thing.type == "MESH"
        for vertex in thing.data.vertices
    ]
    ends = [(min(p[i] for p in points) * 1000, max(p[i] for p in points) * 1000) for i in range(3)]
    return count, ends


@pytest.mark.parametrize(
    ("draw", "size"),
    [
        (equipment.oven, (850, 775, 1014, 700)),
        (equipment.oven, (850, 775, 754, 850)),
        (equipment.cooker, (400, 700, 850)),
        (equipment.cooker, (800, 900, 850)),
        (equipment.cooker, (1200, 900, 850)),
    ],
)
def test_both_versions_have_the_size_asked_for(
    draw: Callable[..., None], size: tuple[int, ...], tmp_path: Path
) -> None:
    sized = partial(draw, *size)
    light, small = drawn(sized, tmp_path / "light.glb", for_screen=True)
    whole, big = drawn(sized, tmp_path / "whole.glb", for_screen=False)
    assert light <= MOST_ON_SCREEN < whole
    for one, other in zip(small, big, strict=True):
        assert one == pytest.approx(other, abs=5)
    (left, right), (_, back), (floor, _) = big
    # The heads of the bolts stand out a couple of millimetres.
    assert right - left == pytest.approx(size[0], abs=6)
    assert back == pytest.approx(size[1] / 2, abs=3)
    assert floor == pytest.approx(0, abs=1)


def test_what_does_not_fit_is_said() -> None:
    with pytest.raises(ValueError, match="wide: 300"):
        equipment.cooker(300)
