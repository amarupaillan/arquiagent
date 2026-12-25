import { apply, type Doc } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import simple from "../../../../packages/plan-contract/fixtures/cocina-simple.json";
import ell from "../../../../packages/plan-contract/fixtures/cocina-en-l.json";
import { Command, readPlan } from "../../../../packages/plan-contract/src/index";
import { dotAt, readInk, type Reading, recognise } from "../../lib/ink/recognise";
import type { Stroke } from "../../lib/ink/strokes";
import { arc, headOf, type Pt } from "./hand";

const load = (raw: unknown) => {
  const read = readPlan(raw);
  if (!read.ok) throw new Error(read.detail);
  return read.plan;
};
const kitchen = load(simple);
const corner = load(ell);
const at100 = { pxPerMm: 0.1 };

/** Trazo limpio, con un punto cada 20 mm. */
let clock = 0;
const line = (...path: Pt[]): Stroke => {
  const points = path.flatMap((p, index) => {
    const from = path[index - 1] ?? p;
    const n = Math.max(1, Math.round(Math.hypot(p.x - from.x, p.y - from.y) / 20));
    return Array.from({ length: n }, (_, i) => ({
      x: from.x + ((p.x - from.x) * (i + 1)) / n,
      y: from.y + ((p.y - from.y) * (i + 1)) / n,
      p: 0.5,
      t: (clock += 5),
    }));
  });
  clock += 300;
  return { id: `t${clock}`, pointer: "pen", points };
};
const p = (x: number, y: number): Pt => ({ x, y });
const cross = (x: number, y: number, w: number, h = w): Stroke[] => [
  line(p(x - w / 2, y - h / 2), p(x + w / 2, y + h / 2)),
  line(p(x + w / 2, y - h / 2), p(x - w / 2, y + h / 2)),
];
const arrow = (from: Pt, to: Pt): Stroke[] => {
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  const [a, b] = headOf(to, angle, 250);
  return [line(from, to), line(a, to, b)];
};
const commandOf = (reading: Reading): Command => {
  if (reading.kind !== "command") throw new Error(`no es una orden: ${JSON.stringify(reading)}`);
  return Command.parse(reading.command);
};
const read = (strokes: Stroke[], doc = kitchen, options = at100): Reading =>
  recognise(strokes, doc, options);

describe("a cross", () => {
  it("removes the piece under it", () => {
    expect(commandOf(read(cross(2500, 350, 900, 600)))).toEqual({ verb: "delete", id: "e1" });
  });

  it("marks an existing wall to demolish, and removes a new one", () => {
    expect(commandOf(read(cross(-75, 2000, 450)))).toEqual({
      verb: "set_state",
      id: "w4",
      state: "demolish",
    });
    expect(commandOf(read(cross(3575, 400, 450), corner))).toEqual({ verb: "delete", id: "w7" });
  });

  it("asks about a wall that is already marked", () => {
    const reading = read(cross(700, 2500, 450), corner);
    expect(reading).toMatchObject({ kind: "ask" });
    expect(reading.kind === "ask" && reading.options.map((o) => o.command)).toEqual([
      { verb: "set_state", id: "w8", state: "existing" },
      { verb: "delete", id: "w8" },
    ]);
  });

  it("removes the door and not its wall", () => {
    expect(commandOf(read(cross(950, 4075, 700, 500)))).toEqual({ verb: "delete", id: "p1" });
  });

  it("asks which one when a hood hangs over the cooker", () => {
    const reading = read(cross(4550, 1400, 700));
    expect(reading.kind).toBe("ask");
    expect(reading.kind === "ask" && reading.options.map((o) => o.label)).toEqual(
      expect.arrayContaining(["cocina 4 platos", "campana"]),
    );
  });

  it("means nothing in an empty spot", () => {
    expect(read(cross(2000, 2600, 500))).toMatchObject({ kind: "unknown" });
  });

  it("is not a plus sign", () => {
    expect(read([line(p(2200, 350), p(2800, 350)), line(p(2500, 80), p(2500, 620))]).kind).not.toBe(
      "command",
    );
  });
});

