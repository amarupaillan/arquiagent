import { Equipment } from "@arquiagent/ops-schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  classifyEquipment,
  defaultSize,
  EQUIPMENT_KINDS,
  equipmentSolids,
} from "../../src/equipment.ts";
import type { Shape } from "../../src/types.ts";
import { bounds, equipment, LABELS, localPoints, overlap } from "./helpers.ts";

/** Many random cases: on a busy machine they pass the default 5 s. */
const SLOW = 30_000;

const LOOKS = [
  "steel",
  "steel_dark",
  "glass",
  "rubber",
  "burner",
  "white_appliance",
  "counter",
  "unknown",
];

const side = fc.oneof(
  fc.double({ min: 50, max: 5000, noNaN: true }),
  fc.double({ min: 300, max: 1500, noNaN: true }),
  fc.constantFrom(50, 5000),
);
const variants = [
  ...Object.values(LABELS),
  "cocina 1 quemador",
  "cocina 5 quemadores",
  "cocina 99 quemadores",
  "lavafondos 1 taza",
  "lavafondos 40 tazas",
  "refrigerador 1 puerta",
  "refrigerador 4 puertas de vidrio",
  "congelador horizontal",
  "mesa refrigerada 4 puertas",
  "freidora 9 cubas",
  "abatidor 3 puertas",
  "filtro de agua 1 cartucho",
  "filtro de agua 9 cartuchos",
];
const anyPiece = fc
  .record({
    label: fc.constantFrom(...variants),
    w: side,
    d: side,
    height: fc.option(
      fc.oneof(
        fc.double({ min: 1, max: 15_000, noNaN: true }),
        fc.double({ min: 200, max: 2200, noNaN: true }),
        fc.constantFrom(1, 15_000),
      ),
      { nil: undefined },
    ),
    base_z: fc.option(fc.double({ min: -5000, max: 15_000, noNaN: true }), { nil: undefined }),
    mount: fc.option(fc.constantFrom("floor", "counter", "wall", "ceiling"), { nil: undefined }),
    rotation: fc.oneof(
      fc.constantFrom(0, 90, 180, -90),
      fc.double({ min: -360, max: 360, noNaN: true }),
    ),
    x: fc.double({ min: -50_000, max: 50_000, noNaN: true }),
    y: fc.double({ min: -50_000, max: 50_000, noNaN: true }),
  })
  .map(({ label, w, d, x, y, rotation, height, base_z, mount }) =>
    equipment(label, {
      footprint: { w, d },
      position: { x, y },
      rotation,
      ...(height === undefined ? {} : { height }),
      ...(base_z === undefined ? {} : { base_z }),
      ...(mount === undefined ? {} : { mount }),
    }),
  );
const runs = { numRuns: 1500 };
/** The same, with parts taken away or added. */
const builtPiece = fc
  .record({
    eq: anyPiece,
    build: fc.record(
      {
        stand: fc.constantFrom("wall" as const, "base" as const),
        shelf: fc.boolean(),
        splashback: fc.boolean(),
      },
      { requiredKeys: [] },
    ),
  })
  .map(({ eq, build }) => ({ ...eq, build }));

const numbers = (value: unknown): number[] =>
  typeof value === "number"
    ? [value]
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(numbers)
      : [];

function sizes(shape: Shape): number[] {
  if (shape.kind === "group") return shape.shapes.flatMap(sizes);
  if (shape.kind === "prism") {
    const area = shape.footprint.reduce((sum, p, i) => {
      const q = shape.footprint[(i + 1) % shape.footprint.length]!;
      return sum + (p.x * q.y - q.x * p.y) / 2;
    }, 0);
    return [Math.abs(area), shape.z1 - shape.z0];
  }
  const { from, to } = shape;
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  if (shape.kind === "tube") return [length, shape.r0, shape.r1];
  const area = shape.section.reduce((sum, p, i) => {
    const q = shape.section[(i + 1) % shape.section.length]!;
    return sum + (p.s * q.z - q.s * p.z) / 2;
  }, 0);
  return [length, Math.abs(area)];
}

