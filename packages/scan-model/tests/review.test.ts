import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { AiError } from "@arquiagent/ai-adapter";
import { ScanGeometry, SurveyResultV2 } from "@arquiagent/scan-contract";
import { insidePolygon } from "@arquiagent/scene-core";
import { locateSculta, readParts } from "@arquiagent/scene-core/engine";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { type Answer, EMPTY_ANSWER } from "../src/answer.ts";
import { build } from "../src/build.ts";
import { cacheKey } from "../src/cache.ts";
import { modelFromScan, type ScanInput, type ScanOptions } from "../src/model.ts";
import { JOIN_SLACK_MM, merge, resolve, UNNAMED } from "../src/resolve.ts";
import { cornersOf, project, type Room, toLocal, toRoom } from "../src/room.ts";
import { shellSolids } from "../src/solids.ts";
import { toSurvey } from "../src/survey.ts";
import {
  equipo,
  GOOD,
  kitchen,
  memoryCache,
  MM,
  NO_SCULTA,
  PHOTOS,
  reply,
  room,
  SCALE,
  scripted,
  tempDir,
} from "./helpers.ts";

const go = (
  { ai }: Pick<ReturnType<typeof scripted>, "ai">,
  change: Partial<ScanInput> = {},
  options: Partial<ScanOptions> = {},
) =>
  modelFromScan(
    { geometry: kitchen(), scale: SCALE, photos: PHOTOS, outDir: tempDir(), ...change },
    { ai, meta: { orgId: "org-inventada" }, cache: memoryCache(), ...options },
  );
const names = (glb: Uint8Array) => readParts(glb).map((p) => p.name);
const WALLS = ["m1", "m2", "m3", "m4", "m5", "m6"].map((id) => `muro/${id}`);
type G = ReturnType<typeof kitchen>;
type Box = G["boxes"][number];

/** The real engine, except that it never ends when the script fulfils `when`. */
function stuckEngine(when: string): { bin: string; log: string } {
  const dir = tempDir();
  const [bin, log] = [join(dir, "engine.mjs"), join(dir, "log.txt")];
  writeFileSync(
    bin,
    `import { appendFileSync, readFileSync } from "node:fs";
const script = readFileSync(process.argv.at(-1), "utf8");
if (${when}) {
  appendFileSync(${JSON.stringify(log)}, "x");
  await new Promise(() => setInterval(() => {}, 1000));
}
await import(${JSON.stringify(pathToFileURL(locateSculta()).href)});
`,
  );
  appendFileSync(log, "");
  return { bin, log };
}

describe.skipIf(NO_SCULTA)("special pieces cannot take the room with them", () => {
  const sizes: Record<string, string> = {
    b1: "900, 800, 1700, at=(0,0,850)",
    b2: "2400, 700, 900, at=(0,0,450)",
    b3: "1200, 900, 900, at=(0,0,450)",
    b4: "1600, 1000, 500, at=(0,0,250)",
  };
  const special = (id: string) =>
    equipo([id], "generico", `raro ${id}`, `box(${sizes[id]}) | add(sphere(100, at=(0,0,200)))`);

  it("if the whole room takes too long it is built again without them, and it is said", async () => {
    const { bin } = stuckEngine(`script.includes("sphere(") && script.includes("extrude2d(")`);
    const r = room();
    const resolved = resolve({ ...EMPTY_ANSWER, equipos: ["b1", "b2"].map(special) }, r);
    const built = await build(r, resolved, { preview: false, bin, timeoutMs: 3000 });
    expect(names(built.glb)).toEqual(expect.arrayContaining([...WALLS, "equipo/e1/volumen"]));
    expect([...built.simplified.keys()].sort()).toEqual(["e1", "e2"]);
    expect(built.simplified.get("e1")).toMatch(/tardó más/);
  });

  it("all of them together have a limit of time", async () => {
    const { bin, log } = stuckEngine(`script.includes("sphere(")`);
    const r = room();
    const resolved = resolve({ ...EMPTY_ANSWER, equipos: Object.keys(sizes).map(special) }, r);
    const built = await build(r, resolved, { preview: false, bin, timeoutMs: 3000 });
    expect(built.simplified.size).toBe(4);
    expect(built.simplified.get("e4")).toMatch(/tiempo/);
    // The first one used it all: the others were not even started.
    expect(readFileSync(log, "utf8")).toHaveLength(1);
    expect(names(built.glb)).toEqual(expect.arrayContaining(WALLS));
  });
});

