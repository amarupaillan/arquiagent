"""The scene in Blender, and its photo with Cycles.

Follows the light as it really goes: from the lamps and the sky, bouncing on every surface. The
only curve is AgX without any look: no colour filters on top (no LUTs), so the finishes keep their
colour.
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import bpy
import numpy as np
from mathutils import Matrix, Vector

from render_worker.walk import Look, frames_of, look_at

# How much brighter than its photograph the day is, next to the lamps. As in the live view.
SKY = 7.0
# The sun with `natural`, in units of the studio.
SUN = 250.0
# And the lamps: next to the day they are weaker than what the live view needs.
NATURAL_LAMPS = 0.45
# The lens moves down inside the camera, not the camera: straight walls, less ceiling.
SHIFT = 0.07
# Where the average of an interior photo should be, as it is seen. As in the live view.
MIDDLE = 0.62
# The same with `natural`: less white, so that the steel and the corners keep their shape.
NATURAL_MIDDLE = 0.48
# Real edges are never sharp: this is what catches the light on them.
BEVEL_M = 0.0015
# Mark of the materials that `dress` painted.
OURS = "arquiagent"
# The photograph that stands for steel in the live view.
STEEL_FILE = "acero-color.jpg"
# From the axes of the plan in 3D (y up) to the ones of Blender (z up).
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


@dataclass(frozen=True)
class Photo:
    device: str
    seconds_scene: float
    seconds_render: float
    exposure: float
    peak_mb: float


def point(values: list[float]) -> Vector:
    return Vector((values[0], -values[2], values[1]))


def render_photo(
    settings: dict[str, Any],
    folder: Path,
    out: Path,
    *,
    sky: Path | None = None,
    device: str = "auto",
    seconds: float | None = None,
    natural: bool = False,
    on_step: Callable[[str], None] = lambda _: None,
) -> Photo:
    """Leaves the photo in `out`, a JPEG. `seconds`: the most the final pass may take.

    `natural`: real surfaces have marks and are not dead flat, and a photo keeps some shadow.
    """
    started = time.monotonic()
    on_step("scene")
    scene, used = build(settings, folder, sky=sky, device=device, natural=natural)
    built = time.monotonic()

    on_step("light")
    exposure = meter(scene, settings, folder, goal=NATURAL_MIDDLE if natural else MIDDLE)
    on_step("render")
    final(scene, settings, exposure)
    if seconds is not None:
        scene.cycles.time_limit = max(5.0, seconds)
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    done = time.monotonic()
    if not out.is_file():
        raise RuntimeError("Blender left no picture")
    return Photo(used, built - started, done - built, exposure, peak_mb())


@dataclass(frozen=True)
class Frames:
    device: str
    count: int
    seconds_scene: float
    seconds_frames: float
    exposure: float
    peak_mb: float


def render_frames(
    settings: dict[str, Any],
    folder: Path,
    out: Path,
    *,
    sky: Path | None = None,
    device: str = "auto",
    natural: bool = False,
    first: int = 0,
    last: int | None = None,
    exposure: float | None = None,
    on_step: Callable[[str], None] = lambda _: None,
) -> Frames:
    """Leaves in `out` the frames of the walk, `00000.jpg` and on, from `first` to `last`.

    The light is set once for the whole video: one that changes at every step looks like a mistake.
    With `exposure`, several machines can share a video and still match.
    """
    started = time.monotonic()
    walk = settings["walk"]
    end = frames_of(walk) - 1
    last = end if last is None else min(last, end)
    on_step("scene")
    scene, used = build(settings, folder, sky=sky, device=device, natural=natural)
    if exposure is None:
        on_step("light")
        seen = []
        for frame in (0, end // 2, end):
            aim(settings, look_at(walk, frame))
            seen.append(meter(scene, settings, folder, goal=NATURAL_MIDDLE if natural else MIDDLE))
        exposure = sum(seen) / len(seen)
    built = time.monotonic()
    final(scene, settings, exposure)
    for frame in range(first, last + 1):
        on_step(f"frame {frame} {end}")
        aim(settings, look_at(walk, frame))
        # Another grain in each frame: the same one would stay on the glass like dirt.
        scene.cycles.seed = frame + 1
        path = out / f"{frame:05d}.jpg"
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        if not path.is_file():
            raise RuntimeError("Blender left no picture")
    done = time.monotonic()
    count = last - first + 1
    return Frames(used, count, built - started, done - built, exposure, peak_mb())


def build(
    settings: dict[str, Any], folder: Path, *, sky: Path | None, device: str, natural: bool
) -> tuple[Any, str]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    add_model(folder / "scene.glb")
    dress(settings["materials"], folder, natural=natural)
    for model in settings["models"]:
        add_model(folder / model["file"], model["matrix"])
    add_lamps(settings["lamps"], gain=NATURAL_LAMPS if natural else 1)
    add_day(settings["portals"], sky)
    add_camera(settings)
    if natural:
        add_sun(settings["portals"])
    return scene, set_up(scene, settings, device)


def final(scene: Any, settings: dict[str, Any], exposure: float) -> None:
    scene.render.resolution_x = settings["width"]
    scene.render.resolution_y = settings["height"]
    scene.cycles.samples = settings["samples"]
    scene.cycles.use_denoising = True
    scene.view_settings.exposure = exposure
    image = scene.render.image_settings
    image.file_format = "JPEG"
    image.quality = 95
    image.color_mode = "RGB"


def peak_mb() -> float:
    import resource
    import sys

    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return peak / (1024 * 1024 if sys.platform == "darwin" else 1024)


# --- Shapes -----------------------------------------------------------------------------


def add_model(path: Path, matrix: list[float] | None = None) -> None:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    if matrix is None:
        return
    # Column by column, in the axes of glTF. The importer already turned the file to Blender's.
    placed = Matrix([matrix[row::4] for row in range(4)])
    world = TO_BLENDER @ placed @ TO_BLENDER.inverted()
    bpy.context.view_layer.update()
    for made in set(bpy.data.objects) - before:
        if made.type == "LIGHT":
            # Nobody confirmed the lights of a product.
            bpy.data.objects.remove(made)
        elif made.parent is None:
            made.matrix_world = world @ made.matrix_world
        if made.type == "MESH":
            wear_ours(made)


def wear_ours(thing: Any) -> None:
    """A material of a model that has the name of one of ours becomes ours."""
    for slot in thing.material_slots:
        name = slot.material.name if slot.material else ""
        ours = bpy.data.materials.get(name.rpartition(".")[0]) if name[-4:-3] == "." else None
        if ours is not None and ours.get(OURS):
            slot.material = ours


# --- Surfaces ---------------------------------------------------------------------------


def dress(materials: dict[str, Any], folder: Path, *, natural: bool = False) -> None:
    for name, surface in materials.items():
        material = bpy.data.materials.get(name)
        if material is None:
            continue
        material[OURS] = True
        material.use_nodes = True
        tree = material.node_tree
        tree.nodes.clear()
        end = tree.nodes.new("ShaderNodeOutputMaterial")
        paint = {"glass": glass, "glow": glow}.get(surface["kind"], solid)
        if natural and surface.get("color_file") == STEEL_FILE:
            paint = steel
        tree.links.new(paint(tree, surface, folder), end.inputs["Surface"])
        if natural and paint in (solid, steel):
            use(tree, metal=surface["metalness"] > 0.5)
        if surface["kind"] == "glow":
            # The lamp of the same size is the one that lights: this is only what is seen of it.
            material.cycles.emission_sampling = "NONE"


def linear(value: float) -> float:
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def rgba(color: list[float], gain: float = 1.0) -> tuple[float, float, float, float]:
    r, g, b = (linear(max(0.0, min(1.0, c))) * gain for c in color)
    return (r, g, b, 1.0)


def picture(tree: Any, path: Path, *, is_color: bool) -> Any:
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(str(path), check_existing=True)
    node.image.colorspace_settings.name = "sRGB" if is_color else "Non-Color"
    node.interpolation = "Cubic" if is_color else "Linear"
    return node


def solid(tree: Any, surface: dict[str, Any], folder: Path) -> Any:
    nodes, links = tree.nodes, tree.links
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    into = shader.inputs
    into["Base Color"].default_value = rgba(surface["color"])
    into["Metallic"].default_value = surface["metalness"]
    into["Roughness"].default_value = surface["roughness"]
    into["IOR"].default_value = surface.get("ior", 1.5)
    into["Transmission Weight"].default_value = surface.get("transmission", 0.0)
    into["Coat Weight"].default_value = surface.get("clearcoat", 0.0)
    into["Coat Roughness"].default_value = surface.get("clearcoat_roughness", 0.03)
    if "anisotropy" in surface:
        into["Anisotropic"].default_value = surface["anisotropy"]
        tangent = nodes.new("ShaderNodeTangent")
        tangent.direction_type = "UV_MAP"
        links.new(tangent.outputs["Tangent"], into["Tangent"])

    if "color_file" in surface:
        color = picture(tree, folder / surface["color_file"], is_color=True)
        gain = nodes.new("ShaderNodeVectorMath")
        gain.operation = "SCALE"
        gain.inputs["Scale"].default_value = surface.get("gain", 1.0)
        links.new(color.outputs["Color"], gain.inputs[0])
        # Nothing gives back more light than it gets.
        cap = nodes.new("ShaderNodeVectorMath")
        cap.operation = "MINIMUM"
        cap.inputs[1].default_value = (0.92, 0.92, 0.92)
        links.new(gain.outputs["Vector"], cap.inputs[0])
        links.new(cap.outputs["Vector"], into["Base Color"])
    if "roughness_file" in surface:
        rough = picture(tree, folder / surface["roughness_file"], is_color=False)
        green = nodes.new("ShaderNodeSeparateColor")
        times = nodes.new("ShaderNodeMath")
        times.operation = "MULTIPLY"
        times.inputs[1].default_value = surface["roughness"]
        links.new(rough.outputs["Color"], green.inputs["Color"])
        links.new(green.outputs["Green"], times.inputs[0])
        links.new(times.outputs["Value"], into["Roughness"])

    edge = nodes.new("ShaderNodeBevel")
    edge.samples = 4
    edge.inputs["Radius"].default_value = BEVEL_M
    if "normal_file" in surface:
        normal = picture(tree, folder / surface["normal_file"], is_color=False)
        relief = nodes.new("ShaderNodeNormalMap")
        relief.inputs["Strength"].default_value = surface.get("relief", 1.0)
        links.new(normal.outputs["Color"], relief.inputs["Color"])
        links.new(relief.outputs["Normal"], edge.inputs["Normal"])
    links.new(edge.outputs["Normal"], into["Normal"])
    return shader.outputs["BSDF"]


def use(tree: Any, *, metal: bool) -> None:
    """The marks of use: patches more or less polished, and a sheet that is not dead flat."""
    nodes, links = tree.nodes, tree.links
    into = next(n for n in nodes if n.type == "BSDF_PRINCIPLED").inputs
    place = nodes.new("ShaderNodeNewGeometry")

    def noise(scale: float, detail: float) -> Any:
        node = nodes.new("ShaderNodeTexNoise")
        node.inputs["Scale"].default_value = scale
        node.inputs["Detail"].default_value = detail
        links.new(place.outputs["Position"], node.inputs["Vector"])
        return node

    rough = into["Roughness"]
    patches = nodes.new("ShaderNodeMapRange")
    patches.inputs["From Min"].default_value = 0.3
    patches.inputs["From Max"].default_value = 0.7
    patches.inputs["To Min"].default_value = 0.92 if metal else 0.95
    patches.inputs["To Max"].default_value = 1.08 if metal else 1.05
    links.new(noise(3, 3).outputs["Fac"], patches.inputs["Value"])
    times = nodes.new("ShaderNodeMath")
    times.operation = "MULTIPLY"
    times.use_clamp = True
    if rough.is_linked:
        links.new(rough.links[0].from_socket, times.inputs[0])
    else:
        times.inputs[0].default_value = rough.default_value
    links.new(patches.outputs["Result"], times.inputs[1])
    links.new(times.outputs["Value"], rough)

    # In metres: a sheet of steel bends slowly, a painted wall has the grain of the roller.
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = 0.0002 if metal else 0.0001
    links.new(noise(2.5 if metal else 220, 1).outputs["Fac"], bump.inputs["Height"])
    normal = into["Normal"]
    links.new(normal.links[0].from_socket, bump.inputs["Normal"])
    links.new(bump.outputs["Normal"], normal)


def steel(tree: Any, surface: dict[str, Any], _: Path) -> Any:
    """Brushed stainless steel: it mirrors the room, stretched across lines too fine to count.

    The photograph of steel already has light of its own, and its lines are as wide as a finger.
    """
    nodes, links = tree.nodes, tree.links
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    into = shader.inputs
    dark = surface.get("gain", 1.0) < 1
    into["Base Color"].default_value = (0.09, 0.09, 0.095, 1) if dark else (0.58, 0.58, 0.58, 1)
    into["Metallic"].default_value = 1
    into["Anisotropic"].default_value = 0.75
    tangent = nodes.new("ShaderNodeTangent")
    tangent.direction_type = "UV_MAP"
    links.new(tangent.outputs["Tangent"], into["Tangent"])

    # One turn of the uv is 0.9 m: the lines are long that way and half a millimetre the other.
    place = nodes.new("ShaderNodeUVMap")
    stretch = nodes.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (6, 1600, 1)
    links.new(place.outputs["UV"], stretch.inputs["Vector"])
    lines = nodes.new("ShaderNodeTexNoise")
    lines.inputs["Detail"].default_value = 2
    links.new(stretch.outputs["Vector"], lines.inputs["Vector"])
    rough = nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.15
    rough.inputs["To Max"].default_value = 0.27
    links.new(lines.outputs["Fac"], rough.inputs["Value"])
    links.new(rough.outputs["Result"], into["Roughness"])

    edge = nodes.new("ShaderNodeBevel")
    edge.samples = 6
    edge.inputs["Radius"].default_value = 0.0025
    links.new(edge.outputs["Normal"], into["Normal"])
    return shader.outputs["BSDF"]


def glass(tree: Any, surface: dict[str, Any], _: Path) -> Any:
    """Clear glass. The light of the day goes straight through: bending it would only add grain."""
    nodes, links = tree.nodes, tree.links
    pane = nodes.new("ShaderNodeBsdfGlass")
    pane.inputs["Color"].default_value = (0.96, 0.985, 0.975, 1)
    pane.inputs["Roughness"].default_value = min(surface["roughness"], 0.05) * 0.3
    pane.inputs["IOR"].default_value = surface.get("ior", 1.5)
    clear = nodes.new("ShaderNodeBsdfTransparent")
    clear.inputs["Color"].default_value = (0.95, 0.97, 0.96, 1)
    ray = nodes.new("ShaderNodeLightPath")
    either = nodes.new("ShaderNodeMath")
    either.operation = "MAXIMUM"
    links.new(ray.outputs["Is Shadow Ray"], either.inputs[0])
    links.new(ray.outputs["Is Diffuse Ray"], either.inputs[1])
    mix = nodes.new("ShaderNodeMixShader")
    links.new(either.outputs["Value"], mix.inputs["Fac"])
    links.new(pane.outputs["BSDF"], mix.inputs[1])
    links.new(clear.outputs["BSDF"], mix.inputs[2])
    return mix.outputs["Shader"]


def glow(tree: Any, surface: dict[str, Any], _: Path) -> Any:
    nodes, links = tree.nodes, tree.links
    light = nodes.new("ShaderNodeEmission")
    light.inputs["Color"].default_value = (*surface["radiance"], 1)
    dark = nodes.new("ShaderNodeBsdfTransparent")
    dark.inputs["Color"].default_value = (0, 0, 0, 1)
    ray = nodes.new("ShaderNodeLightPath")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(ray.outputs["Is Diffuse Ray"], mix.inputs["Fac"])
    links.new(light.outputs["Emission"], mix.inputs[1])
    links.new(dark.outputs["BSDF"], mix.inputs[2])
    return mix.outputs["Shader"]


# --- Light ------------------------------------------------------------------------------


def add_rect(name: str, rect: dict[str, Any], down: Vector) -> Any:
    """An area light on a rectangle, shining towards `down`."""
    u, v = point(rect["u"]), point(rect["v"])
    light = bpy.data.lights.new(name, "AREA")
    light.shape = "RECTANGLE"
    light.size, light.size_y = u.length, v.length
    made = bpy.data.objects.new(name, light)
    z = -down.normalized()
    x = u.normalized()
    y = z.cross(x)
    turn = Matrix((x, y, z)).transposed().to_4x4()
    made.matrix_world = Matrix.Translation(point(rect["center"]) + down.normalized() * 0.002) @ turn
    bpy.context.scene.collection.objects.link(made)
    return made


def watts(radiance: float, area: float) -> float:
    """Blender asks for the power of a lamp; the plan knows how much its face shines."""
    return radiance * area * math.pi


def add_lamps(lamps: list[dict[str, Any]], gain: float = 1) -> None:
    for i, lamp in enumerate(lamps):
        made = add_rect(f"lamp-{i}", lamp, Vector((0, 0, -1)))
        light = made.data
        area = light.size * light.size_y
        if lamp["round"]:
            light.shape = "ELLIPSE"
            area *= math.pi / 4
        top = max(lamp["radiance"])
        light.color = [c / top for c in lamp["radiance"]]
        light.energy = watts(top, area) * gain
        light.spread = math.radians(max(10.0, min(180.0, lamp["spread_deg"])))
        made.visible_camera = False
        made.visible_glossy = False
        made.visible_transmission = False


def add_day(portals: list[dict[str, Any]], sky: Path | None) -> None:
    world = bpy.data.worlds.new("day")
    bpy.context.scene.world = world
    world.use_nodes = True
    back = world.node_tree.nodes["Background"]
    back.inputs["Strength"].default_value = SKY
    if sky is None:
        back.inputs["Color"].default_value = (0.8, 0.9, 1, 1)
    else:
        seen = world.node_tree.nodes.new("ShaderNodeTexEnvironment")
        seen.image = bpy.data.images.load(str(sky))
        world.node_tree.links.new(seen.outputs["Color"], back.inputs["Color"])
    for i, portal in enumerate(portals):
        made = add_rect(f"portal-{i}", portal, -point(portal["out"]))
        made.data.cycles.is_portal = True


def add_sun(portals: list[dict[str, Any]]) -> None:
    """Light with a direction. Only panels in the ceiling light everything the same, like a drawing.

    SUPPOSED: the plan does not say where the north is. It comes in slanted by the largest window.
    """
    if not portals:
        return
    largest = max(portals, key=lambda p: point(p["u"]).length * point(p["v"]).length)
    out = point(largest["out"]).normalized()
    side = Vector((-out.y, out.x, 0))
    light = bpy.data.lights.new("sun", "SUN")
    light.energy = SUN
    light.angle = math.radians(1.5)
    light.color = (1, 0.94, 0.86)
    made = bpy.data.objects.new("sun", light)
    towards = out + side * 0.7 + Vector((0, 0, 0.75))
    made.rotation_euler = towards.to_track_quat("Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(made)


# --- Camera -----------------------------------------------------------------------------


def add_camera(settings: dict[str, Any]) -> None:
    seen = settings["camera"]
    lens = bpy.data.cameras.new("camera")
    lens.sensor_fit = "AUTO"
    lens.sensor_width = 36
    lens.lens = seen["lens"]
    width, height = settings["width"], settings["height"]
    lens.shift_y = -SHIFT * height / max(width, height)
    lens.clip_start = 0.02
    lens.clip_end = 500
    made = bpy.data.objects.new("camera", lens)
    bpy.context.scene.collection.objects.link(made)
    bpy.context.scene.camera = made
    aim(settings, Look(seen["position"], seen["target"], seen["lens"]))


def aim(settings: dict[str, Any], look: Look) -> None:
    made = bpy.context.scene.camera
    at, target = point(look.position), point(look.target)
    made.location = at
    made.rotation_euler = (target - at).to_track_quat("-Z", "Y").to_euler()
    made.data.lens = look.lens


# --- Cycles -----------------------------------------------------------------------------


def set_up(scene: Any, settings: dict[str, Any], device: str) -> str:
    scene.render.engine = "CYCLES"
    cycles = scene.cycles
    used = choose_device(scene, device)
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = 0.012
    cycles.adaptive_min_samples = 32
    cycles.denoiser = "OPENIMAGEDENOISE"
    cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cycles.denoising_prefilter = "ACCURATE"
    cycles.denoising_quality = "HIGH"
    cycles.denoising_use_gpu = used != "CPU"
    cycles.max_bounces = 12
    cycles.diffuse_bounces = 6
    cycles.glossy_bounces = 6
    cycles.transmission_bounces = 10
    cycles.transparent_max_bounces = 16
    cycles.caustics_reflective = False
    cycles.caustics_refractive = False
    # Fireflies: a grain that is a hundred times its neighbours is not light, it is luck.
    cycles.sample_clamp_indirect = 12
    cycles.blur_glossy = 0.5
    cycles.use_light_tree = True
    cycles.seed = 1
    scene.render.resolution_percentage = 100
    scene.render.use_persistent_data = True
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "None"
    return used


def choose_device(scene: Any, wanted: str) -> str:
    """The fastest card there is: OptiX and CUDA in the cloud, Metal in a Mac."""
    if wanted != "cpu":
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for kind in ("OPTIX", "CUDA", "METAL"):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            cards = [d for d in prefs.devices if d.type == kind]
            if not cards:
                continue
            for one in prefs.devices:
                one.use = one.type == kind
            scene.cycles.device = "GPU"
            return f"{kind} {cards[0].name}"
    if wanted == "gpu":
        # Paying by the second for a card and using the processor would cost a hundred times more.
        raise RuntimeError("no graphics card")
    scene.cycles.device = "CPU"
    return "CPU"


# --- Exposure ---------------------------------------------------------------------------


def brightness(pixels: np.ndarray) -> float:
    """Average as it is seen, 0 to 1. The brightest twentieth (lamps, windows) does not count."""
    seen = np.sort((pixels[..., :3] @ np.array([0.2126, 0.7152, 0.0722])).ravel())
    return float(seen[: max(1, int(seen.size * 0.95))].mean())


def next_exposure(now: float, seen: float, goal: float = MIDDLE) -> float:
    """In stops. It goes most of the way: the curve of the film is not a straight line."""
    ratio = (goal / max(0.02, seen)) ** 2.2
    return max(-10.0, min(10.0, now + 0.8 * math.log2(min(8.0, max(0.125, ratio)))))


def meter(scene: Any, settings: dict[str, Any], folder: Path, goal: float = MIDDLE) -> float:
    """A small photo to know how much light there is, as a camera in automatic would do."""
    side = 192 / max(settings["width"], settings["height"])
    scene.render.resolution_x = max(16, round(settings["width"] * side))
    scene.render.resolution_y = max(16, round(settings["height"] * side))
    scene.cycles.samples = 64
    scene.cycles.use_denoising = False
    raw = folder / "meter.exr"
    image = scene.render.image_settings
    image.file_format = "OPEN_EXR"
    scene.render.filepath = str(raw)
    bpy.ops.render.render(write_still=True)
    taken = bpy.data.images.load(str(raw))
    image.file_format = "PNG"
    image.color_mode = "RGB"
    exposure = -3.0
    shown = folder / "meter.png"
    for _ in range(12):
        scene.view_settings.exposure = exposure
        taken.save_render(str(shown), scene=scene)
        small = bpy.data.images.load(str(shown))
        small.colorspace_settings.name = "Non-Color"
        pixels = np.empty(len(small.pixels), dtype=np.float32)
        small.pixels.foreach_get(pixels)
        bpy.data.images.remove(small)
        seen = brightness(pixels.reshape(-1, 4))
        if abs(seen - goal) < 0.01:
            break
        exposure = next_exposure(exposure, seen, goal)
    bpy.data.images.remove(taken)
    return exposure
