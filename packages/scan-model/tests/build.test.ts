import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { locateSculta, readParts, type Part } from "@arquiagent/scene-core/engine";
import { describe, expect, it } from "vitest";
import { type Answer, EMPTY_ANSWER, TEMPLATES } from "../src/answer.ts";
import { build, SPECIAL_SLACK_MM } from "../src/build.ts";
import { resolve } from "../src/resolve.ts";
import { type Room, type RoomBox, toLocal } from "../src/room.ts";
import { shellSolids, TEMPLATE_SLACK_MM } from "../src/solids.ts";
import { equipo, GOOD, NO_SCULTA, room, tempDir } from "./helpers.ts";

/** Points of a piece in the axes of the scan, mm. */
const points = ({ positions }: Part) =>
  Array.from({ length: positions.length / 3 }, (_, i) => ({
    x: positions[i * 3] ?? NaN,
    y: -(positions[i * 3 + 1] ?? NaN),
    z: positions[i * 3 + 2] ?? NaN,
  }));

function inside(part: Part, box: RoomBox, name: string): void {
  for (const p of points(part).map((q) => toLocal(box, q))) {
    expect(Math.abs(p.x), name).toBeLessThan(box.width / 2 + 1);
    expect(p.y, name).toBeLessThan(box.depth / 2 + 1);
    expect(p.y, name).toBeGreaterThan(-box.depth / 2 - TEMPLATE_SLACK_MM);
    expect(p.z, name).toBeGreaterThan(-1);
    expect(p.z, name).toBeLessThan(box.height + 1);
  }
}

const make = async (answer: Answer, r: Room = room(), k = 1) => {
  const resolved = resolve(answer, r, k);
  const built = await build(r, resolved, { preview: false, k });
  return { resolved, built, parts: new Map(readParts(built.glb).map((p) => [p.name, p])) };
};

/** Every wall against the scan itself, without going through the code that drew it. */
function checkWalls(r: Room, parts: ReadonlyMap<string, Part>): void {
  const near = (part: Part, p: { x: number; y: number; z: number }) =>
    points(part).some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1);
  for (const wall of r.walls) {
    const part = parts.get(`muro/${wall.id}`)!;
    expect(part, wall.id).toBeDefined();
    const top = r.ceiling ?? 2400;
    const on = (s: number, z: number) => ({
      x: wall.a.x + ((wall.b.x - wall.a.x) * s) / wall.length,
      y: wall.a.y + ((wall.b.y - wall.a.y) * s) / wall.length,
      z,
    });
    for (const s of [0, wall.length]) {
      for (const z of [0, top]) expect(near(part, on(s, z)), `${wall.id} ${s} ${z}`).toBe(true);
    }
    for (const o of r.openings.filter((v) => v.wall === wall.id)) {
      for (const s of [o.offset, o.offset + o.width]) {
        for (const z of [o.bottom, o.bottom + o.height]) {
          expect(near(part, on(s, z)), `${o.id} ${s} ${z}`).toBe(true);
        }
      }
    }
    // Nothing of a wall is inside the room.
    for (const p of points(part)) {
      const d = { x: (wall.b.x - wall.a.x) / wall.length, y: (wall.b.y - wall.a.y) / wall.length };
      expect((p.y - wall.a.y) * d.x - (p.x - wall.a.x) * d.y).toBeGreaterThan(-1);
    }
  }
}

/** The kitchen turned, so that nothing is at a right angle to the axes. */
const crooked = () =>
  room((g) => {
    const t = (17 * Math.PI) / 180;
    const turn = <P extends { x: number; y: number }>(p: P): P => ({
      ...p,
      x: p.x * Math.cos(t) - p.y * Math.sin(t),
      y: p.x * Math.sin(t) + p.y * Math.cos(t),
    });
    g.corners = g.corners.map(turn);
    g.boxes = g.boxes.map((b) => ({ ...b, center: turn(b.center), angle: b.angle + 17 }));
  });

