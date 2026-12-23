"""What arrives to be rendered: one block with a heading and its files.

The block comes from the network, so nothing in it is believed: the names of the files are checked
before they touch the disk, and the numbers before they reach Blender.
"""

from __future__ import annotations

import json
import math
import re
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from render_worker.pictures import size_of

MOST_BYTES = 200 * 1024 * 1024
MOST_FILES = 400
MOST_SIDE = 3840
MOST_PIXELS = 3840 * 2880
MOST_SAMPLES = 4096
MOST_LAMPS = 200
# A video: two minutes at 30 frames per second.
MOST_POINTS = 100
MOST_WALK_SECONDS = 120
# What a 3D file may ask for once it is open. A few bytes can say they are a thousand million.
MOST_VALUES = 40_000_000
MOST_NODES = 20_000
MOST_PICTURE_PIXELS = 200_000_000
NAME = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_.~-]{0,119}\.(glb|png|jpg)$")


class BadBundle(ValueError):
    """The block cannot be rendered. The message says why and never quotes what came in it."""


@dataclass(frozen=True)
class Bundle:
    settings: dict[str, Any]
    files: dict[str, bytes]


def read_bundle(block: bytes) -> Bundle:
    if len(block) > MOST_BYTES:
        raise BadBundle("too big")
    if len(block) < 4:
        raise BadBundle("empty")
    (length,) = struct.unpack(">I", block[:4])
    if length > len(block) - 4:
        raise BadBundle("cut short")
    try:
        heading = json.loads(block[4 : 4 + length])
        settings, listed = heading["settings"], heading["files"]
        entries = [(str(item["name"]), int(item["size"])) for item in listed]
    except (ValueError, KeyError, TypeError) as error:
        raise BadBundle("heading not understood") from error
    if len(entries) > MOST_FILES:
        raise BadBundle("too many files")
    files: dict[str, bytes] = {}
    at = 4 + length
    for name, size in entries:
        if not NAME.fullmatch(name) or ".." in name or name in files:
            raise BadBundle("bad file name")
        if size < 0 or at + size > len(block):
            raise BadBundle("cut short")
        files[name] = block[at : at + size]
        at += size
    if at != len(block):
        raise BadBundle("left over bytes")
    check_settings(settings, files)
    for name, data in files.items():
        if name.endswith(".glb"):
            check_model(data)
    return Bundle(settings, files)


def check_settings(settings: Any, files: dict[str, bytes]) -> None:
    if not isinstance(settings, dict) or settings.get("version") != 1:
        raise BadBundle("another version")
    try:
        width, height = settings["width"], settings["height"]
        whole = all(type(n) is int for n in (width, height, settings["samples"]))
        if not whole or not (64 <= width <= MOST_SIDE and 64 <= height <= MOST_SIDE):
            raise BadBundle("bad size")
        if width * height > MOST_PIXELS:
            raise BadBundle("bad size")
        if not 1 <= settings["samples"] <= MOST_SAMPLES:
            raise BadBundle("bad samples")
        camera = settings["camera"]
        numbers(camera["position"], 3)
        numbers(camera["target"], 3)
        if not 8 <= number(camera["lens"]) <= 200:
            raise BadBundle("bad lens")
        if "walk" in settings:
            check_walk(settings["walk"])
        if len(settings["lamps"]) > MOST_LAMPS or len(settings["portals"]) > MOST_LAMPS:
            raise BadBundle("too many lights")
        for lamp in settings["lamps"]:
            rect(lamp)
            numbers(lamp["radiance"], 3)
            number(lamp["spread_deg"])
        for portal in settings["portals"]:
            rect(portal)
            numbers(portal["out"], 3)
        named = {"scene.glb"}
        for surface in settings["materials"].values():
            numbers(surface["color"], 3)
            number(surface["metalness"])
            number(surface["roughness"])
            keys = ("color_file", "roughness_file", "normal_file")
            named |= {surface[key] for key in keys if key in surface}
        for model in settings["models"]:
            numbers(model["matrix"], 16)
            named.add(model["file"])
    except (KeyError, TypeError, AttributeError) as error:
        raise BadBundle("settings not understood") from error
    if not named <= files.keys():
        raise BadBundle("a file is missing")


def check_walk(walk: Any) -> None:
    """The way of the camera in a video: it starts at second 0 and always goes forward in time."""
    if type(walk["fps"]) is not int or not 1 <= walk["fps"] <= 60:
        raise BadBundle("bad frames per second")
    points = walk["points"]
    if not isinstance(points, list) or not 2 <= len(points) <= MOST_POINTS:
        raise BadBundle("bad walk")
    before = None
    for point in points:
        at = number(point["at"])
        if (at != 0) if before is None else (at <= before):
            raise BadBundle("bad walk")
        before = at
        numbers(point["position"], 3)
        numbers(point["target"], 3)
        if not 8 <= number(point["lens"]) <= 200:
            raise BadBundle("bad lens")
    if before is None or before > MOST_WALK_SECONDS:
        raise BadBundle("bad walk")


def check_model(data: bytes) -> None:
    """A 3D file that asks for other files, or for more memory than there is, never reaches Blender.

    The importer opens whatever path a `uri` says, also out of its folder. That is why not a single
    one is let in.
    """
    if len(data) < 20 or data[:4] != b"glTF" or data[16:20] != b"JSON":
        raise BadBundle("bad 3D file")
    (length,) = struct.unpack("<I", data[12:16])
    try:
        gltf = json.loads(data[20 : 20 + length])
        if names_a_file(gltf):
            raise BadBundle("a 3D file asks for another file")
        accessors = gltf.get("accessors", [])
        if sum(whole(item["count"]) for item in accessors) > MOST_VALUES:
            raise BadBundle("3D file too big")
        if len(gltf.get("nodes", [])) > MOST_NODES:
            raise BadBundle("3D file too big")
        pixels = 0
        body = data[20 + length + 8 :]
        for image in gltf.get("images", []):
            view = gltf["bufferViews"][whole(image["bufferView"])]
            start = whole(view.get("byteOffset", 0))
            size = size_of(body[start : start + whole(view["byteLength"])])
            if size is None:
                raise BadBundle("picture of a 3D file not understood")
            pixels += size[0] * size[1]
        if pixels > MOST_PICTURE_PIXELS:
            raise BadBundle("3D file too big")
    except BadBundle:
        raise
    except (ValueError, KeyError, IndexError, TypeError, AttributeError, RecursionError) as error:
        raise BadBundle("bad 3D file") from error


def names_a_file(value: Any) -> bool:
    if isinstance(value, dict):
        return "uri" in value or any(names_a_file(item) for item in value.values())
    return isinstance(value, list) and any(names_a_file(item) for item in value)


def whole(value: Any) -> int:
    if type(value) is not int or value < 0:
        raise BadBundle("bad 3D file")
    return value


def rect(value: Any) -> None:
    for key in ("center", "u", "v"):
        numbers(value[key], 3)


def number(value: Any) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise BadBundle("not a number")
    return float(value)


def numbers(value: Any, count: int) -> None:
    if not isinstance(value, list) or len(value) != count:
        raise BadBundle("not a list of numbers")
    for item in value:
        number(item)


def unpack(bundle: Bundle, folder: Path) -> None:
    for name, data in bundle.files.items():
        (folder / name).write_bytes(data)
