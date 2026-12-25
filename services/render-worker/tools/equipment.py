"""Kitchen equipment drawn by us from a few outer sizes, in two versions with the same shape.

    cd services/render-worker
    uv run --no-sync python tools/equipment.py <folder>
    uv run --no-sync python tools/equipment.py <folder> --only cocina --size 1200 900 850

It leaves `<name>.glb` for the photo and `<name>-liviano.glb` for the screen. How it is made and how
to add another type: `tools/README.md`. No brand and no copied design.

Blender axes: x right, -y the front, z up, the origin on the floor in the middle. Millimetres go in
and metres come out. The materials have the names of ours, and the worker dresses them as such.
"""

from __future__ import annotations

import argparse
import math
from collections.abc import Callable, Sequence
from functools import partial
from pathlib import Path
from typing import Any

import bpy
from mathutils import Vector

STEEL, DARK, IRON, RUBBER = "acero-inox-304", "acero-negro", "fierro-fundido", "goma-negra"
Point = tuple[float, float, float]
# True while the version for the screen is drawn: no round edges, and no tiny parts.
light = False
PLAIN = {
    STEEL: ((0.6, 0.6, 0.6), 1, 0.25),
    DARK: ((0.03, 0.03, 0.03), 1, 0.35),
    IRON: ((0.02, 0.02, 0.02), 0.2, 0.6),
    RUBBER: ((0.015, 0.015, 0.015), 0, 0.7),
    "negro-brillante": ((0.006, 0.006, 0.007), 0, 0.06),
    "bronce": ((0.45, 0.3, 0.12), 1, 0.35),
    "interior": ((0.42, 0.42, 0.42), 1, 0.4),
}


def material(name: str) -> Any:
    made = bpy.data.materials.get(name)
    if made:
        return made
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    into = made.node_tree.nodes["Principled BSDF"].inputs
    if name == "vidrio-horno":
        into["Base Color"].default_value = (0.45, 0.45, 0.46, 1)
        into["Roughness"].default_value = 0.0
        into["Transmission Weight"].default_value = 1
        return made
    if name.startswith("luz-"):
        glow = {"luz-calida": (1, 0.72, 0.4, 1), "luz-pantalla": (0.75, 0.88, 1, 1)}[name]
        into["Base Color"].default_value = (0, 0, 0, 1)
        into["Emission Color"].default_value = glow
        into["Emission Strength"].default_value = 12 if name == "luz-calida" else 1.6
        return made
    color, metal, rough = PLAIN[name]
    into["Base Color"].default_value = (*color, 1)
    into["Metallic"].default_value = metal
    into["Roughness"].default_value = rough
    return made


def finish(thing: Any, look: str, round_mm: float, steps: int = 2, flat_faces: bool = False) -> Any:
    thing.data.materials.append(material(look))
    for face in thing.data.polygons:
        face.use_smooth = not flat_faces
    if light and not flat_faces:
        bpy.ops.object.select_all(action="DESELECT")
        thing.select_set(True)
        bpy.context.view_layer.objects.active = thing
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    elif round_mm and not light:
        soft = thing.modifiers.new("soft", "BEVEL")
        soft.width = round_mm / 1000
        soft.segments = steps
        soft.limit_method = "ANGLE"
        soft.angle_limit = math.radians(40)
        flat = thing.modifiers.new("flat", "WEIGHTED_NORMAL")
        flat.keep_sharp = True
    return thing


