import type { Op, Opening } from "@arquiagent/ops-schema";
import { apply, type Doc, emptyDoc } from "@arquiagent/plan-core";
import { place, type Point, type Pose } from "../src/geometry.ts";

export const must = (doc: Doc, ops: readonly Op[]): Doc => {
  const result = apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

/** Walls by their axis, one after the other, w1 from the first corner to the second. */
export const walls = (corners: readonly (readonly [number, number])[], first = 1): Op[] =>
  corners.map(([x, y], i) => {
    const [x2, y2] = corners[(i + 1) % corners.length] as [number, number];
    return {
      op: "wall.add",
      id: `w${first + i}`,
      a: { x, y },
      b: { x: x2, y: y2 },
      thickness: 150,
      kind: "existing",
    };
  });

export const hole = (
  id: string,
  wall_id: string,
  offset: number,
  width: number,
  type: Opening["type"] = "door",
): Op => ({
  op: "opening.add",
  id,
  wall_id,
  offset,
  width,
  type,
  sill: type === "window" ? 1000 : 0,
  head: 2100,
  ...(type === "door" ? { swing: "left" as const, hinge: "start" as const } : {}),
});

export const piece = (id: string, label: string, x: number, y: number, rotation = 0): Op => ({
  op: "equipment.place",
  id,
  label,
  position: { x, y },
  rotation,
  footprint: { w: 800, d: 700 },
  height: 900,
  base_z: 0,
});

export const RECT = [
  [0, 0],
  [5000, 0],
  [5000, 3000],
  [0, 3000],
] as const;
export const ELL = [
  [0, 0],
  [6000, 0],
  [6000, 2500],
  [3500, 2500],
  [3500, 4500],
  [0, 4500],
] as const;

/** An L kitchen with two doors, a window and three pieces. */
export const kitchen = (): Doc =>
  must(emptyDoc(), [
    ...walls(ELL),
    hole("o1", "w1", 4200, 900),
    hole("o2", "w6", 1500, 1200, "window"),
    hole("o3", "w5", 600, 800),
    piece("e1", "Horno combinado", 1000, 600),
    piece("e2", "Refrigerador", 5300, 2000, 180),
    piece("e3", "Lavafondos", 800, 3900, 180),
    { op: "level.set", patch: { ceiling_h: 2600 } },
  ]);

/** Moves the left wall, and leaves the door of the wall next to it where it was. */
export const moveLeftWall = (doc: Doc, x: number): Doc =>
  must(doc, [
    ...(x > 0 ? [{ op: "opening.move", id: "o1", wall_id: "w1", offset: 4200 - x } as const] : []),
    { op: "wall.move", id: "w6", delta: { x, y: 0 } },
    ...(x < 0 ? [{ op: "opening.move", id: "o1", wall_id: "w1", offset: 4200 - x } as const] : []),
  ]);

export interface Scan {
  readonly pose?: Pose;
  /** Error that every measure says it has. */
  readonly error?: number;
  /** Moves each corner, each opening and each piece by up to this. */
  readonly shake?: () => number;
  readonly grow?: number;
}

/** What Levanta would bring of that kitchen: turned, somewhere else and with the error of a camera. */
export function scanned(
  real: Doc,
  { pose, error = 15, shake = () => 0, grow = 1 }: Scan = {},
): Doc {
  const at = pose ?? { angle: 0, shift: { x: 0, y: 0 } };
  const doc = structuredClone(real);
  const corners = new Map<string, Point>();
  const put = (p: Point): Point => {
    const key = `${Math.round(p.x)},${Math.round(p.y)}`;
    const moved =
      corners.get(key) ?? place({ x: p.x * grow + shake(), y: p.y * grow + shake() }, at);
    corners.set(key, moved);
    return moved;
  };
  doc.facts = {};
  const say = (key: string): void => {
    doc.facts[key] = { source: "survey", sure: "assumed", error_mm: error, ref: "levanta:v1" };
  };
  for (const wall of Object.values(doc.walls)) {
    wall.a = { ...put(wall.a) };
    wall.b = { ...put(wall.b) };
    say(`${wall.id}.length`);
  }
  for (const opening of Object.values(doc.openings)) {
    opening.offset = opening.offset * grow + shake();
    opening.width = opening.width * grow;
    for (const field of ["offset", "width", "sill", "head"]) say(`${opening.id}.${field}`);
  }
  for (const item of Object.values(doc.equipment)) {
    item.position = { ...place({ x: item.position.x * grow, y: item.position.y * grow }, at) };
    item.rotation = (item.rotation + (at.angle * 180) / Math.PI) % 360;
    delete item.attach;
    for (const field of ["footprint.w", "footprint.d", "height", "base_z"])
      say(`${item.id}.${field}`);
  }
  for (const space of Object.values(doc.spaces)) space.anchor = { ...place(space.anchor, at) };
  say("level.ceiling_h");
  return doc;
}