describe("what nobody saw does not get in the way", () => {
  /** 4000 × 3000, with a partition 60 mm thick coming down from the upper wall. */
  const divided = (): Room => {
    const at = [
      [0, 0],
      [0, 3000],
      [2000, 3000],
      [2000, 1000],
      [2060, 1000],
      [2060, 3000],
      [4000, 3000],
      [4000, 0],
    ] as const;
    const g = kitchen();
    g.corners = at.map(([x, y], i) => ({
      ...g.corners[0]!,
      id: `c${i + 1}`,
      x: x / MM,
      y: y / MM,
    }));
    g.walls = at.map((_, i) => ({
      ...g.walls[0]!,
      id: `m${i + 1}`,
      from: `c${i + 1}`,
      to: `c${((i + 1) % at.length) + 1}`,
    }));
    g.openings = [];
    g.boxes = [];
    for (const p of g.photos) p.sees = [];
    return toRoom(ScanGeometry.parse(g), MM);
  };

  it("a thin partition seen from both sides is as thick as it was seen", () => {
    const r = divided();
    const walls = shellSolids(r).filter((s) => s.id.startsWith("muro/"));
    const plan = r.corners.map(({ x, y }) => ({ x, y }));
    for (const { id, shape } of walls) {
      if (shape.kind !== "prism") throw new Error("not a prism");
      const xs = shape.footprint.map((p) => p.x);
      if (id === "muro/m3") expect([Math.min(...xs), Math.max(...xs)]).toEqual([2000, 2060]);
      if (id === "muro/m5") expect([Math.min(...xs), Math.max(...xs)]).toEqual([2000, 2060]);
      // Every wall a little shrunk towards its middle: nothing of it is inside the room.
      const n = shape.footprint.length;
      const middle = shape.footprint.reduce((m, p) => ({ x: m.x + p.x / n, y: m.y + p.y / n }), {
        x: 0,
        y: 0,
      });
      for (const p of shape.footprint) {
        const q = { x: p.x + (middle.x - p.x) * 0.01, y: -(p.y + (middle.y - p.y) * 0.01) };
        expect(insidePolygon(q, plan), `${id} ${q.x} ${q.y}`).toBe(false);
      }
    }
  });

  it.skipIf(NO_SCULTA)("and the engine builds it", async () => {
    const r = divided();
    const built = await build(r, resolve(EMPTY_ANSWER, r), { preview: false });
    expect(built.simplified.size).toBe(0);
    expect(names(built.glb)).toContain("muro/m3");
  });

  it("without a ceiling, an opening higher than usual still has wall over it", () => {
    const r = room((g) => {
      g.ceiling = null;
      g.openings[1] = { ...g.openings[1]!, bottom: 2500 / MM, height: 600 / MM };
    });
    const wall = shellSolids(r).find((s) => s.id === "muro/m5")!;
    expect(wall.shape.kind === "prism" && wall.shape.z1).toBeGreaterThan(3150);
    const usual = shellSolids(room((g) => void (g.ceiling = null)))[0]!;
    expect(usual.shape.kind === "prism" && usual.shape.z1).toBe(2400);
  });
});