describe("equipmentSolids at any size and rotation", () => {
  it(
    "keeps every part inside footprint × height; only handles and faucets stick out in front",
    () => {
      fc.assert(
        fc.property(anyPiece, (eq) => {
          const { w, d } = eq.footprint;
          const { solids } = equipmentSolids(eq);
          const all = solids.map((s) => ({ s, box: bounds(localPoints(s.shape, eq)) }));
          const base = eq.base_z ?? Math.min(...all.map(({ box }) => box.z[0]));
          const horizontal = eq.label === "congelador horizontal" ? 900 : undefined;
          const height = eq.height ?? horizontal ?? defaultSize(classifyEquipment(eq)).height;
          for (const { s, box } of all) {
            const out = /\/(handle|faucet)/.test(s.id) ? 40 : 0;
            expect(box.x[0], s.id).toBeGreaterThanOrEqual(-w / 2 - 0.01);
            expect(box.x[1], s.id).toBeLessThanOrEqual(w / 2 + 0.01);
            expect(box.y[0], s.id).toBeGreaterThanOrEqual(-d / 2 - 0.01);
            expect(box.y[1], s.id).toBeLessThanOrEqual(d / 2 + out + 0.01);
            expect(box.z[0], s.id).toBeGreaterThanOrEqual(base - 0.01);
            expect(box.z[1], s.id).toBeLessThanOrEqual(base + height + 0.01);
          }
        }),
        runs,
      );
    },
    SLOW,
  );

  it(
    "has only finite, positive parts, 6 to 40 of them, with unique ascii names",
    () => {
      fc.assert(
        fc.property(anyPiece, (eq) => {
          const { solids } = equipmentSolids(eq);
          const ids = solids.map((s) => s.id);
          expect(new Set(ids).size).toBe(ids.length);
          if (classifyEquipment(eq) === "unknown") expect(ids).toHaveLength(1);
          else {
            expect(ids.length).toBeGreaterThanOrEqual(6);
            expect(ids.length).toBeLessThanOrEqual(40);
          }
          for (const s of solids) {
            expect(s.id).toMatch(/^e1\/[a-z0-9_]+$/);
            expect(LOOKS).toContain(s.look);
            expect(numbers(s.shape).every(Number.isFinite), s.id).toBe(true);
            expect(Math.min(...sizes(s.shape)), s.id).toBeGreaterThan(0);
          }
        }),
        runs,
      );
    },
    SLOW,
  );

  it(
    "never lets two parts share volume, so no two faces fight for the same plane",
    () => {
      fc.assert(
        fc.property(anyPiece, (eq) => {
          // Along the axes: turning is checked elsewhere and would only add rounding here.
          const flat = { ...eq, rotation: 0 };
          const parts = equipmentSolids(flat).solids.map((s) => ({
            id: s.id,
            shape: s.shape,
            pts: localPoints(s.shape, flat),
          }));
          parts.forEach((a, i) => {
            for (const b of parts.slice(i + 1)) {
              expect(overlap(a, b), `${eq.label}: ${a.id} with ${b.id}`).toBe(false);
            }
          });
        }),
        { numRuns: 600 },
      );
    },
    SLOW,
  );

  it(
    "is the same every time",
    () => {
      fc.assert(
        fc.property(anyPiece, (eq) => {
          expect(equipmentSolids(structuredClone(eq))).toEqual(equipmentSolids(eq));
        }),
        { numRuns: 200 },
      );
    },
    SLOW,
  );
});

describe("front", () => {
  const front = (rotation: number) => {
    const eq = equipment("refrigerador 1 puerta", { rotation });
    const door = equipmentSolids(eq).solids.find((s) => s.id === "e1/door_1")!;
    const box = bounds(localPoints(door.shape, { ...eq, rotation: 0 }));
    return { x: (box.x[0] + box.x[1]) / 2, y: (box.y[0] + box.y[1]) / 2 };
  };

  it("faces down the screen at 0 and turns clockwise", () => {
    expect(front(0).y).toBeGreaterThan(300);
    expect(front(0).x).toBeCloseTo(0);
    // Clockwise on a page with y down: from the bottom to the left, then up, then right.
    expect(front(90).x).toBeLessThan(-300);
    expect(front(180).y).toBeLessThan(-300);
    expect(front(270).x).toBeGreaterThan(300);
  });

  it.each(EQUIPMENT_KINDS)("%s has what one touches at the front", (kind) => {
    const eq = equipment(LABELS[kind]);
    const touched = equipmentSolids(eq).solids.filter((s) =>
      /\/(door|handle|knob|window|panel|grip|lip)/.test(s.id),
    );
    for (const s of touched) {
      expect(bounds(localPoints(s.shape, eq)).y[1], s.id).toBeGreaterThan(300);
    }
    const plainOnes = [
      "unknown",
      "counter",
      "sink",
      "hand_sink",
      "shelving",
      "tray_trolley",
      "hood",
    ];
    if (!plainOnes.includes(kind) && kind !== "display_case")
      expect(touched.length).toBeGreaterThan(0);
  });
});

