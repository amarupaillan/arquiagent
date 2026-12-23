import type { FloorShape, Op } from "@arquiagent/ops-schema";
import { type Command, readPlan, type Resolved, type View } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import {
  apply,
  canonicalJson,
  type Doc,
  floorSampler,
  invert,
  planDrawing,
  resolveCommand,
  standingOf,
  validate,
} from "../src/index.ts";
import { build, errorOf, pt } from "./helpers.ts";

const PLAN: View = { kind: "plan", rotation_deg: 0 };

/** Cocina de 4 × 4 m a ejes: por dentro, de 50 a 3950. */
const kitchen = (extra: Op[] = []): Doc =>
  build([
    { op: "wall.add", id: "w1", a: pt(0, 0), b: pt(4000, 0), thickness: 100 },
    { op: "wall.add", id: "w2", a: pt(4000, 0), b: pt(4000, 4000), thickness: 100 },
    { op: "wall.add", id: "w3", a: pt(4000, 4000), b: pt(0, 4000), thickness: 100 },
    { op: "wall.add", id: "w4", a: pt(0, 4000), b: pt(0, 0), thickness: 100 },
    ...extra,
  ]);

const right = [pt(2000, 50), pt(3950, 50), pt(3950, 3950), pt(2000, 3950)];
const level = (shape: FloorShape, polygon = right): Op => ({
  op: "floor_level.add",
  id: "f1",
  polygon,
  shape,
});
const RAISED = level({ kind: "flat", z: 150 });
const CHANNEL: Op = {
  op: "service.add",
  id: "p1",
  service: "drain",
  host: { on: "floor", at: pt(2950, 500) },
  run: { to: pt(2950, 3500), width: 200 },
};
const oven = (x: number, y = 2000): Op => ({
  op: "equipment.place",
  id: "e1",
  label: "Horno",
  position: pt(x, y),
  rotation: 0,
  footprint: { w: 800, d: 800 },
  height: 900,
});

function run(doc: Doc, command: Command): { doc: Doc; said: string } {
  const resolved = resolveCommand(doc, command, PLAN);
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  return { doc: build(resolved.ops, doc), said: resolved.said };
}
const only = <K extends Resolved["kind"]>(
  doc: Doc,
  command: Command,
  kind: K,
): Extract<Resolved, { kind: K }> => {
  const resolved = resolveCommand(doc, command, PLAN);
  if (resolved.kind !== kind) throw new Error(JSON.stringify(resolved));
  return resolved as Extract<Resolved, { kind: K }>;
};
const side = (to: Extract<Command, { verb: "set_floor" }>["to"], depth?: number): Command => ({
  verb: "set_floor",
  at: { kind: "room", at: pt(1000, 1000), side: "right", ...(depth ? { depth } : {}) },
  to,
});

describe("pisos a distinta altura", () => {
  it("«ese sector está 15 cm más arriba» deja la franja a +0,15", () => {
    const { doc, said } = run(kitchen(), side({ kind: "flat", mm: 150 }));
    expect(said).toBe("Dejé ese piso 15 cm más arriba.");
    expect(doc.floor_levels?.f1?.shape).toEqual({ kind: "flat", z: 150 });
    const z = floorSampler(doc);
    expect(z(pt(3000, 2000)).z).toBe(150);
    expect(z(pt(1000, 2000)).z).toBe(0);
    expect(planDrawing(doc).levels?.[0]?.text.value).toBe("+0,15");
  });

  it("repetirlo cambia el mismo desnivel, y con cero vuelve a quedar parejo", () => {
    const first = run(kitchen(), side({ kind: "flat", mm: 150 })).doc;
    const second = run(first, side({ kind: "flat", mm: -100 })).doc;
    expect(Object.keys(second.floor_levels ?? {})).toEqual(["f1"]);
    expect(second.floor_levels?.f1?.shape).toEqual({ kind: "flat", z: -100 });
    expect(run(second, side({ kind: "flat", mm: 0 })).doc).not.toHaveProperty("floor_levels");
  });

  it("un recinto con nombre entero usa la altura de piso que ya tenía el plano", () => {
    const named = kitchen([
      { op: "space.add", id: "s1", name: "Cocina", use: "kitchen", anchor: pt(1000, 1000) },
    ]);
    const command: Command = {
      verb: "set_floor",
      at: { kind: "room", at: pt(3000, 3000) },
      to: { kind: "flat", mm: 150 },
    };
    const { doc } = run(named, command);
    expect(doc.spaces.s1?.floor_z).toBe(150);
    expect(doc).not.toHaveProperty("floor_levels");
    expect(floorSampler(doc)(pt(2000, 2000)).z).toBe(150);
    expect(planDrawing(doc).levels).toHaveLength(1);
  });

  it("se deshace y se guarda igual", () => {
    const doc = kitchen([RAISED]);
    const read = readPlan(JSON.parse(JSON.stringify(doc)));
    expect(read.ok && canonicalJson(read.plan)).toBe(canonicalJson(doc));
    const steps: Op[] = [
      { op: "floor_level.set", id: "f1", patch: { shape: { kind: "flat", z: 300 } } },
      { op: "floor_level.delete", id: "f1" },
    ];
    for (const op of steps) {
      const token = invert(doc, [op]);
      const back = token.ok && apply(build([op], doc), token.value);
      expect(back && back.ok && JSON.stringify(back.value)).toBe(JSON.stringify(doc));
    }
  });

  it("fuera de un recinto cerrado dice por qué no", () => {
    const command: Command = {
      verb: "set_floor",
      at: { kind: "room", at: pt(9000, 9000) },
      to: { kind: "flat", mm: 150 },
    };
    expect(only(kitchen(), command, "error").message).toContain("cerrado");
  });
});