describe.skipIf(NO_SCULTA)("an answer that was cut short", () => {
  const BAD: Answer = {
    ...GOOD,
    equipos: [...GOOD.equipos.slice(0, 3), equipo(["b4"], "campana", "rara", "load(1)")],
  };
  const fixed = { ...EMPTY_ANSWER, equipos: [equipo(["b4"], "campana", "campana")] };
  const down = { error: new AiError("USAGE_LIMIT", "x") };

  it("is said, and the next time it goes on from there", async () => {
    const cache = memoryCache();
    const before = await go(scripted(reply(BAD), down), {}, { cache });
    expect(before.ai.stopped).toBe("USAGE_LIMIT");
    expect(before.avisos.join(" ")).toMatch(/se cortó/);

    const again = scripted(reply(fixed), reply(GOOD));
    // Another scale in the meantime does not matter.
    const scale = { ...SCALE, mm_per_unit: MM * 1.1 };
    const after = await go(again, { scale }, { cache });
    expect(again.calls).toHaveLength(1);
    expect(again.calls[0]?.prompt).toContain("Ya respondiste");
    // Its millimetres are the ones of the first time, as in what it had answered.
    expect(again.calls[0]?.prompt).toContain('"largo":4000');
    expect(after.ai).toMatchObject({ cached: false, calls: 1, stopped: null });
    expect(after.avisos).toEqual([]);
    expect(after.equipos.map((e) => e.nombre)).toContain("campana");

    const third = scripted();
    expect((await go(third, {}, { cache })).ai).toMatchObject({ cached: true, stopped: null });
    expect(third.calls).toHaveLength(0);
  });

  it("does not get more rounds or more tokens for having been cut", async () => {
    const cache = memoryCache();
    await go(scripted(reply(BAD), reply(BAD), down), {}, { cache });
    const last = scripted(reply(BAD), reply(BAD), reply(BAD));
    await go(last, {}, { cache });
    expect(last.calls).toHaveLength(1);
    // Its three rounds are over: it is not asked any more.
    expect((await go(last, {}, { cache })).ai.cached).toBe(true);

    const other = memoryCache();
    const options = { cache: other, maxTokens: 60_000 };
    await go(scripted(reply(BAD, 40_000, 10_000)), {}, options);
    const none = scripted(reply(fixed));
    expect((await go(none, {}, options)).ai.stopped).toBe("TOKEN_LIMIT");
    expect(none.calls).toHaveLength(0);
  });
});

describe("joining turned boxes", () => {
  const pair = (width: number, angle: number, gap = 0): Room =>
    room((g) => {
      const base = g.boxes[0] as Box;
      const box = (id: string, x: number, w: number, a: number): Box => ({
        ...base,
        id,
        center: { x: x / MM, y: 1, z: 0 },
        width: w / MM,
        depth: 700 / MM,
        height: 0.7,
        angle: a,
        photos: [],
      });
      g.boxes = [box("b1", 1000, 600, 0), box("b2", 1300 + gap + width / 2, width, angle)];
      for (const p of g.photos) p.sees = [];
    });
  const joined: Answer = { ...EMPTY_ANSWER, equipos: [equipo(["b1", "b2"], "meson", "largo")] };
  /** How far the farthest corner of the result is from the nearest scanned box. */
  const beyond = (r: Room): number | null => {
    const [piece] = resolve(joined, r).equipment;
    if (piece?.nombre !== "largo") return null;
    const out = (p: { x: number; y: number; z: number }) =>
      Math.min(
        ...r.boxes.map((b) => {
          const q = toLocal(b, p);
          return Math.max(Math.abs(q.x) - b.width / 2, Math.abs(q.y) - b.depth / 2);
        }),
      );
    return Math.max(...cornersOf(piece.box).map(out));
  };

  it("does not go out of the boxes that were scanned more than the slack", () => {
    expect(beyond(pair(2400, 5))).toBeNull();
    expect(beyond(pair(2400, 0))).toBeCloseTo(0);
    let some = 0;
    fc.assert(
      fc.property(
        fc.integer({ min: 100, max: 3000 }),
        fc.double({ min: -5, max: 5, noNaN: true }),
        fc.integer({ min: -50, max: 220 }),
        (width, angle, gap) => {
          const far = beyond(pair(width, angle, gap));
          if (far !== null) some += 1;
          expect(far ?? 0).toBeLessThan(JOIN_SLACK_MM + 1);
        },
      ),
      { numRuns: 300 },
    );
    expect(some).toBeGreaterThan(30);
  });

  it("the error of the depth says how much was added by straightening them", () => {
    const straight = resolve(joined, pair(800, 0)).equipment[0]!.box;
    const turned = resolve(joined, pair(800, 5)).equipment[0]!.box;
    expect(straight.error.depth).toBeCloseTo(10);
    const added = turned.depth - 700;
    expect(added).toBeGreaterThan(50);
    expect(turned.error.depth).toBeGreaterThanOrEqual(added);
  });
});

