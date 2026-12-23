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

MOST_BYTES = 200 * 1024 * 1024
MOST_FILES = 400
MOST_SIDE = 3840
MOST_PIXELS = 3840 * 2880
MOST_SAMPLES = 4096
MOST_LAMPS = 200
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
