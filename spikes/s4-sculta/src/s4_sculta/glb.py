"""Minimal, dependency-free GLB reader used by the tests.

Axis convention (verified against the spike export, see README.md):
- glTF is Y-up, metres. Sculta writes `sculta_yup: true` and `sculta_unit: mm`
  in asset.extras.
- Sculta world (Z-up, mm) -> glTF (metres):
  x_g = x_s / 1000,  y_g = z_s / 1000,  z_g = -y_s / 1000.
- Inverse, used here:
  x_s = x_g * 1000,  y_s = -z_g * 1000,  z_s = y_g * 1000.
The inverse is a proper rotation (det +1), so triangle winding and signed volume are preserved.
"""

from __future__ import annotations

import json
import math
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Any

GLB_MAGIC = b"glTF"
CHUNK_JSON = 0x4E4F534A  # "JSON"
CHUNK_BIN = 0x004E4942  # "BIN\0"
M_TO_MM = 1000.0

_COMPONENT = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}
_TYPE_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

Vec3 = tuple[float, float, float]


class GlbError(ValueError):
    """The file is not a valid binary glTF."""


@dataclass(frozen=True)
class Glb:
    json: dict[str, Any]
    bin: bytes


@dataclass(frozen=True)
class NodeMesh:
    name: str
    triangles: list[tuple[Vec3, Vec3, Vec3]]  # in Sculta world coordinates, mm

    @property
    def lo(self) -> Vec3:
        pts = [v for tri in self.triangles for v in tri]
        return tuple(min(p[i] for p in pts) for i in range(3))  # type: ignore[return-value]

    @property
    def hi(self) -> Vec3:
        pts = [v for tri in self.triangles for v in tri]
        return tuple(max(p[i] for p in pts) for i in range(3))  # type: ignore[return-value]

    @property
    def volume(self) -> float:
        """Signed volume by the divergence theorem (positive for outward winding)."""
        total = 0.0
        for a, b, c in self.triangles:
            total += (
                a[0] * (b[1] * c[2] - b[2] * c[1])
                - a[1] * (b[0] * c[2] - b[2] * c[0])
                + a[2] * (b[0] * c[1] - b[1] * c[0])
            )
        return total / 6.0


def read_glb(path: Path) -> Glb:
    data = path.read_bytes()
    if len(data) < 12 or data[:4] != GLB_MAGIC:
        raise GlbError("missing glTF magic")
    version, total = struct.unpack_from("<II", data, 4)
    if version != 2:
        raise GlbError(f"unsupported glTF version {version}")
    if total != len(data):
        raise GlbError(f"header length {total} != file size {len(data)}")
    offset = 12
    json_chunk: bytes | None = None
    bin_chunk = b""
    while offset < len(data):
        if offset + 8 > len(data):
            raise GlbError("truncated chunk header")
        length, ctype = struct.unpack_from("<II", data, offset)
        if length % 4 != 0 or offset + 8 + length > len(data):
            raise GlbError("invalid chunk length")
        body = data[offset + 8 : offset + 8 + length]
        if ctype == CHUNK_JSON and json_chunk is None:
            json_chunk = body
        elif ctype == CHUNK_BIN and not bin_chunk:
            bin_chunk = body
        else:
            raise GlbError(f"unexpected chunk type 0x{ctype:08x} at offset {offset}")
        offset += 8 + length
    if json_chunk is None:
        raise GlbError("missing JSON chunk")
    return Glb(json.loads(json_chunk.decode("utf-8")), bin_chunk)


def find_uris(node: Any, path: str = "$") -> list[str]:
    """Every `uri` key anywhere in the glTF JSON (external references)."""
    found: list[str] = []
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "uri":
                found.append(f"{path}.uri={value}")
            found.extend(find_uris(value, f"{path}.{key}"))
    elif isinstance(node, list):
        for index, value in enumerate(node):
            found.extend(find_uris(value, f"{path}[{index}]"))
    return found


def _accessor_values(glb: Glb, index: int) -> list[tuple[float, ...]]:
    acc = glb.json["accessors"][index]
    view = glb.json["bufferViews"][acc["bufferView"]]
    fmt_char = _COMPONENT[acc["componentType"]]
    count = _TYPE_COUNT[acc["type"]]
    item = struct.calcsize("<" + fmt_char)
    stride = view.get("byteStride", item * count)
    base = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    fmt = "<" + fmt_char * count
    out = []
    for i in range(acc["count"]):
        out.append(struct.unpack_from(fmt, glb.bin, base + i * stride))
    return out


def _node_matrix(node: dict[str, Any]) -> list[list[float]]:
    """4x4 row-major local matrix of a glTF node (T * R * S, or node.matrix)."""
    if "matrix" in node:
        m = node["matrix"]  # column-major
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    tx, ty, tz = node.get("translation", [0.0, 0.0, 0.0])
    qx, qy, qz, qw = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    sx, sy, sz = node.get("scale", [1.0, 1.0, 1.0])
    rot = [
        [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw)],
        [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)],
        [2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy)],
    ]
    scale = [sx, sy, sz]
    return [
        [rot[r][c] * scale[c] for c in range(3)] + [tx if r == 0 else ty if r == 1 else tz]
        for r in range(3)
    ] + [[0.0, 0.0, 0.0, 1.0]]


def _apply(m: list[list[float]], p: tuple[float, ...]) -> Vec3:
    return (
        m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + m[0][3],
        m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + m[1][3],
        m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + m[2][3],
    )


def gltf_to_sculta(p: Vec3) -> Vec3:
    """Metres, Y-up glTF -> millimetres, Z-up Sculta world."""
    return (p[0] * M_TO_MM, -p[2] * M_TO_MM, p[1] * M_TO_MM)


def node_meshes(glb: Glb) -> list[NodeMesh]:
    """One entry per glTF node (scene part), with triangles in Sculta world mm."""
    result: list[NodeMesh] = []
    for node in glb.json["nodes"]:
        matrix = _node_matrix(node)
        mesh = glb.json["meshes"][node["mesh"]]
        triangles: list[tuple[Vec3, Vec3, Vec3]] = []
        for prim in mesh["primitives"]:
            positions = _accessor_values(glb, prim["attributes"]["POSITION"])
            verts = [gltf_to_sculta(_apply(matrix, p)) for p in positions]
            if "indices" in prim:
                flat = [int(v[0]) for v in _accessor_values(glb, prim["indices"])]
            else:
                flat = list(range(len(verts)))
            for i in range(0, len(flat), 3):
                triangles.append((verts[flat[i]], verts[flat[i + 1]], verts[flat[i + 2]]))
        result.append(NodeMesh(str(node.get("name", "")), triangles))
    return result


def max_abs_diff(a: Vec3, b: Vec3) -> float:
    return max(abs(x - y) for x, y in zip(a, b, strict=True))


def close(a: float, b: float, rel: float) -> bool:
    return math.isclose(a, b, rel_tol=rel, abs_tol=1e-9)
