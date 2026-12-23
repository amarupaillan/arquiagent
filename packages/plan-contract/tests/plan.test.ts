import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { formatSchema } from "../scripts/export-schema.ts";
import { FIXTURES } from "../scripts/make-fixtures.ts";
import { Command, emptyPlan, readPlan, SCHEMAS } from "../src/index.ts";

const root = resolve(import.meta.dirname, "..");
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(resolve(root, "fixtures", name), "utf8"));

describe("readPlan", () => {
  it.each(readdirSync(resolve(root, "fixtures")))("lee %s sin cambiarlo", (name) => {
    const raw = fixture(name);
    expect(readPlan(raw)).toEqual({ ok: true, plan: raw, upgraded: false });
  });

  it("los ejemplos guardados son los del generador", () => {
    for (const [name, plan] of Object.entries(FIXTURES)) {
      expect(fixture(`${name}.json`)).toEqual(plan);
    }
  });

  it("sube un plano de la versión 1 sin inventar nada", () => {
    const v1 = {
      walls: {
        w1: { id: "w1", a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, thickness: 150, kind: "existing" },
      },
      openings: {},
      soffits: {},
      equipment: {},
      dimensions: {},
      notes: {},
      underlays: {},
      seq: { w: 1 },
    };
    const read = readPlan(v1);
    expect(read).toEqual({ ok: true, plan: { ...emptyPlan(), ...v1 }, upgraded: true });
  });

  it("un plano que no entiende es un error, nunca una hoja en blanco", () => {
    expect(readPlan({ ...emptyPlan(), version: 3 })).toMatchObject({ ok: false, reason: "newer" });
    expect(readPlan({ ...emptyPlan(), walls: { w1: { id: "w1" } } })).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    // A un plano viejo le faltan partes: no es lo mismo que estar vacío.
    expect(readPlan({})).toMatchObject({ ok: false, reason: "invalid" });
    expect(readPlan({ walls: {} })).toMatchObject({ ok: false, reason: "invalid" });
    expect(readPlan({ ...emptyPlan(), techos: {} })).toMatchObject({ ok: false });
    expect(readPlan(null)).toMatchObject({ ok: false, reason: "invalid" });
    expect(readPlan([])).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("rechaza una entidad guardada con otro id", () => {
    const plan = structuredClone(FIXTURES["cocina-simple"]);
    plan.walls.w9 = plan.walls.w1!;
    expect(readPlan(plan)).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("esquemas exportados", () => {
  it.each(Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[])("%s está al día", async (name) => {
    expect(readFileSync(resolve(root, "schema", name), "utf8")).toBe(await formatSchema(name));
  });
});

describe("Command", () => {
  it("acepta una orden relativa y rechaza una incompleta", () => {
    const snap = { verb: "snap_to", id: "s1", target: { kind: "corner" }, angle: 45 };
    expect(Command.safeParse(snap).success).toBe(true);
    const drain = { verb: "add_service", service: "drain", at: { x: 0, y: 0 }, channel: {} };
    expect(Command.safeParse(drain).success).toBe(true);
    const floor = {
      verb: "set_floor",
      at: { kind: "level", id: "f1" },
      to: { kind: "flat", mm: 0 },
    };
    expect(Command.safeParse(floor).success).toBe(true);
    expect(Command.safeParse({ ...floor, to: { kind: "ramp" } }).success).toBe(false);
    expect(Command.safeParse({ verb: "move_by", id: "p1", mm: 500 }).success).toBe(false);
  });
});
