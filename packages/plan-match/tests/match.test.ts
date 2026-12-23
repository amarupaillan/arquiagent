import type { Op } from "@arquiagent/ops-schema";
import { type Doc, emptyDoc, interiorRooms } from "@arquiagent/plan-core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type Difference,
  differencesOf,
  fitSurvey,
  place,
  type Placement,
  type Pose,
  propose,
} from "../src/index.ts";
import { ELL, hole, kitchen, moveLeftWall, must, piece, RECT, scanned, walls } from "./kitchen.ts";

const placed = (survey: Doc, plan: Doc, room?: string): Placement => {
  const fit = fitSurvey(survey, plan, { room });
  if (fit.status !== "placed") throw new Error(`${fit.status}: ${fit.message}`);
  return fit.placement;
};
const compare = (survey: Doc, plan: Doc): Difference[] =>
  differencesOf(survey, plan, placed(survey, plan));
const clear = (list: readonly Difference[]) => list.filter(({ sure }) => sure === "clear");
const accept = (plan: Doc, list: readonly Difference[]) => {
  const done = propose(
    plan,
    list,
    list.filter(({ choices }) => choices.length > 0).map(({ id }) => ({ id, choice: 0 })),
  );
  if (!done.ok) throw new Error(`${done.id}: ${done.message}`);
  return done;
};

const anyPose = fc
  .record({
    angle: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    x: fc.integer({ min: -30_000, max: 30_000 }),
    y: fc.integer({ min: -30_000, max: 30_000 }),
  })
  .map(({ angle, x, y }): Pose => ({ angle, shift: { x, y } }));
/** Repeatable noise of up to `size` millimetres. */
const noise = (seed: number, size: number) => {
  let state = seed;
  return () => {
    state = (state * 16_807 + 11) % 2_147_483_647;
    return ((state / 2_147_483_647) * 2 - 1) * size;
  };
};

/** Where a point of the real kitchen ends after the scan was moved and put back. */
const drift = (plan: Doc, scan: Pose, back: Pose): number =>
  Math.max(
    ...Object.values(plan.walls).map(({ a }) => {
      const p = place(place(a, scan), back);
      return Math.hypot(p.x - a.x, p.y - a.y);
    }),
  );

describe("putting one plan over the other", () => {
  it("finds the place from any turn and any corner, with the error of a camera", () => {
    const plan = kitchen();
    fc.assert(
      fc.property(anyPose, fc.integer({ min: 1, max: 1e6 }), (pose, seed) => {
        const survey = scanned(plan, { pose, shake: noise(seed, 12) });
        expect(drift(plan, pose, placed(survey, plan).pose)).toBeLessThan(30);
      }),
      { numRuns: 60 },
    );
  });

  it("warns every time that there is more than one answer", () => {
    const rect = must(emptyDoc(), walls(RECT));
    const square = must(
      emptyDoc(),
      walls([
        [0, 0],
        [3000, 0],
        [3000, 3000],
        [0, 3000],
      ]),
    );
    fc.assert(
      fc.property(anyPose, fc.integer({ min: 1, max: 1e6 }), (pose, seed) => {
        for (const [plan, count] of [
          [rect, 2],
          [square, 4],
        ] as const) {
          const fit = fitSurvey(scanned(plan, { pose, shake: noise(seed, 8) }), plan);
          expect(fit.status).toBe("ask");
          if (fit.status === "ask") expect(fit.placements).toHaveLength(count);
        }
      }),
      { numRuns: 40 },
    );
  });

  it("a door is enough to choose, and without it in the plan it asks again", () => {
    const bare = must(emptyDoc(), walls(RECT));
    const plan = must(bare, [hole("o1", "w1", 600, 900)]);
    const pose = { angle: 2, shift: { x: 700, y: -300 } };
    const survey = scanned(plan, { pose });
    expect(drift(plan, pose, placed(survey, plan).pose)).toBeLessThan(5);
    expect(fitSurvey(survey, bare).status).toBe("ask");
  });

  it("never mirrors", () => {
    const plan = kitchen();
    const mirrored = must(
      emptyDoc(),
      walls(ELL.map(([x, y]): [number, number] => [-x, y]).reverse()),
    );
    const fit = fitSurvey(scanned(mirrored), plan);
    expect(fit.status === "placed" && fit.placement.score > 0.9).toBe(false);
  });

  it("a wrong size is told, not hidden, and one wall in another place is not a wrong size", () => {
    const plan = kitchen();
    for (const grow of [0.93, 1.05, 1.12]) {
      const fit = fitSurvey(
        scanned(plan, { grow, pose: { angle: 1, shift: { x: 9, y: 9 } } }),
        plan,
      );
      expect(fit.status, String(grow)).toBe("scale");
      if (fit.status === "scale") expect(fit.ratio).toBeCloseTo(grow, 1);
    }
    const longer = must(plan, [{ op: "wall.move", id: "w2", delta: { x: 200, y: 0 } }]);
    expect(fitSurvey(scanned(longer), plan).status).toBe("placed");
  });

  it("finds the room among many, or the one that the person touched", () => {
    const rooms = Array.from({ length: 30 }, (_, i): Op[] => {
      const x = (i % 6) * 9000;
      const y = Math.floor(i / 6) * 9000;
      const w = 3000 + i * 90;
      const d = 5900 - i * 70;
      return walls(
        [
          [x, y],
          [x + w, y],
          [x + w, y + d],
          [x + w - 900, y + d],
          [x + w - 900, y + d - 800],
          [x, y + d - 800],
        ],
        i * 6 + 1,
      );
    });
    const plan = must(emptyDoc(), rooms.flat());
    const real = must(emptyDoc(), rooms[17] as Op[]);
    const start = performance.now();
    const found = placed(scanned(real, { pose: { angle: 0.4, shift: { x: 1, y: 2 } } }), plan);
    expect(performance.now() - start).toBeLessThan(10_000);
    const target = interiorRooms(plan).find(({ wall_ids }) => wall_ids.includes("w103"));
    expect(found.room).toBe(target?.id);
    expect(placed(scanned(real), plan, target?.id).room).toBe(target?.id);
  });

  it("something else is not placed", () => {
    const other = must(
      emptyDoc(),
      walls([
        [0, 0],
        [12_000, 0],
        [12_000, 1500],
        [0, 1500],
      ]),
    );
    expect(fitSurvey(scanned(other), kitchen()).status).toBe("none");
    expect(fitSurvey(emptyDoc(), kitchen()).status).toBe("none");
    expect(fitSurvey(scanned(kitchen()), emptyDoc()).status).toBe("none");
  });
});

