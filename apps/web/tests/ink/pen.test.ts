import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import simple from "../../../../packages/plan-contract/fixtures/cocina-simple.json";
import { readPlan } from "../../../../packages/plan-contract/src/index";
import { PenController, type PenInput, READ_DELAY_MS } from "../../lib/ink/pen";
import type { InkReading } from "../../lib/ink/recognise";
import type { Matrix, Stroke } from "../../lib/ink/strokes";

const read = readPlan(simple);
if (!read.ok) throw new Error(read.detail);
const doc = read.plan;

/** Plano a 0,1 px por mm, con el origen en (100, 100) de la pantalla. */
const matrix: Matrix = { a: 0.1, b: 0, c: 0, d: 0.1, e: 100, f: 100 };

const setup = (options: Partial<ConstructorParameters<typeof PenController>[0]> = {}) => {
  const readings: InkReading[] = [];
  const changes: Array<readonly Stroke[]> = [];
  const pen = new PenController({
    matrix: () => matrix,
    now: () => Date.now(),
    onReading: (reading) => readings.push(reading),
    onChange: (strokes) => changes.push(strokes),
    ...options,
  });
  pen.configure({ doc, mode: "view", disabled: false });
  return { pen, readings, changes };
};
const at = (x: number, y: number, more: Partial<PenInput> = {}): PenInput => ({
  id: 1,
  type: "pen",
  x,
  y,
  pressure: 0.5,
  t: Date.now(),
  ...more,
});
/** Raya de `a` a `b`, en px de pantalla. */
const bar = (pen: PenController, a: [number, number], b: [number, number], type = "pen"): void => {
  pen.down(at(a[0], a[1], { type }));
  for (let i = 1; i <= 20; i += 1) {
    vi.advanceTimersByTime(10);
    const t = i / 20;
    pen.move([at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, { type })], []);
  }
  pen.up(at(b[0], b[1], { type }));
};
/** Una cruz sobre el lavaplatos, que en la pantalla va de (280,100) a (420,170). */
const cross = (pen: PenController): void => {
  bar(pen, [310, 105], [390, 165]);
  vi.advanceTimersByTime(400);
  bar(pen, [390, 105], [310, 165]);
};

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

describe("who draws", () => {
  it("always draws with the pencil, and lets the finger move the plan", () => {
    const { pen } = setup();
    expect(pen.down(at(300, 120, { type: "touch" }))).toBe("pass");
    expect(pen.down(at(300, 120))).toBe("ink");
  });

  it("draws with the mouse only in drawing mode and with its main button", () => {
    const { pen } = setup();
    expect(pen.down(at(300, 120, { type: "mouse" }))).toBe("pass");
    pen.configure({ doc, mode: "draw", disabled: false });
    expect(pen.down(at(300, 120, { type: "mouse", button: 2 }))).toBe("pass");
    expect(pen.down(at(300, 120, { type: "mouse", button: 0 }))).toBe("ink");
  });

  it("does not draw while disabled, and drops a stroke that was under way", () => {
    const { pen, changes } = setup();
    pen.down(at(300, 120));
    pen.move([at(320, 130)], []);
    pen.configure({ doc, mode: "view", disabled: true });
    expect(pen.live).toBeNull();
    expect(pen.down(at(300, 120))).toBe("pass");
    pen.up(at(320, 130));
    expect(changes.flat()).toHaveLength(0);
  });

  it("ignores the palm while the pencil is down, and a moment after", () => {
    const { pen } = setup();
    pen.down(at(300, 120));
    expect(pen.down(at(500, 400, { id: 2, type: "touch" }))).toBe("block");
    expect(pen.blocksTouch()).toBe(true);
    pen.up(at(310, 120));
    vi.advanceTimersByTime(300);
    expect(pen.blocksTouch()).toBe(true);
    vi.advanceTimersByTime(900);
    expect(pen.blocksTouch()).toBe(false);
    expect(pen.down(at(500, 400, { id: 2, type: "touch" }))).toBe("pass");
  });

  it("keeps the stroke of the pencil when another pointer lifts", () => {
    const { pen } = setup();
    pen.down(at(300, 120));
    pen.up(at(500, 400, { id: 2, type: "touch" }));
    expect(pen.live).not.toBeNull();
  });
});

