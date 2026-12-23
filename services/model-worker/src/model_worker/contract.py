"""`ScanGeometry` in Python: the same fields as packages/scan-contract/schema and the same rules
between fields as its src/geometry.ts. The tests compare both."""

from __future__ import annotations

import math
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Id = Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_-]{0,39}$")]
Coord = Annotated[float, Field(ge=-1e4, le=1e4)]
Length = Annotated[float, Field(gt=0, le=1e4)]
Distance = Annotated[float, Field(ge=0, le=1e4)]
Sigma = Annotated[float, Field(ge=0, le=1e3)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Engine(Strict):
    name: Annotated[str, Field(max_length=60)]
    version: Annotated[str, Field(max_length=60)]


class Point3(Strict):
    x: Coord
    y: Coord
    z: Coord


class Corner(Strict):
    id: Id
    x: Coord
    y: Coord
    sigma: Sigma
    seen: bool


class Wall(Strict):
    id: Id
    from_: Annotated[Id, Field(alias="from")]
    to: Id
    support: Annotated[float, Field(ge=0, le=1)]
    sigma: Sigma
    thickness: Length = 0.0
    """Optional in the contract. 0 stands for "not measured" and is never written out."""


class Ceiling(Strict):
    height: Length
    sigma: Sigma


class Opening(Strict):
    id: Id
    wall: Id
    offset: Distance
    width: Length
    bottom: Distance
    height: Length
    sigma: Sigma
    hint: Literal["door", "window", "pass", "unknown"]


class Box(Strict):
    id: Id
    center: Point3
    width: Length
    depth: Length
    height: Length
    angle: Annotated[float, Field(ge=-360, le=360)]
    sigma: Sigma
    photos: Annotated[list[Id], Field(max_length=200)]


class Photo(Strict):
    id: Id
    file: Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")]
    width_px: Annotated[int, Field(gt=0, le=20_000)]
    height_px: Annotated[int, Field(gt=0, le=20_000)]
    position: Point3
    rotation: Annotated[list[float], Field(min_length=4, max_length=4)]
    focal_px: Annotated[float, Field(gt=0, le=1e5)]
    key: bool
    sees: Annotated[list[Id], Field(max_length=200)]


class Warning_(Strict):
    code: Literal[
        "CORNER_NOT_SEEN",
        "WALL_WEAK",
        "CEILING_NOT_SEEN",
        "PHOTOS_NOT_PLACED",
        "FEW_POINTS",
        "ROOM_NOT_CLOSED",
        "ROOM_DOUBTFUL",
    ]
    ids: Annotated[list[Id], Field(max_length=200)]
    message: Annotated[str, Field(min_length=1, max_length=300)]


class ScanGeometry(Strict):
    version: Literal[1]
    units: Literal["scan"]
    engine: Engine
    corners: Annotated[list[Corner], Field(min_length=3, max_length=60)]
    walls: Annotated[list[Wall], Field(min_length=3, max_length=60)]
    ceiling: Ceiling | None
    openings: Annotated[list[Opening], Field(max_length=100)]
    boxes: Annotated[list[Box], Field(max_length=200)]
    photos: Annotated[list[Photo], Field(max_length=400)]
    warnings: Annotated[list[Warning_], Field(max_length=100)]

    @model_validator(mode="after")
    def _rules(self) -> Self:
        problems = list(self._problems())
        if problems:
            raise ValueError("; ".join(problems))
        return self

    def _problems(self) -> list[str]:
        found: list[str] = []
        corners, walls = self.corners, self.walls
        groups = (corners, walls, self.openings, self.boxes, self.photos)
        ids = [item.id for group in groups for item in group]
        if len(set(ids)) != len(ids):
            found.append("ids repetidos")
        if len(walls) != len(corners):
            found.append("tiene que haber un muro por esquina")
            return found
        following = corners[1:] + corners[:1]
        lengths: dict[str, float] = {}
        area = 0.0
        for wall, a, b in zip(walls, corners, following, strict=True):
            if wall.from_ != a.id or wall.to != b.id:
                found.append(f"el muro {wall.id} no une la esquina que le toca con la siguiente")
            lengths[wall.id] = math.hypot(b.x - a.x, b.y - a.y)
            area += b.x * a.y - a.x * b.y
        if area <= 0:
            found.append("las esquinas van en el sentido del reloj")
        for opening in self.openings:
            along = lengths.get(opening.wall)
            if along is None:
                found.append(f"el vano {opening.id} está en un muro que no existe")
            elif opening.offset + opening.width > along * 1.001:
                found.append(f"el vano {opening.id} se sale de su muro")
        things = {item.id for group in (walls, self.openings, self.boxes) for item in group}
        shots = {photo.id for photo in self.photos}
        for photo in self.photos:
            if not things.issuperset(photo.sees):
                found.append(f"la foto {photo.id} ve algo que no existe")
            if abs(math.hypot(*photo.rotation) - 1) > 1e-3:
                found.append(f"la foto {photo.id} trae un giro inválido")
        for box in self.boxes:
            if not shots.issuperset(box.photos):
                found.append(f"el bulto {box.id} nombra una foto que no existe")
        return found

    def to_json(self) -> str:
        return self.model_dump_json(by_alias=True, exclude_unset=True)