describe.skipIf(NO_SCULTA)("the room, built by Sculta (AC-C5)", () => {
  it.each([
    ["straight", room],
    ["turned 17 degrees", crooked],
  ])("the L kitchen, %s: everything is there and in its place", async (_, scan) => {
    const r = scan();
    const { resolved, built, parts } = await make({ ...GOOD, instalaciones: [] }, r);
    expect(built.simplified.size).toBe(0);
    checkWalls(r, parts);
    expect([...parts.keys()]).toEqual(expect.arrayContaining(["piso", "cielo"]));
    for (const { id, box } of resolved.equipment) {
      const own = [...parts].filter(([name]) => name.startsWith(`equipo/${id}/`));
      expect(own.length, id).toBeGreaterThan(3);
      for (const [name, part] of own) {
        inside(part, box, name);
      }
    }
  });

  it("the front of each piece looks where the scan says", async () => {
    const { resolved, parts } = await make(GOOD);
    const { id, box } = resolved.equipment[0]!;
    const doors = [...parts].filter(
      ([n]) => n.startsWith(`equipo/${id}/`) && /door|handle/.test(n),
    );
    expect(doors.length).toBeGreaterThan(0);
    for (const [name, part] of doors) {
      const y = points(part).map((p) => toLocal(box, p).y);
      expect(y.reduce((a, b) => a + b, 0) / y.length, name).toBeLessThan(0);
    }
  });

  it("marks are on their wall, inside the room, and on the floor", async () => {
    const { resolved, parts } = await make({
      ...GOOD,
      instalaciones: [
        ...GOOD.instalaciones,
        { tipo: "desague", en: "piso", foto: "f1", u: 0.5, v: 0.95 },
      ],
    });
    expect(resolved.faults).toEqual([]);
    const [gas, drain] = ["instalacion/i1", "instalacion/i2"].map((n) => points(parts.get(n)!));
    expect(Math.max(...gas!.map((p) => p.y))).toBeCloseTo(4000, 0);
    expect(Math.min(...gas!.map((p) => p.y))).toBeCloseTo(3970, 0);
    expect(Math.min(...drain!.map((p) => p.z))).toBeCloseTo(0, 0);
  });

  it("without a ceiling the walls are still there", async () => {
    const r = room((g) => void (g.ceiling = null));
    const { parts } = await make(EMPTY_ANSWER, r);
    checkWalls(r, parts);
    expect(parts.has("cielo")).toBe(false);
  });

  it("a wall whose openings cannot be cut is still there, whole, and it is said", async () => {
    const bin = join(tempDir(), "engine.mjs");
    // The real engine, but it refuses every script with a cut.
    writeFileSync(
      bin,
      `import { readFileSync } from "node:fs";
if (readFileSync(process.argv.at(-1), "utf8").includes("cut(")) {
  console.log(JSON.stringify({ ok: false, error: "no" }));
  process.exit(1);
}
await import(${JSON.stringify(pathToFileURL(locateSculta()).href)});
`,
    );
    const r = room();
    const built = await build(r, resolve(EMPTY_ANSWER, r), { preview: false, bin });
    const names = readParts(built.glb).map((p) => p.name);
    for (const { id } of r.walls) expect(names).toContain(`muro/${id}`);
    const cut = new Set(r.openings.map((o) => `muro/${o.wall}`));
    expect(new Set(built.simplified.keys())).toEqual(cut);
  });

  it("ids of the scan that look like ours do not get mixed up", async () => {
    const r = room((g) => {
      g.walls[0]!.id = "piso";
      g.boxes[0]!.id = "e2";
      for (const p of g.photos) p.sees = [];
    });
    const { parts } = await make(EMPTY_ANSWER, r);
    expect(parts.has("muro/piso") && parts.has("piso")).toBe(true);
  });

  it.each([90, 91, 94])(
    "a sink next to a long wall, turned %i degrees, keeps its shape (Sculta reuses meshes)",
    async (angle) => {
      const r = room((g) => {
        Object.assign(g.boxes[0]!, { width: 0.72, depth: 0.52, height: 0.704, angle });
        g.boxes[0]!.center = { x: 0.256, y: 1.44, z: 0 };
        g.boxes = g.boxes.slice(0, 1);
        for (const p of g.photos) p.sees = [];
      });
      const equipos = [equipo([r.boxes[0]!.id], "lavafondos", "x")];
      const { built } = await make({ ...EMPTY_ANSWER, equipos }, r);
      expect([...built.simplified]).toEqual([]);
    },
  );

  it("every template fits in its box, tiny, usual or huge, and turned", async () => {
    const sizes = [
      [0.05, 0.05, 0.4],
      [0.3, 0.9, 0.06],
      [0.8, 0.6, 0.7],
      [2.6, 1.2, 1.9],
    ] as const;
    const wanted = TEMPLATES.flatMap((plantilla) => sizes.map((size) => ({ plantilla, size })));
    const r = room((g) => {
      const base = g.boxes[0]!;
      g.boxes = wanted.map(({ size: [width, depth, height] }, i) => ({
        ...base,
        id: `b${i}`,
        width,
        depth,
        height,
        angle: i * 37 - 180 * Math.floor((i * 37) / 180),
        photos: [],
      }));
      for (const p of g.photos) p.sees = [];
    });
    const equipos = wanted.map(({ plantilla }, i) => equipo([`b${i}`], plantilla, "x"));
    const { resolved, built, parts } = await make({ ...EMPTY_ANSWER, equipos }, r);
    expect([...built.simplified]).toEqual([]);
    for (const { id, box } of resolved.equipment) {
      const own = [...parts].filter(([name]) => name.startsWith(`equipo/${id}/`));
      expect(own.length).toBeGreaterThan(0);
      for (const [name, part] of own) inside(part, box, name);
    }
  });
});