describe("a scribble", () => {
  const zigzag = (x0: number, x1: number, y0: number, y1: number, n: number): Stroke =>
    line(
      ...Array.from({ length: n + 1 }, (_, i) =>
        p(x0 + ((x1 - x0) * i) / n, i % 2 === 0 ? y0 : y1),
      ),
    );

  it("removes the piece it covers", () => {
    expect(commandOf(read([zigzag(1900, 3100, 100, 620, 9)]))).toEqual({
      verb: "delete",
      id: "e1",
    });
  });

  it("demolishes the wall it crosses out", () => {
    expect(commandOf(read([zigzag(4000, 4600, -230, 90, 8)]))).toMatchObject({
      verb: "set_state",
      id: "w1",
    });
  });

  it("does not remove a big piece for a small smudge", () => {
    expect(read([zigzag(2000, 2250, 200, 380, 7)]).kind).not.toBe("command");
  });
});

describe("a circle", () => {
  it("selects what it goes around, without changing anything", () => {
    expect(read([line(...arc(p(2500, 350), 950, 600, 200, 365))])).toEqual({
      kind: "select",
      ids: ["e1"],
    });
  });

  it("is still a circle when drawn twice around", () => {
    expect(read([line(...arc(p(2500, 350), 950, 600, 200, 740))])).toEqual({
      kind: "select",
      ids: ["e1"],
    });
  });

  it("two loops in a row select both things", () => {
    const reading = read([
      line(p(1700, -50), p(3300, -50), p(3300, 800), p(1700, 800), p(1700, -50)),
      line(p(3900, 850), p(5000, 850), p(5000, 1950), p(3900, 1950), p(3900, 850)),
    ]);
    expect(reading).toMatchObject({ kind: "select" });
    expect(reading.kind === "select" && [...reading.ids].sort()).toEqual(["e1", "e2", "e3"]);
  });

  it("a loop that bends inwards leaves out what it goes past", () => {
    // Baja por la izquierda y pasa por abajo: el lavaplatos queda en el rincón que no encierra.
    const reading = read([
      line(
        p(300, 1000),
        p(3700, 1000),
        p(3700, 200),
        p(4950, 200),
        p(4950, 2200),
        p(300, 2200),
        p(300, 1000),
      ),
    ]);
    expect(reading.kind === "select" && [...reading.ids].sort()).toEqual(["e2", "e3"]);
  });

  it("selects several", () => {
    const reading = read([line(...arc(p(4550, 1400), 750, 750, 0, 360))]);
    expect(reading).toMatchObject({ kind: "select" });
    expect(reading.kind === "select" && [...reading.ids].sort()).toEqual(["e2", "e3"]);
  });
});

describe("an arrow", () => {
  it("moves the piece as far as the arrow goes, rounded to the centimetre", () => {
    expect(commandOf(read(arrow(p(2500, 350), p(2503, 2204))))).toEqual({
      verb: "snap_to",
      id: "e1",
      target: { kind: "point", at: { x: 2500, y: 2200 } },
    });
  });

  it("moves by whole centimetres, and straight when the arrow is almost straight", () => {
    const doc = structuredClone(kitchen);
    doc.equipment.e1!.position = { x: 2503.7, y: 351.2 };
    expect(commandOf(read(arrow(p(2500, 350), p(2540, 2204)), doc))).toMatchObject({
      target: { kind: "point", at: { x: 2503.7, y: 2201.2 } },
    });
  });

  it("goes against the wall where it ends", () => {
    expect(commandOf(read(arrow(p(2500, 350), p(2500, 3950))))).toEqual({
      verb: "snap_to",
      id: "e1",
      target: { kind: "wall", wall_id: "w3" },
    });
  });

  it("goes to the corner where it ends", () => {
    expect(commandOf(read(arrow(p(2500, 350), p(140, 3870))))).toEqual({
      verb: "snap_to",
      id: "e1",
      target: { kind: "corner", wall_a: "w3", wall_b: "w4" },
    });
  });

  it("slides along the wall the piece already touches", () => {
    expect(commandOf(read(arrow(p(2500, 100), p(3600, 100))))).toMatchObject({
      target: { kind: "point" },
    });
  });

  it("also works in one stroke, and with no head from the middle of the piece", () => {
    const [a, b] = headOf(p(2500, 2200), 90, 250);
    expect(commandOf(read([line(p(2500, 350), p(2500, 2200), a, p(2500, 2200), b)]))).toMatchObject(
      { verb: "snap_to", id: "e1", target: { kind: "point" } },
    );
    expect(commandOf(read([line(p(2500, 350), p(2500, 2200))]))).toMatchObject({
      verb: "snap_to",
      id: "e1",
    });
  });

  it("asks which one when two pieces share the starting point", () => {
    expect(read(arrow(p(4550, 1400), p(2500, 2600))).kind).toBe("ask");
  });

  it("means nothing when it starts on no piece, or has a head at both ends", () => {
    expect(read(arrow(p(1500, 2500), p(3000, 2500))).kind).toBe("unknown");
    const [a, b] = headOf(p(1500, 2500), 180, 250);
    expect(read([...arrow(p(1500, 2500), p(3000, 2500)), line(a, p(1500, 2500), b)]).kind).toBe(
      "unknown",
    );
  });

  it("turns the piece a quarter in the sense of a curved arrow", () => {
    const turn = (sweep: number): Stroke[] => {
      const path = arc(p(4700, 400), 900, 700, 200, sweep);
      const tip = path.at(-1) as Pt;
      const [a, b] = headOf(tip, 200 + sweep + (sweep > 0 ? 90 : -90), 250);
      return [line(...path), line(a, tip, b)];
    };
    expect(commandOf(read(turn(220), corner))).toEqual({ verb: "rotate", id: "e1", by_deg: 90 });
    expect(commandOf(read(turn(-220), corner))).toEqual({ verb: "rotate", id: "e1", by_deg: -90 });
  });
});