describe("rampas, gradas y caída a canaleta", () => {
  it("una rampa sube parejo de un extremo al otro", () => {
    const { doc, said } = run(kitchen(), side({ kind: "ramp", mm: 150 }, 1950));
    expect(said).toBe("Puse una rampa que sube 15 cm.");
    const z = floorSampler(doc);
    expect(z(pt(2001, 2000)).z).toBeCloseTo(0, 0);
    expect(z(pt(2975, 2000)).z).toBeCloseTo(75, 0);
    expect(z(pt(3949, 2000)).z).toBeCloseTo(150, 0);
  });

  it("rechaza una rampa demasiado parada", () => {
    const steep = level({ kind: "ramp", from_z: 0, to_z: 1000, dir_deg: 0 });
    expect(errorOf([steep], kitchen()).code).toBe("INVALID_ENTITY");
    expect(only(kitchen(), side({ kind: "ramp", mm: 1000 }), "error").message).toMatch(/rampa/i);
  });

  it("las gradas suben de a una, y la última llega arriba", () => {
    const { doc } = run(kitchen(), side({ kind: "steps", mm: 450, count: 3 }, 900));
    const z = floorSampler(doc);
    expect([3100, 3400, 3900].map((x) => z(pt(x, 2000)).z)).toEqual([150, 300, 450]);
  });

  it("pregunta cuántas gradas son si hay más de una respuesta razonable", () => {
    const { options } = only(kitchen(), side({ kind: "steps", mm: 600 }, 900), "question");
    expect(options.map((item) => item.label)).toEqual(["3 de 20 cm", "4 de 15 cm", "5 de 12 cm"]);
    expect(run(kitchen(), side({ kind: "steps", mm: 150 }, 900)).said).toContain("una grada");
  });

  it("rechaza una grada imposible", () => {
    expect(only(kitchen(), side({ kind: "steps", mm: 900, count: 1 }), "error").message).toMatch(
      /demasiado alto/,
    );
  });

  it("sin saber hacia dónde sube, pregunta", () => {
    const command: Command = {
      verb: "set_floor",
      at: { kind: "room", at: pt(1000, 1000) },
      to: { kind: "ramp", mm: 150 },
    };
    expect(only(kitchen(), command, "question").options).toHaveLength(4);
  });

  it("el piso cae hacia la canaleta por los dos lados", () => {
    const { doc, said } = run(kitchen([CHANNEL]), side({ kind: "fall", percent: 2 }, 1950));
    expect(said).toContain("2 %");
    const z = floorSampler(doc);
    const [far, near, other] = [2100, 2800, 3800].map((x) => z(pt(x, 2000)).z);
    expect(far).toBeGreaterThan(near as number);
    expect(other).toBeGreaterThan(z(pt(3100, 2000)).z);
    expect((far as number) - (near as number)).toBeCloseTo(14, 0);
  });

  it("sin canaleta no hay hacia dónde caer, y sin porcentaje pregunta", () => {
    expect(only(kitchen(), side({ kind: "fall", percent: 2 }), "error").message).toContain(
      "canaleta",
    );
    const { options } = only(kitchen([CHANNEL]), side({ kind: "fall" }), "question");
    expect(options.map((item) => item.label)).toEqual(["1 %", "1,5 %", "2 %"]);
  });

  it("rechaza una caída fuera de rango", () => {
    const { message } = only(kitchen([CHANNEL]), side({ kind: "fall", percent: 30 }), "error");
    expect(message).toContain("tiene que estar entre");
  });
});

describe("el texto de cada desnivel", () => {
  it("no tapa las gradas: si adentro no cabe, va al lado", () => {
    const doc = kitchen([
      level({ kind: "steps", from_z: 0, to_z: 300, dir_deg: 0, count: 2 }, [
        pt(1500, 1500),
        pt(2100, 1500),
        pt(2100, 2500),
        pt(1500, 2500),
      ]),
    ]);
    const [steps] = planDrawing(doc).levels ?? [];
    expect(steps?.text.value).toBe("2 gradas +0,30");
    expect(steps?.text.at.y).toBeGreaterThan(2500);
  });
});

describe("equipos sobre pisos a distinta altura", () => {
  it("el equipo se apoya en el piso que tiene debajo", () => {
    const doc = kitchen([RAISED, oven(3000)]);
    expect(standingOf(floorSampler(doc), doc.equipment.e1 as never)).toMatchObject({
      z: 150,
      across: false,
    });
    expect(validate(doc).map((item) => item.code)).not.toContain("EQUIPMENT_ACROSS_LEVELS");
  });

  it("uno entre dos pisos pregunta, y cada respuesta lo deja en uno solo", () => {
    const doc = kitchen([RAISED, oven(1000)]);
    const { text, options } = only(
      doc,
      { verb: "move_to", id: "e1", at: pt(2100, 2000) },
      "question",
    );
    expect(text).toContain("parte arriba y parte abajo");
    expect(options.map((item) => item.label)).toEqual([
      "Todo en la parte alta",
      "Todo en la parte baja",
      "Así, con patas niveladoras",
    ]);
    const heights = options.map(({ command }) => {
      const after = run(doc, command).doc;
      const { z, across } = standingOf(floorSampler(after), after.equipment.e1 as never);
      return [z, across];
    });
    expect(heights).toEqual([
      [150, false],
      [0, false],
      [150, true],
    ]);
  });

  it("subir un piso bajo un equipo a medias también pregunta", () => {
    const doc = kitchen([oven(2000)]);
    expect(only(doc, side({ kind: "flat", mm: 150 }), "question").options.length).toBeGreaterThan(
      1,
    );
  });
});
