import { describe, expect, it } from "vitest";
import {
  readHistory,
  restoreVersion,
  type ScaleHistory,
  type ScaleVersion,
  updateScale,
} from "../src/index.ts";
import { expectCode, reference } from "./kitchen.ts";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T12:00:00.000Z`;
const oven = reference("oven", 900);
const counter = reference("counter", 2400);
const add = (history: ScaleHistory, references: (typeof oven)[], n: number) =>
  updateScale(history, references, day(n)).history;

function three(): ScaleHistory {
  const one = add([], [oven], 1);
  const two = add(one, [oven, counter], 2);
  return add(two, [{ ...counter, real_mm: 2410 }], 3);
}

describe("AC-B5 history", () => {
  it("adds a version with its number, references, scale, error and what changed", () => {
    const history = three();
    expect(history.map(({ number, created_at }) => [number, created_at])).toEqual([
      [1, day(1)],
      [2, day(2)],
      [3, day(3)],
    ]);
    expect(history.map(({ change }) => change)).toEqual([
      { kind: "references", added: ["oven"], removed: [], edited: [] },
      { kind: "references", added: ["counter"], removed: [], edited: [] },
      { kind: "references", added: [], removed: ["oven"], edited: ["counter"] },
    ]);
    const { state } = updateScale([], [oven, counter], day(2));
    expect(history[1]).toMatchObject(state.scale as object);
    expect(history[2]?.references).toEqual([{ ...counter, real_mm: 2410 }]);
  });

  it("never changes an earlier version, not even through what the app still holds", () => {
    const mine = { ...oven, a: { ...oven.a } };
    const one = add([], [mine], 1);
    const saved = JSON.stringify(one);
    mine.real_mm = 1;
    mine.a.x = 9;
    add(one, [counter], 2);
    expect(JSON.stringify(one)).toBe(saved);
    expect(() => Object.assign(one[0] as object, { mm_per_unit: 1 })).toThrow(TypeError);
    expect(() => Object.assign(one[0]?.references[0]?.a as object, { x: 1 })).toThrow(TypeError);
    expect(() => (one as ScaleVersion[]).push(one[0] as ScaleVersion)).toThrow(TypeError);
  });

  it("adds nothing when nothing changes", () => {
    const history = three();
    const again = {
      ...Object.fromEntries(Object.entries({ ...counter, real_mm: 2410 }).reverse()),
    } as typeof counter;
    expect(updateScale(history, [again], day(4)).history).toBe(history);
    // A ceiling does not take part in the scale.
    const ceiling = reference("top", 2700, { kind: "ceiling" });
    expect(updateScale(history, [again, ceiling], day(4)).history).toBe(history);
  });

  it("adds nothing on a contradiction and keeps the last scale", () => {
    const history = three();
    const { history: after, state } = updateScale(
      history,
      [counter, { ...oven, real_mm: 1200 }],
      day(4),
    );
    expect(after).toBe(history);
    expect(state.status).toBe("conflict");
    expect(state.scale?.mm_per_unit).toBe(history[2]?.mm_per_unit);
  });

  it("without references there is no scale, and the history stays", () => {
    const history = three();
    const after = updateScale(history, [], day(4));
    expect(after).toEqual({ history, state: { status: "none", scale: null } });
  });

  it("goes back to an earlier one as a new version", () => {
    const history = three();
    const back = restoreVersion(history, 1, day(4));
    expect(back.slice(0, 3)).toEqual(history);
    expect(back[3]).toEqual({
      ...history[0],
      number: 4,
      created_at: day(4),
      change: { kind: "restored", from: 1 },
    });
    expect(add(back, [oven], 5)).toBe(back);
    expectCode(() => restoreVersion(history, 9, day(4)), "UNKNOWN_VERSION");
  });

  it("is the same after saving and reading", () => {
    const history = restoreVersion(three(), 1, day(4));
    const read = readHistory(JSON.stringify(history));
    expect(read).toEqual(history);
    expect(Object.isFrozen(read[0]?.references)).toBe(true);
    expect(add(read, [oven], 5)).toBe(read);
    expect(readHistory("[]")).toEqual([]);
  });

  it.each<[string, (all: Record<string, unknown>[]) => unknown]>([
    ["a gap in the numbers", (all) => void all.splice(1, 1)],
    ["a scale of zero", (all) => Object.assign(all[0]!, { mm_per_unit: 0 })],
    ["no references", (all) => Object.assign(all[0]!, { references: [] })],
    ["one reference twice", (all) => (all[0]!.references as unknown[]).push(oven)],
    [
      "a provisional scale with a real size",
      (all) => Object.assign(all[0]!, { provisional: true }),
    ],
    [
      "a real scale with a usual size",
      (all) => Object.assign((all[0]!.references as object[])[0]!, { kind: "typical" }),
    ],
    [
      "a return to the future",
      (all) => Object.assign(all[0]!, { change: { kind: "restored", from: 3 } }),
    ],
    ["an unknown key", (all) => Object.assign(all[0]!, { extra: 1 })],
    ["a bad date", (all) => Object.assign(all[0]!, { created_at: "ayer" })],
    ["another scale", (all) => Object.assign(all[0]!, { mm_per_unit: 1251 })],
    ["another error", (all) => Object.assign(all[0]!, { rel_error: 0.001 })],
    [
      "a reference that is not in use",
      (all) => Object.assign((all[0]!.references as object[])[0]!, { status: "rejected" }),
    ],
    [
      "references that contradict each other",
      (all) => Object.assign((all[1]!.references as object[])[0]!, { real_mm: 3000 }),
    ],
    [
      "a blurry reference",
      (all) => Object.assign((all[0]!.references as object[])[0]!, { scan_error: 5 }),
    ],
    ["the lightest reference first", (all) => (all[1]!.references as unknown[]).reverse()],
    [
      "a return that is not what it returns to",
      (all) => Object.assign(all[2]!, { change: { kind: "restored", from: 1 } }),
    ],
  ])("refuses a saved history with %s", (_name, damage) => {
    const all = JSON.parse(JSON.stringify(three())) as Record<string, unknown>[];
    damage(all);
    expectCode(() => readHistory(JSON.stringify(all)), "INVALID_HISTORY");
  });

  it("refuses what is not JSON, and a date that is not one", () => {
    expectCode(() => readHistory('[{"number":'), "INVALID_HISTORY");
    expectCode(() => updateScale([], [oven], "ayer"), "INVALID_DATE");
  });
});