def box(
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    look: str = STEEL,
    soft: float = 1.5,
) -> Any:
    """Millimetres. `y0` is the front one."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    made = bpy.context.object
    made.scale = [abs(b - a) / 1000 for a, b in ((x0, x1), (y0, y1), (z0, z1))]
    made.location = [(a + b) / 2000 for a, b in ((x0, x1), (y0, y1), (z0, z1))]
    bpy.ops.object.transform_apply(location=True, scale=True, rotation=False)
    least = min(soft, abs(x1 - x0) / 3, abs(y1 - y0) / 3, abs(z1 - z0) / 3)
    return finish(made, look, least, flat_faces=light or not soft)


def drum(
    at: Point,
    r: float,
    long: float,
    axis: str = "z",
    look: str = STEEL,
    soft: float = 1.0,
    top: float | None = None,
    sides: int = 48,
) -> Any:
    """A cylinder that starts at `at` and goes `long` along the axis. `top`: its other radius."""
    if light:
        sides = 16 if r > 30 else 8
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides,
        radius1=r / 1000,
        radius2=(r if top is None else top) / 1000,
        depth=abs(long) / 1000,
    )
    made = bpy.context.object
    towards = {"x": Vector((1, 0, 0)), "y": Vector((0, 1, 0)), "z": Vector((0, 0, 1))}[axis]
    towards = towards * (1 if long > 0 else -1)
    made.rotation_euler = towards.to_track_quat("Z", "Y").to_euler()
    made.location = Vector(at) / 1000 + towards * abs(long) / 2000
    return finish(made, look, soft)


def ring(at: Point, r: float, thick: float, axis: str = "z", look: str = STEEL) -> Any:
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r / 1000,
        minor_radius=thick / 1000,
        major_segments=16 if light else 48,
        minor_segments=4 if light else 10,
        location=Vector(at) / 1000,
        rotation=(0 if axis == "z" else math.pi / 2, 0, 0),
    )
    return finish(bpy.context.object, look, 0)


def rod(points: Sequence[Point], r: float, look: str = STEEL, turn: float = 0.0) -> Any:
    """A bent bar through the points, with round corners of radius `turn`."""
    path = [Vector(p) / 1000 for p in points]
    smooth = [path[0]]
    for before, here, after in zip(path, path[1:], path[2:], strict=False):
        a = here + (before - here).normalized() * turn / 1000
        b = here + (after - here).normalized() * turn / 1000
        smooth += [a.lerp(here, t).lerp(here.lerp(b, t), t) for t in (k / 6 for k in range(7))]
    smooth.append(path[-1])
    curve = bpy.data.curves.new("rod", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = r / 1000
    curve.bevel_resolution = 1 if light else 5
    curve.use_fill_caps = True
    line = curve.splines.new("POLY")
    line.points.add(len(smooth) - 1)
    for point, at in zip(line.points, smooth, strict=True):
        point.co = (*at, 1)
    made = bpy.data.objects.new("rod", curve)
    bpy.context.collection.objects.link(made)
    bpy.ops.object.select_all(action="DESELECT")
    made.select_set(True)
    bpy.context.view_layer.objects.active = made
    bpy.ops.object.convert(target="MESH")
    return finish(bpy.context.object, look, 0)


def words(text: str, x: float, y: float, z: float, high: float, look: str = "luz-pantalla") -> Any:
    bpy.ops.object.text_add(location=(x / 1000, y / 1000, z / 1000), rotation=(math.pi / 2, 0, 0))
    made = bpy.context.object
    made.data.body = text
    made.data.size = high / 1000
    made.data.resolution_u = 1 if light else 12
    made.data.align_x = "CENTER"
    bpy.ops.object.convert(target="MESH")
    return finish(bpy.context.object, look, 0)


def frame(
    x0: float,
    x1: float,
    y0: float,
    y1: float,
    z0: float,
    z1: float,
    wide: float,
    look: str = STEEL,
    soft: float = 2.0,
) -> None:
    """Four bars around a hole, seen from the front."""
    box(x0, x0 + wide, y0, y1, z0, z1, look, soft)
    box(x1 - wide, x1, y0, y1, z0, z1, look, soft)
    box(x0 + wide - 0.5, x1 - wide + 0.5, y0, y1, z0, z0 + wide, look, soft)
    box(x0 + wide - 0.5, x1 - wide + 0.5, y0, y1, z1 - wide, z1, look, soft)


def bolt(x: float, y: float, z: float, look: str = STEEL) -> None:
    if not light:
        drum((x, y, z), 5, -2.5, "y", look, 0.8, sides=24)


def bolt_side(x: float, y: float, z: float, way: float) -> None:
    if not light:
        drum((x, y, z), 5, 2.5 * way, "x", STEEL, 0.8, sides=24)


def shell(
    x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, thick: float, look: str
) -> None:
    """A box open at the front."""
    box(x0, x0 + thick, y0, y1, z0, z1, look, 1)
    box(x1 - thick, x1, y0, y1, z0, z1, look, 1)
    box(x0, x1, y0, y1, z0, z0 + thick, look, 1)
    box(x0, x1, y0, y1, z1 - thick, z1, look, 1)
    box(x0, x1, y1 - thick, y1, z0, z1, look, 1)


def pan(
    x: float, z: float, y0: float, y1: float, wide: float, deep: float = 40, look: str = STEEL
) -> None:
    """A GN pan: a lip around and a tray that hangs from it."""
    a, b = x - wide / 2, x + wide / 2
    frame_parts = (
        (a, a + 12, y0, y1),
        (b - 12, b, y0, y1),
        (a, b, y0, y0 + 12),
        (a, b, y1 - 12, y1),
    )
    for p in frame_parts:
        box(*p, z, z + 2, look, 0.6)
    shell_z = z - deep
    box(a + 10, a + 12, y0 + 10, y1 - 10, shell_z, z, look, 0.5)
    box(b - 12, b - 10, y0 + 10, y1 - 10, shell_z, z, look, 0.5)
    box(a + 10, b - 10, y0 + 10, y0 + 12, shell_z, z, look, 0.5)
    box(a + 10, b - 10, y1 - 12, y1 - 10, shell_z, z, look, 0.5)
    box(a + 10, b - 10, y0 + 10, y1 - 10, shell_z, shell_z + 2, look, 0.5)


def at_least(**sizes: tuple[int, int]) -> None:
    for name, (given, least) in sizes.items():
        if given < least:
            raise ValueError(f"{name}: {given} mm, and this drawing needs {least}")


def oven(wide: int = 850, deep: int = 775, high: int = 1014, stand: int = 700) -> None:
    """Combi oven of trays, on an open stand."""
    # The marks of a loop may fall on half a millimetre.
    x: float
    z: float
    at_least(wide=(wide, 750), deep=(deep, 600), high=(high, 750), stand=(stand, 300))
    front, back, base, top = -deep // 2, deep // 2, stand, stand + high
    left, right = -wide // 2, wide // 2
    # The panel keeps its width: what changes is the door.
    panel = right - 220
    behind = back - 62
    # The stand: square legs with feet, rails and a few trays.
    for x in (left + 20, right - 60):
        for y in (front + 42, behind):
            box(x, x + 40, y, y + 40, 60, base - 4, STEEL, 3)
            drum((x + 20, y + 20, 62), 13, -42, look=STEEL)
            drum((x + 20, y + 20, 20), 24, -20, look=RUBBER, soft=3)
    for z in (150, base - 44):
        for y in (front + 42, behind):
            box(left + 59, right - 59, y + 5, y + 35, z, z + 40, STEEL, 3)
        for x in (left + 25, right - 55):
            box(x, x + 30, front + 81, behind + 1, z, z + 40, STEEL, 3)
    columns = (left + 125, right - 405)
    for x0 in columns:
        for z in range(230, base - 60, 65):
            for x in (x0, x0 + 276):
                box(x, x + 4, front + 57, back - 57, z, z + 22, STEEL, 0.8)
                box(x, x + 12, front + 57, back - 57, z, z + 2, STEEL, 0.5)
        for x in (x0 - 3, x0 + 280):
            for y in (front + 87, back - 97):
                box(x, x + 4, y, y + 22, 190, base - 44, STEEL, 0.8)
    for column, z in ((0, 297), (0, 492), (1, 362), (1, 557)):
        if z < base - 60:
            pan(columns[column] + 140, z + 4, front + 67, back - 87, 262, 40)
    # The body, with the hollow of the chamber: lights, side racks and food trays inside.
    door_right = panel - 12
    middle_z = base + 0.47 * high
    box(panel - 8, right, front + 40, back, base + 14, top, STEEL, 5)
    box(left, left + 45, front + 40, back, base + 14, top, STEEL, 5)
    box(left, right, front + 40, back, top - 70, top, STEEL, 5)
    box(left, right, front + 40, back, base + 14, base + 95, STEEL, 5)
    box(left, right, back - 60, back, base + 14, top, STEEL, 5)
    shell(left + 44, panel - 7, front + 42, back - 59, base + 94, top - 69, 4, "interior")
    for z in range(int(base) + 150, int(top) - 120, 68):
        for x in (left + 62, panel - 27):
            rod([(x, front + 80, z), (x, back - 110, z)], 3)
    for z in range(int(base) + 218, int(top) - 180, 204):
        pan((left + panel) / 2, z + 6, front + 80, back - 120, panel - left - 130, 45)
    drum(((left + panel) / 2, back - 68, middle_z), 150, -6, "y", "interior")
    for k in range(5):
        ring(((left + panel) / 2, back - 76, middle_z), 40 + k * 25, 1.6, "y")
    box(left + 60, left + 66, front + 90, front + 110, base + 150, top - 130, "luz-calida", 1)
    # The door: a steel frame, a black edge printed on the glass, the seal and the hinges.
    d0, d1 = front - 8, front + 34
    frame(left + 4, door_right, d0 + 6, d1, base + 62, top - 6, 46, STEEL, 5)
    box(left + 40, door_right - 40, d0 + 7, d1, top - 84, top - 48, STEEL, 2)
    frame(
        left + 44,
        door_right - 40,
        d0 + 9,
        d0 + 13,
        base + 102,
        top - 80,
        46,
        "negro-brillante",
        0.6,
    )
    box(left + 46, door_right - 42, d0 + 14, d0 + 18, base + 104, top - 82, "vidrio-horno", 0)
    frame(left + 40, door_right - 36, d1, d1 + 8, base + 98, top - 76, 14, RUBBER, 3)
    for z in (base + 90, top - 110):
        drum((left + 10, d0 + 2, z), 9, 44, look=STEEL, soft=2)
    # The handle: a round bar on two arms, at the side of the panel.
    x = door_right - 24
    for z in (middle_z - 150, middle_z + 170):
        drum((x, d0 + 8, z), 11, -46, "y", DARK, 2)
    rod([(x, d0 - 46, middle_z - 190), (x, d0 - 46, middle_z + 210)], 14, STEEL)
    for z, way in ((middle_z - 190, -6), (middle_z + 210, 6)):
        drum((x, d0 - 46, z), 14.5, way, look=DARK, soft=2)
    # The drip channel under the door.
    box(left + 4, door_right, front - 4, front + 40, base + 30, base + 54, STEEL, 4)
    # The panel: a black glass with the display, a dial and the vents.
    p0, p1, face = panel - 6, right - 2, front + 6
    box(p0, p1, face, front + 42, base + 30, top - 6, STEEL, 4)
    middle = (p0 + p1) / 2
    # A low oven has room for one row of buttons, and the dial goes under it.
    rows = 3 if high >= 940 else 1
    dial = base + min(420, high - 350 - 50 * rows)
    low = min(base + 330, dial - 45)
    box(p0 + 14, p1 - 14, face - 3, face + 2, low, top - 62, "negro-brillante", 1.5)
    words("180°", middle, face - 3.6, top - 170, 58)
    words("00:25", middle, face - 3.6, top - 225, 34)
    words("65 %", middle, face - 3.6, top - 268, 24)
    for row in range(rows):
        for col in range(3):
            a = middle - 72 + col * 50
            z = top - 340 - row * 50
            frame(a, a + 42, face - 3.6, face - 3, z, z + 42, 1.2, "luz-pantalla", 0)
    ring((middle, face - 3, dial), 40, 2.4, "y", "luz-pantalla")
    drum((middle, face - 2, dial), 34, -24, "y", STEEL, 3)
    drum((middle, face - 26, dial), 27, -1.5, "y", DARK, 0.5)
    box(middle - 18, middle + 18, face - 5, face, base + 262, base + 298, "negro-brillante", 3)
    box(middle - 1.5, middle + 1.5, face - 5.6, face - 5, base + 276, base + 290, "luz-pantalla", 0)
    for z in range(int(base) + 90, int(base) + 230, 14):
        box(p0 + 34, p1 - 34, face - 1.2, face + 1, z, z + 6, "negro-brillante", 0.5)
        box(p0 + 32, p1 - 32, face - 4, face + 1, z + 5.5, z + 8, STEEL, 0.8)
    for x in (p0 + 12, p1 - 12):
        for z in (base + 76, top - 52):
            bolt(x, face, z)
    # Sides and top: slots, a seam and the way out of the steam.
    for side, way in ((right, 1), (left, -1)):
        for row in range(0 if light else 9):
            z = base + 110 + row * 18
            for y in (60, 170):
                box(side - 1, side + 1.2 * way, y, y + 90, z, z + 6, "negro-brillante", 0.4)
        for y in (front + 70, back - 40):
            for z in (base + 60, top - 40):
                bolt_side(side, y, z, way)
    for x, r in ((left + 175, 32), (left + 305, 25)):
        drum((x, back - 157, top - 2), r, 62)
        ring((x, back - 157, top + 60), r, 2.5)
    for x in (left + 30, right - 30):
        for y in (front + 80, back - 40):
            drum((x, y, base + 16), 20, -18, look=RUBBER, soft=3)


def cooker(wide: int = 800, deep: int = 900, high: int = 850) -> None:
    """Open burners on an oven: two for every 400 of width."""
    # The marks of a loop may fall on half a millimetre.
    x: float
    y: float
    y0: float
    y1: float
    at_least(wide=(wide, 400), deep=(deep, 700), high=(high, 800))
    left, right, front, back = -wide // 2, wide // 2, -deep // 2, deep // 2
    pairs = max(1, round(wide / 400))
    module = wide / pairs
    middles = [left + module * (k + 0.5) for k in range(pairs)]
    z = high - 50
    near, far = front + 0.261 * deep, back - 0.317 * deep
    between = (near + far) / 2
    bar_z, tap_z = z - 220, z - 88
    for x in (left + 50, right - 50):
        for y in (front + 80, back - 60):
            drum((x, y, 45), 24, 110, look=STEEL, soft=2)
            drum((x, y, 0), 29, 46, look=STEEL, soft=5, top=25)
    # The body and the oven door.
    box(left, right, front + 60, back, 150, z - 160, STEEL, 3)
    box(left, right, front + 95, back, z - 160, z - 28, STEEL, 3)
    box(left + 8, right - 8, front + 52, front + 66, 158, 200, STEEL, 3)
    for x in range(left + 55, right - 60, 30):
        box(x, x + 20, front + 51, front + 54, 172, 178, "negro-brillante", 0.5)
    box(left + 8, right - 8, front + 18, front + 58, 208, z - 168, STEEL, 7)
    box(left + 14, right - 14, front + 57, front + 62, 212, z - 172, RUBBER, 1)
    frame(left + 138, right - 138, front + 16.6, front + 19, 288, z - 280, 5, STEEL, 1)
    box(left + 142, right - 142, front + 15.8, front + 19, 292, z - 284, STEEL, 1.2)
    for x in (left + 100, right - 100):
        drum((x, front + 20, bar_z), 10, -44, "y", STEEL, 2)
        ring((x, front + 17.5, bar_z), 11, 2, "y")
    rod([(left + 55, front - 24, bar_z), (right - 55, front - 24, bar_z)], 14, STEEL)
    for x, way in ((left + 55, -5), (right - 55, 5)):
        drum((x, front - 24, bar_z), 14.5, way, "x", DARK, 2)
    # The panel of the taps, a gutter under it and the rail in front.
    box(left, right, front + 30, front + 100, z - 152, z - 20, STEEL, 6)
    taps = 2 * pairs + 1
    for k in range(taps):
        x = left + 100 + k * (wide - 200) / (taps - 1)
        face = front + 30
        drum((x, face, tap_z), 37, -3, "y", STEEL, 1)
        drum((x, face - 3, tap_z), 29, -9, "y", DARK, 2, top=27)
        drum((x, face - 12, tap_z), 25, -24, "y", DARK, 4, top=21)
        box(x - 4, x + 4, face - 41, face - 12, tap_z - 23, tap_z + 23, DARK, 2)
        mark = "luz-pantalla" if k == pairs else STEEL
        box(x - 1, x + 1, face - 41.6, face - 41, tap_z + 4, tap_z + 21, mark, 0)
        for turn in range(0 if light else 5):
            a = math.radians(200 - turn * 55)
            drum(
                (x + 46 * math.cos(a), face, tap_z + 46 * math.sin(a)),
                2,
                -0.8,
                "y",
                DARK,
                0,
                sides=12,
            )
    # The top: a raised edge and two pressed wells, that hold what falls.
    box(left, right, front, back, z - 24, z, STEEL, 9)
    ribs = [(left + module * k - 10, left + module * k + 10) for k in range(1, pairs)]
    for x0, x1 in ((left, left + 20), (right - 20, right), *ribs):
        box(x0, x1, front + 60, back - 95, z - 4, z + 22, STEEL, 5)
    for y0, y1 in ((front + 40, front + 62), (back - 100, back - 80)):
        box(left, right, y0, y1, z - 4, z + 22, STEEL, 5)
    for x in middles:
        for y, big in ((near, 1.0), (far, 1.2)):
            drum((x, y, z - 2), 118 * big, 7, look=STEEL, soft=3, top=104 * big)
            drum((x, y, z + 4), 40 * big, 14, look=IRON, soft=2)
            drum((x, y, z + 18), 46 * big, 13, look="bronce", soft=2, top=43 * big)
            for k in range(0 if light else 28):
                a = math.tau * k / 28
                p = (x + 44.5 * big * math.cos(a), y + 44.5 * big * math.sin(a), z + 20)
                drum(p, 2.2, 7, look=IRON, soft=0, sides=8)
            drum((x, y, z + 31), 39 * big, 7, look=IRON, soft=3, top=33 * big)
            drum((x + 66 * big, y + 20, z + 2), 4, 26, look=STEEL, soft=1, sides=16)
    # Cast iron grates, one for each pair: a frame and fingers that point to the flame.
    g0, g1 = z + 30, high
    half = module / 2 - 16
    for x in middles:
        a, b, c, d = x - half, x + half, front + 68, back - 106
        for bar in ((a, a + 15, c, d), (b - 15, b, c, d), (a, b, c, c + 15), (a, b, d - 15, d)):
            box(*bar, g0, g1, IRON, 5)
        box(a, b, between - 8, between + 8, g0, g1, IRON, 5)
        for y in (near, far):
            for x0, x1 in ((a + 8, x - 42), (x + 42, b - 8)):
                box(x0, x1, y - 6, y + 6, g0 + 2, g1, IRON, 4)
            low = c + 8 if y == near else between
            most = between if y == near else d - 8
            for y0, y1 in ((low, y - 42), (y + 42, most)):
                box(x - 6, x + 6, y0, y1, g0 + 2, g1, IRON, 4)
        for fx in (a + 7, b - 7):
            for fy in (c + 7, d - 7):
                drum((fx, fy, z + 16), 9, 16, look=IRON, soft=2)
    # The way out of the smoke, at the back.
    box(left, right, back - 78, back, z - 4, high + 90, STEEL, 6)
    for a in range(left + 70, right - 230, 230):
        box(a, a + 200, back - 62, back - 18, high + 88, high + 91.5, "negro-brillante", 1)
        for slot in range(0 if light else 8):
            q = a + 14 + slot * 24
            box(q, q + 4, back - 64, back - 16, high + 88, high + 94, STEEL, 1)
    for side, way in ((right, 1), (left, -1)):
        for y in (front + 130, back - 40):
            for at in (190, z - 200):
                bolt_side(side, y, at, way)


def gn() -> None:
    pan(0, 100, -265, 265, 325, 98)


def stack() -> None:
    for k in range(5):
        pan(k % 2 * 3, 65 + k * 14, -265, 265, 325, 63)


def export(draw: Callable[[], None], out: Path, *, for_screen: bool = False) -> int:
    global light
    light = for_screen
    bpy.ops.wm.read_factory_settings(use_empty=True)
    draw()
    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    whole = bpy.context.object
    mesh = whole.data
    # The lines of the steel lie flat: one turn of the uv is 0.9 m, as in the rest of the kitchen.
    uv = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    for face in mesh.polygons:
        n = [abs(v) for v in face.normal]
        across, up = ((1, 2), (0, 2), (0, 1))[n.index(max(n))]
        for loop in face.loop_indices:
            at = mesh.vertices[mesh.loops[loop].vertex_index].co
            uv.data[loop].uv = (at[across] / 0.9, at[up] / 0.9)
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_yup=True)
    return count


EQUIPMENT = {"horno": oven, "cocina": cooker, "gn": gn, "gn-apiladas": stack}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.partition("\n")[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("--only", choices=EQUIPMENT)
    parser.add_argument("--size", type=int, nargs="+", help="wide deep high, and what follows, mm")
    args = parser.parse_args()
    if args.size and not args.only:
        parser.error("--size needs --only")
    args.folder.mkdir(parents=True, exist_ok=True)
    for name, draw in EQUIPMENT.items():
        if args.only not in (None, name):
            continue
        sized = partial(draw, *(args.size or ()))
        whole = export(sized, args.folder / f"{name}.glb")
        screen = export(sized, args.folder / f"{name}-liviano.glb", for_screen=True)
        print(name, "photo", whole, "screen", screen, "triangles")


if __name__ == "__main__":
    main()
