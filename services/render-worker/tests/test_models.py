"""A model that names a material as one of ours wears ours. It needs Blender, and not a picture."""

from typing import Any

import pytest

bpy = pytest.importorskip("bpy")

from render_worker.scene import OURS, wear_ours  # noqa: E402


@pytest.fixture
def cube() -> Any:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ours = bpy.data.materials.new("acero-inox-304")
    ours[OURS] = True
    bpy.data.materials.new("madera")
    bpy.ops.mesh.primitive_cube_add()
    return bpy.context.object


@pytest.mark.parametrize(
    ("own", "worn"),
    [
        ("acero-inox-304", "acero-inox-304"),  # Blender calls it acero-inox-304.001
        ("madera", "madera.001"),  # there is one with that name, but it is not ours
        ("vidrio-horno", "vidrio-horno"),
    ],
)
def test_wears_ours_only_when_it_is_ours(cube: Any, own: str, worn: str) -> None:
    cube.data.materials.append(bpy.data.materials.new(own))
    wear_ours(cube)
    assert cube.material_slots[0].material.name == worn


def test_an_empty_slot_stays_empty(cube: Any) -> None:
    cube.data.materials.append(None)
    wear_ours(cube)
    assert cube.material_slots[0].material is None
