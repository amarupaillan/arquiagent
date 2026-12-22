import type { Command } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, type Doc, gapsOf, resolveCommand } from "../src/index.ts";
import { fixture, pt } from "./helpers.ts";

/** 5 × 4 m por dentro. Lavaplatos e1 (1400 × 700), cocina e2 a la derecha con su campana e3. */
const kitchen = (): Doc => fixture("cocina-simple");
const moved = (doc: Doc, command: Omit<Extract<Command, { verb: "move_to" }>, "verb">): Doc => {
  const resolved = resolveCommand(
    doc,
    { verb: "move_to", ...command },
    { kind: "plan", rotation_deg: 0 },
  );
  if (resolved.kind !== "ops") throw new Error(JSON.stringify(resolved));
  const result = apply(doc, resolved.ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("distancias a lo que tiene alrededor", () => {
  it("de cada lado hasta la cara del muro", () => {
    const doc = moved(kitchen(), { id: "e1", at: pt(2000, 2500), magnet: false });
    expect(gapsOf(doc, "e1")).toEqual([
      { dir: pt(1, 0), mm: 2300, from: pt(2700, 2500), to: pt(5000, 2500), other: "w2" },
      { dir: pt(-1, 0), mm: 1300, from: pt(1300, 2500), to: pt(0, 2500), other: "w4" },
      { dir: pt(0, 1), mm: 1150, from: pt(2000, 2850), to: pt(2000, 4000), other: "w3" },
      { dir: pt(0, -1), mm: 2150, from: pt(2000, 2150), to: pt(2000, 0), other: "w1" },
    ]);
  });

  it("hasta el equipo que está antes que el muro, y lo que toca no lleva distancia", () => {
    const doc = moved(kitchen(), { id: "e1", at: pt(2000, 1400), magnet: false });
    const right = gapsOf(doc, "e1").find((gap) => gap.dir.x === 1);
    const stove = doc.equipment.e2!;
    expect(right).toMatchObject({ other: "e2" });
    expect(right?.mm).toBeCloseTo(stove.position.x - stove.footprint.d / 2 - 2700, 3);
    const leaned = moved(kitchen(), { id: "e1", at: pt(2000, 400) });
    expect(gapsOf(leaned, "e1").some((gap) => gap.dir.y === -1)).toBe(false);
  });

  it("la campana no mide contra la cocina que tiene abajo", () => {
    expect(gapsOf(kitchen(), "e3").every((gap) => gap.other !== "e2")).toBe(true);
  });

  it("un vano mide hasta los extremos libres de su muro", () => {
    const doc = moved(kitchen(), { id: "v1", at: pt(1500, 0) });
    const v1 = doc.openings.v1!;
    const gaps = gapsOf(doc, "v1");
    expect(gaps.map((gap) => gap.mm)).toEqual([5000 - (v1.offset - 75) - v1.width, v1.offset - 75]);
  });

  it("un muro mide a cada lado hasta lo que tiene al frente", () => {
    const gaps = gapsOf(kitchen(), "w2");
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ dir: pt(-1, 0) });
  });

  it("lo que no está en el plano no mide nada", () => {
    expect(gapsOf(kitchen(), "zz")).toEqual([]);
  });

  it("escribir una distancia deja exactamente esa", () => {
    const doc = moved(kitchen(), { id: "e1", at: pt(2000, 2500), magnet: false });
    const left = gapsOf(doc, "e1").find((gap) => gap.dir.x === -1)!;
    const shift = left.mm - 1200;
    const next = moved(doc, { id: "e1", at: pt(2000 - shift, 2500), magnet: false });
    expect(gapsOf(next, "e1").find((gap) => gap.dir.x === -1)?.mm).toBe(1200);
  });
});
