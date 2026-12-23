"""The scene in Blender, and its photo with Cycles.

Follows the light as it really goes: from the lamps and the sky, bouncing on every surface. The only
curve is AgX without any look: no colour filters on top (no LUTs), so the finishes keep their colour.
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

# How much brighter than its photograph the day is, next to the lamps. As in the live view.
SKY = 7.0
# The lens moves down inside the camera, not the camera: straight walls, less ceiling.
SHIFT = 0.07
# Where the average of an interior photo should be, as it is seen. As in the live view.
MIDDLE = 0.62
# Real edges are never sharp: this is what catches the light on them.
BEVEL_M = 0.0015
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
    on_step: Callable[[str], None] = lambda _: None,
) -> Photo:
    """Leaves the photo in `out`, a JPEG. `seconds`: the most the final pass may take."""
    started = time.monotonic()
    on_step("scene")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    add_model(folder / "scene.glb")
    dress(settings["materials"], folder)
    for model in settings["models"]:
        add_model(folder / model["file"], model["matrix"])
    add_lamps(settings["lamps"])
    add_day(settings["portals"], sky)
    add_camera(settings)
    used = set_up(scene, settings, device)
    built = time.monotonic()

    on_step("light")
    exposure = meter(scene, settings, folder)
    on_step("render")
    scene.render.resolution_x = settings["width"]
    scene.render.resolution_y = settings["height"]
    scene.cycles.samples = settings["samples"]
    scene.cycles.use_denoising = True
    if seconds is not None:
        scene.cycles.time_limit = max(5.0, seconds)
    scene.view_settings.exposure = exposure
    image = scene.render.image_settings
    image.file_format = "JPEG"
    image.quality = 95
    image.color_mode = "RGB"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    done = time.monotonic()
    if not out.is_file():
        raise RuntimeError("Blender left no picture")
    return Photo(used, built - started, done - built, exposure, peak_mb())


def peak_mb() -> float:
    import resource
    import sys

    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return peak / (1024 * 1024 if sys.platform == "darwin" else 1024)


# --- Shapes ----------------------------------------------------------------------------------------


def add_model(path: Path, matrix: list[float] | None = None) -> None:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    if matrix is None:
        return
    # Column by column, in the axes of glTF. The importer already turned the file to the ones of Blender.
    placed = Matrix([matrix[row::4] for row in range(4)])
    world = TO_BLENDER @ placed @ TO_BLENDER.inverted()
    bpy.context.view_layer.update()
    for made in set(bpy.data.objects) - before:
        if made.parent is None:
            made.matrix_world = world @ made.matrix_world
        elif made.type == "LIGHT":
            bpy.data.objects.remove(made)


# --- Surfaces --------------------------------------------------------------------------------------


def dress(materials: dict[str, Any], folder: Path) -> None:
    for name, surface in materials.items():
        material = bpy.data.materials.get(name)
        if material is None:
            continue
        material.use_nodes = True
        tree = material.node_tree
        tree.nodes.clear()
        end = tree.nodes.new("ShaderNodeOutputMaterial")
        paint = {"glass": glass, "glow": glow}.get(surface["kind"], solid)
        tree.links.new(paint(tree, surface, folder), end.inputs["Surface"])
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


# --- Light -----------------------------------------------------------------------------------------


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


def add_lamps(lamps: list[dict[str, Any]]) -> None:
    for i, lamp in enumerate(lamps):
        made = add_rect(f"lamp-{i}", lamp, Vector((0, 0, -1)))
        light = made.data
        area = light.size * light.size_y
        if lamp["round"]:
            light.shape = "ELLIPSE"
            area *= math.pi / 4
        top = max(lamp["radiance"])
        light.color = [c / top for c in lamp["radiance"]]
        light.energy = watts(top, area)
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


# --- Camera ----------------------------------------------------------------------------------------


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
    at, target = point(seen["position"]), point(seen["target"])
    made.location = at
    made.rotation_euler = (target - at).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(made)
    bpy.context.scene.camera = made


# --- Cycles ----------------------------------------------------------------------------------------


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
    """The fastest card there is. OptiX and CUDA are the ones of the cloud, Metal the one of a Mac."""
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


# --- Exposure --------------------------------------------------------------------------------------


def brightness(pixels: np.ndarray) -> float:
    """Average as it is seen, 0 to 1. The brightest twentieth (lamps, windows) does not count."""
    seen = np.sort((pixels[..., :3] @ np.array([0.2126, 0.7152, 0.0722])).ravel())
    return float(seen[: max(1, int(seen.size * 0.95))].mean())


def next_exposure(now: float, seen: float, goal: float = MIDDLE) -> float:
    """In stops. It goes most of the way: the curve of the film is not a straight line."""
    ratio = (goal / max(0.02, seen)) ** 2.2
    return max(-10.0, min(10.0, now + 0.8 * math.log2(min(8.0, max(0.125, ratio)))))


def meter(scene: Any, settings: dict[str, Any], folder: Path) -> float:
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
        if abs(seen - MIDDLE) < 0.01:
            break
        exposure = next_exposure(exposure, seen)
    bpy.data.images.remove(taken)
    return exposure