describe("a straight line", () => {
  it("joins two walls, straight and on their axes", () => {
    expect(commandOf(read([line(p(1500, 20), p(1545, 4010))]))).toEqual({
      verb: "raw",
      ops: [
        {
          op: "wall.add",
          a: { x: 1520, y: -75 },
          b: { x: 1520, y: 4075 },
          thickness: 100,
          kind: "new",
        },
      ],
    });
  });

  it("starts from a wall and measures whole centimetres when the other end is free", () => {
    const command = commandOf(read([line(p(20, 2500), p(1733, 2540))]));
    const op = command.verb === "raw" ? command.ops[0] : undefined;
    if (op?.op !== "wall.add") throw new Error("se esperaba un muro");
    expect(op.a.x).toBe(-75);
    expect(op.b.y).toBe(op.a.y);
    expect((op.b.x - op.a.x) % 10).toBeCloseTo(0);
    expect(op.b.x).toBeCloseTo(1733, -1);
  });

  it("produces a wall the engine accepts", () => {
    const command = commandOf(read([line(p(1500, 20), p(1545, 4010))]));
    if (command.verb !== "raw") throw new Error("se esperaba raw");
    expect(apply(kitchen as unknown as Doc, command.ops).ok).toBe(true);
  });

  it("is not a wall when it crosses one, runs along one, or crosses a piece", () => {
    expect(read([line(p(1500, -500), p(1500, 1500))]).kind).toBe("unknown");
    expect(read([line(p(500, 150), p(1700, 150))]).kind).toBe("unknown");
    expect(read([line(p(1500, 350), p(3500, 350))]).kind).not.toBe("command");
  });
});

describe("marks that need an answer", () => {
  it("offers a door, a window or a pass where two ticks cross a wall", () => {
    const reading = read([line(p(4900, 2200), p(5250, 2200)), line(p(4900, 3100), p(5250, 3100))]);
    expect(reading).toMatchObject({ kind: "ask" });
    if (reading.kind !== "ask") return;
    expect(reading.options.map((o) => o.label)).toEqual(["Puerta", "Ventana", "Paso"]);
    for (const option of reading.options) {
      const command = Command.parse(option.command);
      expect(command).toMatchObject({
        verb: "raw",
        ops: [{ op: "opening.add", wall_id: "w2", offset: 2280, width: 900 }],
      });
      expect(command.verb === "raw" && apply(kitchen as unknown as Doc, command.ops).ok).toBe(true);
    }
  });

  it("asks the name of a rectangle in an empty spot", () => {
    const reading = read([
      line(p(1500, 2000), p(2700, 2000), p(2700, 2700), p(1500, 2700), p(1500, 2010)),
    ]);
    expect(reading).toMatchObject({
      kind: "ask",
      place: { position: { x: 2100, y: 2350 }, footprint: { w: 1200, d: 700 }, rotation: 0 },
    });
  });
});

