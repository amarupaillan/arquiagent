import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { locateSculta } from "../../src/engine/run.ts";
import type {
  Cut,
  EntityType,
  HeightProfile,
  PrismShape,
  Shape,
  Solid,
  Vec2,
} from "../../src/types.ts";

export const solid = (id: string, shape: Shape, entity_type: EntityType = "element"): Solid => ({
  id,
  entity: id.split("/")[0] ?? id,
  entity_type,
  state: "new",
  shape,
  look: "default",
  assumed: false,
  hash: id,
});

export const pts = (...xy: readonly (readonly [number, number])[]): Vec2[] =>
  xy.map(([x, y]) => ({ x, y }));

export const prism = (
  footprint: readonly Vec2[],
  z0: number,
  z1: number,
  more: Partial<PrismShape> = {},
): PrismShape => ({
  kind: "prism",
  footprint,
  edge_faces: footprint.map(() => "side" as const),
  z0,
  z1,
  ...more,
});

export const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] =>
  pts([x0, y0], [x1, y0], [x1, y1], [x0, y1]);

/** Straight wall with square ends. */
export const wall = (
  id: string,
  a: Vec2,
  b: Vec2,
  thickness: number,
  height: number,
  cuts: readonly Cut[] = [],
  more: Partial<PrismShape> = {},
): Solid => {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = ((b.y - a.y) / length) * (thickness / 2);
  const ny = (-(b.x - a.x) / length) * (thickness / 2);
  const footprint = pts(
    [a.x + nx, a.y + ny],
    [b.x + nx, b.y + ny],
    [b.x - nx, b.y - ny],
    [a.x - nx, a.y - ny],
  );
  return solid(
    id,
    prism(footprint, 0, height, {
      edge_faces: ["left", "end", "right", "start"],
      axis: { a, b, thickness },
      cuts,
      ...more,
    }),
    "wall",
  );
};

export const cut = (id: string, s0: number, s1: number, z0: number, z1: number): Cut => ({
  id,
  s0,
  s1,
  z0,
  z1,
});

export const along = (
  origin: Vec2,
  dir: Vec2,
  ...uh: readonly (readonly [number, number])[]
): HeightProfile => ({ origin, dir, points: uh.map(([u, h]) => ({ u, h })) });

/** Half circle from (0, base) to (span, base), in `steps` straight pieces. */
export const arch = (span: number, base: number, steps: number): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const angle = Math.PI * (1 - i / steps);
    return [span / 2 + (span / 2) * Math.cos(angle), base + (span / 2) * Math.sin(angle)];
  });

/** Asymmetric L: the notch is at the bottom right of the plan. */
export const L_ROOM = pts([0, 0], [5000, 0], [5000, 2000], [3000, 2000], [3000, 4000], [0, 4000]);

/** One solid of every kind the contract allows. */
export const everyShape = (): Solid[] => {
  const x = { x: 1, y: 0 };
  const o = { x: 0, y: 0 };
  return [
    solid("sp1/floor", prism(L_ROOM, -100, 0), "floor"),
    wall("w-flat", { x: 0, y: 0 }, { x: 5000, y: 0 }, 150, 2400, [
      cut("door", 400, 1300, 0, 2100),
      cut("window", 2000, 3500, 900, 2100),
    ]),
    wall("w-diagonal", { x: 5000, y: 2000 }, { x: 6500, y: 4600 }, 120, 2400, [
      cut("door-d", 300, 1200, 0, 2000),
    ]),
    wall(
      "w-sloped",
      { x: 0, y: 4000 },
      { x: 3000, y: 4000 },
      150,
      3200,
      [cut("v", 800, 1700, 900, 2000)],
      {
        top: along({ x: 0, y: 4000 }, x, [0, 2400], [3000, 3200]),
      },
    ),
    wall("w-stepped", { x: 0, y: 6000 }, { x: 3000, y: 6000 }, 150, 2700, [], {
      top: along({ x: 0, y: 6000 }, x, [0, 2100], [1200, 2100], [1200, 2700], [3000, 2700]),
    }),
    wall("w-vault", { x: 0, y: 8000 }, { x: 3000, y: 8000 }, 150, 3900, [], {
      top: along({ x: 0, y: 8000 }, x, ...arch(3000, 2400, 24)),
    }),
    solid(
      "sp1/ceiling",
      prism(L_ROOM, 2400, 3320, {
        top: along(o, x, [0, 2420], [2500, 3320], [5000, 2420]),
        bottom: along(o, x, [0, 2400], [2500, 3300], [5000, 2400]),
      }),
      "ceiling",
    ),
    solid(
      "s1",
      prism(rect(200, 200, 4000, 700), 2100, 2400, {
        bevel: { edges: [1, 2], size: 40, kind: "chamfer" },
      }),
      "soffit",
    ),
    solid(
      "s2",
      prism(L_ROOM, 2100, 2400, { bevel: { edges: [2, 3], size: 60, kind: "round" } }),
      "soffit",
    ),
    solid("beam", {
      kind: "extrusion",
      section: [
        { s: 0, z: 0 },
        { s: 300, z: 0 },
        { s: 300, z: 60 },
        { s: 100, z: 200 },
        { s: 0, z: 200 },
      ],
      from: { x: 500, y: 700, z: 2000 },
      to: { x: 1700, y: 2300, z: 2000 },
    }),
    solid("e1/duct", {
      kind: "tube",
      from: { x: 800, y: 900, z: 2000 },
      to: { x: 1500, y: 2600, z: 2900 },
      r0: 150,
      r1: 90,
    }),
    solid("e1/leg", {
      kind: "tube",
      from: { x: 800, y: 900, z: 0 },
      to: { x: 800, y: 900, z: 850 },
      r0: 20,
      r1: 0,
    }),
  ];
};

const located = (() => {
  try {
    return { bin: locateSculta(), reason: "" };
  } catch (error) {
    return { bin: undefined, reason: error instanceof Error ? error.message : String(error) };
  }
})();
export const NO_SCULTA = located.bin === undefined;
if (NO_SCULTA) console.warn(`Skipping the tests that need the engine: ${located.reason}`);

/** A stand-in engine: a Node script that does whatever the test says. */
export const fakeSculta = (body: string): string => {
  const file = join(mkdtempSync(join(tmpdir(), "fake-sculta-")), "sculta.mjs");
  writeFileSync(file, body);
  return file;
};

/** Runs the real engine, then lets `tamper` edit the script before it is evaluated. */
export const tamperingSculta = (tamper: string): string =>
  fakeSculta(`
    import { spawnSync } from "node:child_process";
    import { readFileSync, writeFileSync } from "node:fs";
    const args = process.argv.slice(2);
    const file = args.at(-1);
    const tamper = ${tamper};
    writeFileSync(file, tamper(readFileSync(file, "utf8")));
    const run = spawnSync(process.execPath, [${JSON.stringify(located.bin ?? "")}, ...args], { stdio: "inherit" });
    process.exit(run.status ?? 1);
  `);