describe("details taken from the label", () => {
  const count = (label: string, part: RegExp, over = {}) =>
    equipmentSolids(equipment(label, over)).solids.filter((s) => part.test(s.id)).length;

  it("counts burners, bowls and doors", () => {
    for (const n of [1, 2, 4, 5, 6, 8, 10]) {
      expect(count(`cocina ${n} quemadores`, /\/burner_\d+$/)).toBe(n);
    }
    expect(count("cocina seis platos", /\/burner_\d+$/)).toBe(6);
    expect(count("lavafondos 1 taza", /\/bowl_\d+$/)).toBe(1);
    expect(count("lavafondos 3 tazas", /\/bowl_\d+$/)).toBe(3);
    expect(count("lavafondo doble", /\/bowl_\d+$/)).toBe(2);
    expect(count("refrigerador 4 puertas", /\/door_\d+$/)).toBe(4);
    expect(count("mesa refrigerada 3 puertas", /\/door_\d+$/)).toBe(3);
  });

  it("follows the width when the label says nothing", () => {
    const over = (w: number) => ({ footprint: { w, d: 800 } });
    expect(count("cocina", /\/burner_\d+$/, over(1400))).toBeGreaterThan(
      count("cocina", /\/burner_\d+$/, over(800)),
    );
    expect(count("freidora", /\/oil_\d+$/, over(400))).toBe(1);
  });
});

describe("what is assumed", () => {
  it("flags display sizes and nothing the plan already says", () => {
    const known = equipmentSolids(equipment("freidora", { height: 900, base_z: 0 }));
    expect(known.assumed).toEqual([]);
    expect(known.solids.every((s) => !s.assumed)).toBe(true);
    const guessed = equipmentSolids(equipment("freidora"));
    expect(guessed.assumed).toEqual(["height", "base_z"]);
    expect(guessed.solids.every((s) => s.assumed)).toBe(true);
  });

  it("does not call it a guess when the plan says it stands on the floor", () => {
    expect(equipmentSolids(equipment("freidora", { height: 900, mount: "floor" })).assumed).toEqual(
      [],
    );
  });

  it("draws an unknown piece as an assumed plain box", () => {
    const { solids, assumed } = equipmentSolids(
      equipment("cosa rara", { height: 700, base_z: 0, state: "existing" }),
    );
    expect(assumed).toEqual(["kind"]);
    expect(solids).toHaveLength(1);
    expect(solids[0]).toMatchObject({
      id: "e1/body",
      entity: "e1",
      entity_type: "equipment",
      look: "unknown",
      state: "existing",
      assumed: true,
      shape: { kind: "prism", z0: 0, z1: 700 },
    });
  });
});

describe("ids and hash", () => {
  it("keeps names when the size changes a little, and the hash follows the geometry only", () => {
    const eq = equipment("cocina 6 quemadores");
    const a = equipmentSolids(eq).solids;
    const b = equipmentSolids({ ...eq, footprint: { w: 1210, d: 800 } }).solids;
    const c = equipmentSolids({ ...eq, provisional: false, state: "existing" }).solids;
    expect(b.map((s) => s.id)).toEqual(a.map((s) => s.id));
    expect(b.map((s) => s.hash)).not.toEqual(a.map((s) => s.hash));
    expect(c.map((s) => s.hash)).toEqual(a.map((s) => s.hash));
  });

  it("uses the hash it is given", () => {
    const { solids } = equipmentSolids(equipment("plancha"), { hash: (shape) => shape.kind });
    expect(solids.every((s) => s.hash === s.shape.kind)).toBe(true);
  });

  it("is tested with pieces the plan accepts", () => {
    expect(Equipment.safeParse(equipment("plancha")).success).toBe(true);
  });
});