describe("readInk", () => {
  it("reads two marks made one after the other as two", () => {
    const readings = readInk(
      [...cross(2500, 350, 900, 600), ...cross(-75, 3200, 450)],
      kitchen,
      at100,
    );
    expect(readings.map((r) => r.result.kind)).toEqual(["command", "command"]);
  });

  it("does not carry out an arrow that has something written next to it", () => {
    const readings = readInk(
      [
        ...arrow(p(2500, 350), p(2500, 2200)),
        line(p(2950, 1500), p(3100, 1300), p(3100, 1700)),
        line(p(3250, 1300), p(3450, 1350), p(3300, 1700), p(3500, 1700)),
      ],
      kitchen,
      at100,
    );
    expect(readings.map((r) => r.result.kind)).toEqual(["unknown"]);
    expect(readings[0]?.strokes).toHaveLength(4);
  });

  it("gives the ids around what it does not understand", () => {
    const [reading] = readInk([line(p(2300, 900), p(2400, 1100), p(2700, 850))], kitchen, at100);
    expect(reading?.result).toMatchObject({ kind: "unknown", nearby: ["e1"] });
  });

  it("does not choke on empty or broken strokes", () => {
    expect(readInk([], kitchen, at100)).toEqual([]);
    const broken: Stroke = {
      id: "x",
      pointer: "pen",
      points: [{ x: Number.NaN, y: 0, p: 0, t: 0 }],
    };
    expect(recognise([broken], kitchen, at100).kind).toBe("unknown");
    expect(readInk([broken], kitchen, at100)).toEqual([]);
  });

  it("selects the piece the pencil taps, and ignores a tap on nothing", () => {
    const tap = (x: number, y: number): Stroke => line(p(x, y), p(x + 10, y + 10));
    expect(readInk([tap(2500, 300)], kitchen, at100)[0]?.result).toEqual({
      kind: "select",
      ids: ["e1"],
    });
    expect(readInk([tap(2000, 2600)], kitchen, at100)).toEqual([]);
  });

  it("tells a tap from a stroke, so a dimension under it can be opened", () => {
    expect(dotAt([line(p(100, 200), p(110, 210))], 0.1)).toEqual({ x: 100, y: 200 });
    expect(dotAt([line(p(100, 200), p(900, 200))], 0.1)).toBeNull();
  });

  describe("a tap that falls a little outside", () => {
    // A 1:100 en pantalla, 1 px son 10 mm.
    const dot = (x: number, y: number): Stroke => line(p(x, y), p(x + 1, y + 1));
    const picked = (x: number, y: number, doc = kitchen): string[] => {
      const reading = read([dot(x, y)], doc);
      return reading.kind === "select" ? reading.ids : [];
    };

    it("takes a thin piece with the margin of the mouse and the finger", () => {
      // La puerta: muro de y = 4000 a 4150, y la hoja abre hacia adentro.
      for (const px of [2, 8, 20]) expect(picked(950, 4150 + px * 10), `${px} px`).toEqual(["p1"]);
      expect(picked(950, 4150 + 300)).toEqual([]);
    });

    it("gives a big piece only a tremble of margin", () => {
      // El lavaplatos llega hasta y = 700.
      for (const px of [2, 8]) expect(picked(2500, 700 + px * 10), `${px} px`).toEqual(["e1"]);
      expect(picked(2500, 700 + 120)).toEqual([]);
    });

    it("takes the wall when the tip is on it, beside a door", () => {
      // El vano va de x = 500 a 1400; a la derecha sigue el muro.
      expect(picked(1450, 4075)).toEqual(["w3"]);
      expect(picked(950, 4075)).toEqual(["p1"]);
    });

    it("takes the one under the tip, and between two the closest", () => {
      const neighbour = {
        ...kitchen.equipment.e1!,
        id: "e9",
        position: { x: 3780, y: 350 },
        footprint: { w: 1000, d: 700 },
      };
      const two = { ...kitchen, equipment: { ...kitchen.equipment, e9: neighbour } };
      // e1 termina en x = 3200 y e9 parte en 3280.
      expect(picked(3195, 350, two)).toEqual(["e1"]);
      expect(picked(3220, 350, two)).toEqual(["e1"]);
      expect(picked(3265, 350, two)).toEqual(["e9"]);
    });
  });
});