describe("strokes", () => {
  it("stores plan millimetres and leaves the predicted points out", () => {
    const { pen, changes } = setup();
    pen.down(at(300, 120));
    pen.move([at(310, 120), at(320, 120)], [at(330, 120)]);
    expect(pen.predicted.map((p) => p.x)).toEqual([2300]);
    pen.up(at(321, 120));
    const [stroke] = changes.at(-1) ?? [];
    expect(stroke?.points.map((p) => Math.round(p.x))).toEqual([2000, 2100, 2200, 2210]);
    expect(stroke?.pointer).toBe("pen");
    expect(pen.predicted).toEqual([]);
  });

  it("drops a stroke the system cancels", () => {
    const { pen, changes } = setup();
    pen.down(at(300, 120));
    pen.move([at(340, 140)], []);
    pen.cancel(1);
    vi.advanceTimersByTime(5000);
    expect(changes.flat()).toHaveLength(0);
  });

  it("does not draw on a plan that is not visible", () => {
    const { pen } = setup({ matrix: () => null });
    expect(pen.down(at(300, 120))).toBe("pass");
  });
});

describe("reading", () => {
  it("waits for the pause and reads the cross as one mark", () => {
    const { pen, readings } = setup();
    cross(pen);
    vi.advanceTimersByTime(READ_DELAY_MS - 50);
    expect(readings).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(readings).toHaveLength(1);
    expect(readings[0]?.result).toMatchObject({
      kind: "command",
      command: { verb: "delete", id: "e1" },
    });
    expect(readings[0]?.strokes).toHaveLength(2);
  });

  it("does not read while the pencil is still down, however slow", () => {
    const { pen, readings } = setup();
    bar(pen, [310, 105], [390, 165]);
    vi.advanceTimersByTime(700);
    pen.down(at(390, 105));
    vi.advanceTimersByTime(5000);
    expect(readings).toHaveLength(0);
  });

  it("fades what it understood and keeps on the plan what it did not", () => {
    const { pen, changes } = setup();
    cross(pen);
    vi.advanceTimersByTime(READ_DELAY_MS + 10);
    expect(pen.drawn.every((ink) => ink.fadeFrom !== null)).toBe(true);
    expect(changes.at(-1)).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(pen.drawn).toHaveLength(0);

    bar(pen, [310, 260], [340, 262]);
    vi.advanceTimersByTime(READ_DELAY_MS + 3000);
    expect(pen.drawn).toHaveLength(1);
    expect(changes.at(-1)).toHaveLength(1);
    pen.dismiss();
    expect(changes.at(-1)).toEqual([]);
  });

  it("does not read what was erased in time", () => {
    const { pen, readings } = setup();
    cross(pen);
    pen.undo();
    pen.undo();
    vi.advanceTimersByTime(5000);
    expect(readings).toHaveLength(0);
    expect(pen.undo()).toBe(false);
  });

  it("reads what was left after erasing the last stroke", () => {
    const { pen, readings } = setup();
    cross(pen);
    bar(pen, [310, 300], [390, 305]);
    pen.undo();
    vi.advanceTimersByTime(READ_DELAY_MS + 10);
    expect(readings.map((r) => r.result.kind)).toEqual(["command"]);
  });

  it("holds what was drawn just before being disabled, and reads it afterwards", () => {
    const { pen, readings } = setup();
    cross(pen);
    pen.configure({ doc, mode: "view", disabled: true });
    vi.advanceTimersByTime(5000);
    expect(readings).toHaveLength(0);
    pen.configure({ doc, mode: "view", disabled: false });
    vi.advanceTimersByTime(READ_DELAY_MS + 10);
    expect(readings).toHaveLength(1);
  });

  it("reads at once when he leaves the plan, and says if a mark was left to answer", () => {
    const { pen, readings } = setup();
    expect(pen.finish()).toBe(false);
    cross(pen);
    expect(pen.finish()).toBe(false);
    expect(readings.map(({ result }) => result.kind)).toEqual(["command"]);
    vi.advanceTimersByTime(5000);
    expect(readings).toHaveLength(1);

    // Un garabato en el vacío no se entiende: se queda a la vista.
    bar(pen, [250, 250], [330, 300]);
    bar(pen, [330, 300], [255, 330]);
    bar(pen, [255, 330], [340, 260]);
    expect(pen.finish()).toBe(true);
    expect(readings.at(-1)?.result.kind).not.toBe("command");
  });

  it("does not read after being closed", () => {
    const { pen, readings } = setup();
    cross(pen);
    pen.dispose();
    vi.advanceTimersByTime(5000);
    expect(readings).toHaveLength(0);
  });
});