describe("the result fits in the contract", () => {
  const many = (count: number) => (g: G) => {
    const base = g.boxes[0] as Box;
    g.boxes = Array.from({ length: count }, (_, i) => ({
      ...base,
      id: `b${i + 1}`,
      center: { x: 0.2 + (i % 12) * 0.15, y: 0.2 + Math.floor(i / 12) * 0.15, z: 0 },
      width: 0.1,
      depth: 0.1,
      photos: [],
    }));
    for (const p of g.photos) p.sees = [];
  };
  const example = JSON.parse(
    readFileSync(
      new URL("../../scan-contract/fixtures/result-v2-l-kitchen.json", import.meta.url),
      "utf8",
    ),
  ) as object;

  it("a cut that would leave more than 200 pieces is refused", () => {
    const r = room(many(198));
    const partir = ["b1", "b2"].map((bulto) => ({
      bulto,
      lado: "ancho" as const,
      cortes: [0.4, 0.7],
    }));
    const resolved = resolve({ ...EMPTY_ANSWER, partir }, r);
    expect(resolved.equipment).toHaveLength(200);
    expect(resolved.faults.map((f) => f.message).join(" ")).toMatch(/b2.*más de 200/);
    const part = toSurvey(r, resolved, SCALE);
    expect(SurveyResultV2.safeParse({ ...example, ...part }).success).toBe(true);
  });

  it.skipIf(NO_SCULTA)("many warnings are summed up, and none is too long", async () => {
    const geometry = kitchen();
    many(60)(geometry);
    const long = `${"b".repeat(50)}`;
    const bad: Answer = {
      ...GOOD,
      equipos: Array.from({ length: 5 }, (_, i) =>
        equipo(
          Array.from({ length: 6 }, (_, j) => `${j}${i}${long}`.slice(0, 50)),
          "meson",
          "x".repeat(80),
        ),
      ),
      instalaciones: [],
    };
    const model = await go(scripted(reply(bad), reply(bad), reply(bad)), { geometry });
    expect(model.avisos.length).toBeLessThanOrEqual(50);
    expect(model.avisos.at(-1)).toMatch(/\d+ avisos más/);
    const { equipos, instalaciones, vanos, avisos } = model;
    const result = { ...example, equipos, instalaciones, vanos, avisos };
    expect(SurveyResultV2.safeParse(result).success).toBe(true);
  });

  it("its ids are in lower case, whatever the scan calls things", () => {
    const { equipos, instalaciones } = toSurvey(room(), resolve(GOOD, room()), SCALE);
    for (const { id } of [...equipos, ...instalaciones]) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
    }
  });
});

describe("a correction that leaves something out", () => {
  const known = new Set(["b1", "b2", "b3", "b4"]);
  const correct = (before: Answer, after: Partial<Answer>) => {
    const { faults } = resolve(before, room());
    const merged = merge(before, { ...EMPTY_ANSWER, ...after }, faults, known);
    return { merged, names: resolve(merged, room()).equipment.map((e) => e.nombre) };
  };

  it("does not take away a good name", () => {
    const rare = equipo(["b4"], "campana", "campana mural", "load(1)");
    const special = { ...GOOD, equipos: [...GOOD.equipos.slice(0, 3), rare] };
    expect(correct(special, {}).names).toContain("campana mural");

    const twice = { ...GOOD, equipos: [...GOOD.equipos, equipo(["b1"], "meson", "otro")] };
    expect(correct(twice, {}).names).toContain("horno convector");

    const ghost = equipo(["b4", "b9"], "campana", "campana mural");
    const wrong = { ...GOOD, equipos: [...GOOD.equipos.slice(0, 3), ghost] };
    expect(correct(wrong, {}).names).toContain("campana mural");
  });

  it("keeps a cut, and the other piece of it, when only one piece is corrected", () => {
    const before: Answer = {
      ...GOOD,
      partir: [{ bulto: "b2", lado: "ancho", cortes: [0.5] }],
      equipos: [
        GOOD.equipos[0]!,
        ...GOOD.equipos.slice(2),
        equipo(["b2/1"], "lavafondos", "lavafondos", "load(1)"),
        equipo(["b2/2"], "meson", "mesón liso"),
      ],
    };
    const { merged, names } = correct(before, {
      equipos: [equipo(["b2/1"], "lavafondos", "lavafondos")],
    });
    expect(names).toEqual(expect.arrayContaining(["lavafondos", "mesón liso"]));
    expect(resolve(merged, room()).faults).toEqual([]);
    // And it can still say that there was nothing to cut.
    const whole = correct(before, { equipos: [equipo(["b2"], "meson", "entero")] });
    expect(resolve(whole.merged, room()).faults).toEqual([]);
    expect(whole.names).toHaveLength(4);
  });
});