describe.skipIf(NO_SCULTA)("special pieces, built by Sculta (AC-C4)", () => {
  const withSpecial = (especial: string): Answer => ({
    ...GOOD,
    instalaciones: [],
    equipos: [equipo(["b1"], "generico", "raro", especial), ...GOOD.equipos.slice(1)],
  });
  /** b1 is 900 × 800 × 1700. A step at the front, on its left: not the same any way it is turned. */
  const STEP =
    "box(900, 800, 1700, at=(0, 0, 850)) | cut(box(400, 400, 1000, at=(-350, -300, 1500)))";

  it("is built in its place and looks the right way", async () => {
    const { resolved, built, parts } = await make(withSpecial(STEP));
    expect(built.simplified.size).toBe(0);
    const local = points(parts.get("equipo/e1/volumen")!).map((p) =>
      toLocal(resolved.equipment[0]!.box, p),
    );
    const top = local.filter((p) => p.z > 1699);
    expect(top.some((p) => p.x < -440 && p.y < -390)).toBe(false);
    expect(top.some((p) => p.x > 440 && p.y < -390)).toBe(true);
    expect(top.some((p) => p.x < -440 && p.y > 390)).toBe(true);
  });

  it("grows with the scale", async () => {
    const k = 1.2;
    const base = room();
    const r: Room = {
      ...base,
      boxes: base.boxes.map((b) => ({
        ...b,
        center: { x: b.center.x * k, y: b.center.y * k, z: b.center.z * k },
        width: b.width * k,
        depth: b.depth * k,
        height: b.height * k,
      })),
    };
    const { built, parts } = await make(withSpecial(STEP), r, k);
    expect(built.simplified.size).toBe(0);
    const zs = points(parts.get("equipo/e1/volumen")!).map((p) => p.z);
    expect(Math.max(...zs)).toBeCloseTo(2040, 0);
  });

  it.each([
    [
      "goes out of its box",
      `box(${900 + 2 * SPECIAL_SLACK_MM + 4}, 800, 1700, at=(0,0,850))`,
      /se sale de su ancho/,
    ],
    ["goes under the floor", "box(900, 800, 1700)", /se sale de su alto/],
    ["is far away", "box(900, 800, 1700, at=(9000,0,850))", /se sale/],
    ["is too small for its box", "box(100, 800, 1700, at=(0,0,850))", /no llena/],
    ["ends up empty", "box(900,800,1700,at=(0,0,850)) | cut(box(2000,2000,4000))", /rechazó/],
    ["crosses itself", "extrude2d([(0,0),(400,400),(400,0),(0,400)], 0, 1700)", /./],
  ])("one that %s becomes a plain volume, and the reason is said", async (_, text, why) => {
    const r = room();
    const { built, parts } = await make(withSpecial(text), r);
    expect(built.simplified.get("e1")).toMatch(why);
    const xs = points(parts.get("equipo/e1/volumen")!).map((p) => p.x);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([0, 800]);
    checkWalls(r, parts);
  });
});

describe("walls", () => {
  it("each one carries its openings, and only its own", () => {
    const cuts = shellSolids(room()).map((s) =>
      s.shape.kind === "prism" ? [s.id, ...(s.shape.cuts ?? []).map((c) => c.id)] : [],
    );
    expect(cuts).toContainEqual(["muro/m6", "vano/v1"]);
    expect(cuts).toContainEqual(["muro/m5", "vano/v2"]);
    expect(cuts).toContainEqual(["muro/m1"]);
  });
});

it("Sculta stays outside: nothing here imports it or depends on it (GPL-3.0)", () => {
  const text = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  expect(text).not.toMatch(/sculta/i);
});