describe("differences", () => {
  it("the same kitchen has none", () => {
    const plan = kitchen();
    fc.assert(
      fc.property(anyPose, fc.integer({ min: 1, max: 1e6 }), (pose, seed) => {
        expect(compare(scanned(plan, { pose, shake: noise(seed, 8) }), plan)).toEqual([]);
      }),
      { numRuns: 40 },
    );
  });

  it("a door out, a wall moved and one more piece: those three and nothing else", () => {
    const real = kitchen();
    const plan = must(moveLeftWall(real, -150), [
      { op: "opening.delete", id: "o3" },
      { op: "equipment.remove", id: "e2" },
    ]);
    fc.assert(
      fc.property(anyPose, fc.integer({ min: 1, max: 1e6 }), (pose, seed) => {
        const list = compare(scanned(real, { pose, shake: noise(seed, 8) }), plan);
        expect(list.map(({ kind, how, sure }) => `${kind} ${how} ${sure}`).sort()).toEqual([
          "equipment added clear",
          "opening added clear",
          "wall changed clear",
        ]);
        expect(list.find(({ kind }) => kind === "wall")?.plan).toEqual(["w6"]);
      }),
      { numRuns: 40 },
    );
  });

  it("accepting everything leaves the plan like the kitchen, and the original untouched", () => {
    const real = kitchen();
    const plan = must(moveLeftWall(real, -150), [
      { op: "opening.delete", id: "o3" },
      { op: "opening.set", id: "o1", patch: { width: 1200 } },
      { op: "opening.set", id: "o2", patch: { width: 900, head: null } },
      { op: "equipment.move", id: "e1", position: { x: 1700, y: 600 }, rotation: 0 },
      { op: "equipment.remove", id: "e2" },
      { op: "level.set", patch: { ceiling_h: null } },
    ]);
    const before = structuredClone(plan);
    fc.assert(
      fc.property(anyPose, (pose) => {
        const survey = scanned(real, { pose });
        const done = accept(plan, compare(survey, plan));
        expect(plan).toEqual(before);
        expect(must(plan, done.ops)).toEqual(done.doc);
        expect(done.check).toEqual([]);
        expect(compare(survey, done.doc)).toEqual([]);
        expect(done.doc.level.ceiling_h).toBe(2600);
        expect(done.doc.facts["level.ceiling_h"]?.ref).toBe("levanta:v1");
      }),
      { numRuns: 30 },
    );
  });

  it("a door that nobody spoke of stays in place when its wall gets longer or shorter", () => {
    const plan = kitchen();
    for (const by of [-300, 300]) {
      const real = must(emptyDoc(), [
        ...walls([[by, 0], ELL[1], ELL[2], ELL[3], ELL[4], [by, 4500]]),
        hole("o1", "w1", 4200 - by, 900),
        hole("o2", "w6", 1500, 1200, "window"),
        hole("o3", "w5", 600, 800),
      ]);
      const list = compare(scanned(real), plan).filter(({ kind }) => kind === "wall");
      expect(list.map(({ text }) => text)).toEqual([
        `El muro de 4,35 m está 30 cm más ${by > 0 ? "adentro" : "afuera"} que en el plano.`,
      ]);
      const { doc } = accept(plan, list);
      expect(doc.walls.w6?.a.x).toBeCloseTo(by, 0);
      expect((doc.walls.w1?.a.x ?? 0) + (doc.openings.o1?.offset ?? 0)).toBeCloseTo(4200, 0);
    }
  });

  it("when nothing says which of two walls it is, it says so and offers the two", () => {
    // The L places it; nothing hangs from the two walls that face each other at the ends.
    const real = must(emptyDoc(), [...walls(RECT), hole("o1", "w2", 400, 900)]);
    const plan = must(emptyDoc(), [
      ...walls([
        [0, 0],
        [5200, 0],
        [5200, 3000],
        [0, 3000],
      ]),
      hole("o1", "w2", 400, 900),
    ]);
    const list = compare(scanned(real), plan);
    expect(list).toHaveLength(1);
    expect(list[0]?.text).toContain("20 cm menos que en el plano. No sé cuál está corrido.");
    expect(list[0]?.choices.length).toBe(2);
    for (const choice of [0, 1]) {
      const done = propose(plan, list, [{ id: list[0]?.id ?? "", choice }]);
      expect(done.ok && compare(scanned(real), done.doc)).toEqual([]);
    }
  });

  it("what could be the error of the camera is told apart, and proposes nothing", () => {
    const real = moveLeftWall(kitchen(), 100);
    const [only, ...rest] = compare(scanned(real, { error: 35 }), kitchen());
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ kind: "wall", sure: "maybe", choices: [] });
    expect(only?.text).toContain("mídalo con huincha");
  });

  it("a room that is shorter is told even when each end alone is within the error", () => {
    // 15 cm between two walls: 7 at each side would pass as the error of the camera.
    const plan = kitchen();
    const list = clear(compare(scanned(moveLeftWall(plan, 150), { error: 33 }), plan));
    expect(list).toHaveLength(1);
    expect(list[0]?.plan).toContain("w6");
    expect(list[0]?.text).toContain("15 cm");
  });

  it("not seen is a question, never a deletion, and what is still to be built is not asked", () => {
    const plan = kitchen();
    const real = must(plan, [
      { op: "opening.delete", id: "o3" },
      { op: "equipment.remove", id: "e3" },
    ]);
    const list = compare(scanned(real), plan);
    expect(list.map(({ how, choices }) => [how, choices.length])).toEqual([
      ["missing", 0],
      ["missing", 0],
    ]);
    const future = must(plan, [
      { op: "opening.set", id: "o3", patch: { state: "new" } },
      { op: "equipment.set", id: "e3", patch: { state: "new" } },
    ]);
    expect(compare(scanned(real), future)).toEqual([]);
  });

  it("a pillar in front of a wall is a pillar, not that wall somewhere else", () => {
    const real = must(
      emptyDoc(),
      walls([[0, 0], [2500, 0], [2500, 500], [3100, 500], [3100, 0], ...ELL.slice(1)]),
    );
    const plan = must(emptyDoc(), walls(ELL));
    const [only, ...rest] = compare(scanned(real), plan);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ kind: "shape", how: "added", choices: [] });
    expect(compare(scanned(plan), real)).toMatchObject([{ kind: "shape", how: "missing" }]);
  });

  it("says when the plan was measured by somebody and the survey is only a camera", () => {
    const real = moveLeftWall(kitchen(), 200);
    const plan = must(kitchen(), [
      { op: "fact.set", key: "w1.length", fact: { source: "typed", sure: "verified" } },
      { op: "fact.set", key: "w5.length", fact: { source: "typed", sure: "verified" } },
    ]);
    const [wall] = clear(compare(scanned(real), plan));
    expect(wall?.against_measured).toBe(true);
    expect(clear(compare(scanned(real), kitchen()))[0]?.against_measured).toBe(false);
    // The length that was measured is not the one of the wall any more.
    expect(accept(plan, [wall as Difference]).doc.facts["w1.length"]).toBeUndefined();
  });

  it("the hinge stays on its side when the wall of the plan runs the other way", () => {
    const real = kitchen();
    const backwards = must(emptyDoc(), [
      ...walls([...ELL].reverse()),
      hole("o2", "w6", 1000, 1200, "window"),
    ]);
    const survey = scanned(real);
    const { doc } = accept(
      backwards,
      compare(survey, backwards).filter(({ survey: ids }) => ids.includes("o1")),
    );
    const added = Object.values(doc.openings).find(({ type }) => type === "door");
    expect(added).toMatchObject({ width: 900, hinge: "end", swing: "right" });
  });

  it("with many rooms, the height is the one of this room", () => {
    const plan = must(must(kitchen(), [{ op: "level.set", patch: { ceiling_h: null } }]), [
      ...walls(
        RECT.map(([x, y]): [number, number] => [x + 10_000, y]),
        20,
      ),
    ]);
    const { doc } = accept(plan, compare(scanned(kitchen()), plan));
    expect(doc.level.ceiling_h).toBeUndefined();
    expect(Object.values(doc.ceilings)).toMatchObject([{ shape: { kind: "flat", h: 2600 } }]);
  });

  it("what cannot be done is said, with nothing half done", () => {
    const plan = kitchen();
    const list = compare(scanned(must(plan, [piece("e9", "Freidora", 3000, 600)])), plan);
    expect(propose(plan, list, [{ id: "nada", choice: 0 }])).toMatchObject({
      ok: false,
      id: "nada",
    });
    expect(propose(plan, list, [{ id: list[0]?.id ?? "", choice: 7 }]).ok).toBe(false);
  });
});