describe("a piece with parts taken away or added", () => {
  const names = (label: string, build?: Equipment["build"]): string[] =>
    equipmentSolids(
      equipment(label, {
        footprint: { w: 1500, d: 700 },
        height: 900,
        mount: "floor",
        ...(build ? { build } : {}),
      }),
    ).solids.map((s) => s.id.replace(/^e1\//, "").replace(/_\d+$/, ""));
  const has = (all: string[], name: string): boolean => all.some((n) => n.startsWith(name));

  it.each(["mesón", "lavafondos 1 taza"])("%s: as usual it has legs and a shelf", (label) => {
    const all = names(label);
    expect([has(all, "leg"), has(all, "shelf"), has(all, "bracket")]).toEqual([true, true, false]);
  });

  it.each(["mesón", "lavafondos 1 taza"])(
    "%s: off the wall, brackets and nothing below",
    (label) => {
      const all = names(label, { stand: "wall" });
      expect([has(all, "leg"), has(all, "shelf"), has(all, "bracket")]).toEqual([
        false,
        false,
        true,
      ]);
    },
  );

  it.each(["mesón", "freidora", "lavafondos 1 taza"])("%s: closed down to the floor", (label) => {
    const all = names(label, { stand: "base" });
    expect([has(all, "leg"), has(all, "shelf"), has(all, "plinth")]).toEqual([false, false, true]);
  });

  it("without its shelf it keeps the legs", () => {
    const all = names("mesón", { shelf: false });
    expect([has(all, "leg"), has(all, "shelf")]).toEqual([true, false]);
  });

  it("the splashback stands on the back edge of the worktop", () => {
    const eq = equipment("mesón", {
      footprint: { w: 1500, d: 700 },
      height: 900,
      build: { splashback: true },
    });
    const splash = equipmentSolids(eq).solids.find((s) => s.id === "e1/splashback")!;
    const box = bounds(localPoints(splash.shape, eq));
    expect(box.y[0]).toBeCloseTo(-350);
    expect(box.y[1]).toBeLessThan(-320);
    expect(box.z).toEqual([900, 1000]);
  });

  it("a hand sink held by the wall has no column", () => {
    const eq = equipment("lavamanos", { height: 900, build: { stand: "wall" } });
    expect(equipmentSolids(eq).solids.map((s) => s.id)).not.toContain("e1/column");
  });

  it(
    "at any size, the parts stay in place, are positive and never share volume",
    () => {
      fc.assert(
        fc.property(builtPiece, (eq) => {
          const { w, d } = eq.footprint;
          const { solids } = equipmentSolids(eq);
          expect(new Set(solids.map((s) => s.id)).size).toBe(solids.length);
          const all = solids.map((s) => ({ s, box: bounds(localPoints(s.shape, eq)) }));
          for (const { s, box } of all) {
            const out = /\/(handle|faucet)/.test(s.id) ? 40 : 0;
            expect(Math.min(...sizes(s.shape)), s.id).toBeGreaterThan(0);
            expect(box.x[0], s.id).toBeGreaterThanOrEqual(-w / 2 - 0.01);
            expect(box.x[1], s.id).toBeLessThanOrEqual(w / 2 + 0.01);
            expect(box.y[0], s.id).toBeGreaterThanOrEqual(-d / 2 - 0.01);
            expect(box.y[1], s.id).toBeLessThanOrEqual(d / 2 + out + 0.01);
          }
        }),
        runs,
      );
    },
    SLOW,
  );

  it(
    "at any size, no two parts share volume",
    () => {
      fc.assert(
        fc.property(builtPiece, (eq) => {
          const flat = { ...eq, rotation: 0 };
          const parts = equipmentSolids(flat).solids.map((s) => ({
            id: s.id,
            shape: s.shape,
            pts: localPoints(s.shape, flat),
          }));
          parts.forEach((a, i) => {
            for (const b of parts.slice(i + 1)) {
              expect(overlap(a, b), `${eq.label}: ${a.id} with ${b.id}`).toBe(false);
            }
          });
        }),
        { numRuns: 600 },
      );
    },
    SLOW,
  );
});