it("a mark on the floor behind a wall is refused", () => {
  const r = room((g) => {
    // From the narrow part, looking down across the inner corner of the L.
    g.photos[0]!.position = { x: 500 / MM, y: 3800 / MM, z: 1600 / MM };
    g.photos[0]!.rotation = [0.5, -0.5, 0.5, -0.5];
  });
  const mark = (x: number, y: number) => {
    const { u, v } = project(r.photos[0]!, { x, y, z: 0 })!;
    const instalaciones = [{ tipo: "desague" as const, en: "piso", foto: "f1", u, v }];
    return resolve({ ...EMPTY_ANSWER, instalaciones }, r).installations;
  };
  // (3500, 2300) is floor of the room, but m3 and m4 are in between.
  expect(mark(3500, 2300)).toEqual([]);
  expect(mark(2500, 3500)).toHaveLength(1);
});

it.skipIf(NO_SCULTA)("tells the AI where each box is in each photo", async () => {
  const ai = scripted(reply(GOOD));
  await go(ai);
  const text = ai.calls[0]!.prompt;
  const told = JSON.parse(text.slice(text.indexOf("{"))) as {
    fotos: { donde: Record<string, number[]> }[];
  };
  // b3 is 1200 wide in front of f1, a bit to its left.
  const r = room();
  const seen = cornersOf(r.boxes[2]!).map((p) => project(r.photos[0]!, p)!);
  const left = Math.max(0, Math.min(...seen.map((p) => p.u)));
  expect(told.fotos[0]?.donde["b3"]?.[0]).toBeCloseTo(left, 1);
  expect(told.fotos[0]?.donde["b3"]?.[2]).toBeCloseTo(Math.max(...seen.map((p) => p.u)), 1);
});

it("changing what is asked asks again", async () => {
  const key = cacheKey(kitchen(), PHOTOS, "m");
  for (const change of [{ SYSTEM: "otro" }, { SCHEMA: { type: "object" } }]) {
    vi.resetModules();
    vi.doMock("../src/prompt.ts", async (original) => ({
      ...(await original<object>()),
      ...change,
    }));
    const fresh = await import("../src/cache.ts");
    expect(fresh.cacheKey(kitchen(), PHOTOS, "m")).not.toBe(key);
    vi.doUnmock("../src/prompt.ts");
  }
});

it("a name is never cut in the middle of a letter, and fits", () => {
  // Letters of two units each, out of step with the limit.
  const name = `a${"𝒞".repeat(39)}`;
  const { equipment, faults } = resolve(
    { ...EMPTY_ANSWER, equipos: [equipo(["b1"], "horno", name, "load(1)")] },
    room(),
  );
  const said = [equipment[0]!.nombre, ...faults.map((f) => f.message)];
  for (const text of said) expect(text).not.toMatch(/\p{Cs}/u);
  expect(equipment[0]!.nombre.length).toBeLessThanOrEqual(80);
  const accent = resolve(
    { ...EMPTY_ANSWER, equipos: [equipo(["b1"], "meson", "mesón".normalize("NFD"))] },
    room(),
  );
  expect(accent.equipment[0]?.nombre).toBe("mesón");
  expect(accent.equipment[1]?.nombre).toBe(UNNAMED);
});

it.skipIf(NO_SCULTA)("a sink has the bowls that the AI counted, from a closed list", async () => {
  const { Answer: Schema } = await import("../src/answer.ts");
  const sink = (tazas?: unknown) => ({
    ...EMPTY_ANSWER,
    equipos: [{ ...equipo(["b2"], "lavafondos", "x"), ...(tazas !== undefined && { tazas }) }],
  });
  for (const wrong of [0, 5, 1.5, "2", 1e9])
    expect(Schema.safeParse(sink(wrong)).success).toBe(false);
  const r = room();
  const bowls = async (tazas?: number) => {
    const built = await build(r, resolve(Schema.parse(sink(tazas)), r), { preview: false });
    expect([...built.simplified]).toEqual([]);
    return names(built.glb).filter((n) => /\/bowl_\d$/.test(n)).length;
  };
  for (const n of [1, 2, 3, 4]) expect(await bowls(n)).toBe(n);
  expect(await bowls()).toBe(3);
});
