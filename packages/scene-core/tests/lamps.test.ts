import { apply, type Doc } from "@arquiagent/plan-core";
import type { Luminaire } from "@arquiagent/ops-schema";
import { describe, expect, it } from "vitest";

import {
  describePlan,
  emptyScene,
  lampColour,
  lampRadiance,
  LAMP_KINDS,
  meshSolid,
  meshVolume,
  placedLamps,
  planSolids,
  spacesOf,
  suggestLights,
} from "../src/index.ts";
import { P, room, zone } from "./room.ts";

const lit = (lights: Partial<Luminaire>[], more: Parameters<typeof room>[0] = {}) =>
  room({
    ...more,
    lights: Object.fromEntries(
      lights.map((l, i) => [
        `l${i + 1}`,
        { id: `l${i + 1}`, kind: "panel", position: P(3000, 2000), kelvin: 4000, ...l },
      ]),
    ) as Record<string, Luminaire>,
  });
const lampsOf = (plan: ReturnType<typeof room>) =>
  placedLamps(plan, planSolids(plan).solids, spacesOf(plan), P(5000, 3000));

describe("luces de la maqueta", () => {
  it("sin luces propias hay unas supuestas; con una propia, solo las propias", () => {
    const supposed = lampsOf(room());
    expect(supposed.length).toBeGreaterThan(1);
    expect(supposed.every((l) => l.id === undefined && l.space === "r1")).toBe(true);
    expect(lampsOf(lit([{}])).map((l) => l.id)).toEqual(["l1"]);
    // Apagada también es una decisión.
    expect(lampsOf(lit([{ off: true }])).map((l) => l.lumens)).toEqual([0]);
  });

  it("va pegada al cielo que tiene encima, y a la altura que se le diga", () => {
    expect(lampsOf(lit([{}]))[0]?.at.z).toBe(2400 - LAMP_KINDS.panel.below);
    const low = { ceilings: { c1: zone("c1", 2000, 4000, 2200) } };
    expect(lampsOf(lit([{}], low))[0]?.at.z).toBe(2200 - LAMP_KINDS.panel.below);
    expect(lampsOf(lit([{ z: 2000 }]))[0]?.at.z).toBe(2000);
    // Una colgante no queda a la altura de la cabeza.
    expect(lampsOf(lit([{ kind: "pendant" }]))[0]?.at.z).toBe(1900);
  });

  it("cada tipo se dibuja entero, bajo el cielo", () => {
    for (const kind of ["panel", "downlight", "linear", "pendant"] as const) {
      const { solids } = planSolids(lit([{ kind, rotation: 30 }]));
      const mine = solids.filter((s) => s.entity === "l1");
      expect(mine.map((s) => s.id)).toEqual(expect.arrayContaining(["l1/body", "l1/glow"]));
      for (const solid of mine) {
        const mesh = meshSolid(solid);
        expect(meshVolume(mesh)).toBeGreaterThan(0);
        for (let i = 2; i < mesh.positions.length; i += 3) {
          expect(mesh.positions[i]).toBeLessThanOrEqual(2400);
        }
      }
    }
    expect(planSolids(lit([{}]), { phase: "today" }).solids.some((s) => s.entity === "l1")).toBe(
      false,
    );
  });

  it("3000 K es más cálida que 4500 K y 6500 K más fría, con la misma luz", () => {
    const [warm, neutral, cold] = [3000, 4500, 6500].map(lampColour) as [
      ReturnType<typeof lampColour>,
      ReturnType<typeof lampColour>,
      ReturnType<typeof lampColour>,
    ];
    neutral.forEach((c) => expect(c).toBeCloseTo(1, 5));
    expect(warm[0]).toBeGreaterThan(warm[2] * 1.5);
    expect(cold[2]).toBeGreaterThan(cold[0] * 1.2);
    for (const c of [warm, cold]) {
      expect(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]).toBeCloseTo(1, 5);
    }
    // Un panel normal alumbra como los que ya había en las fotos.
    const [r, g, b] = lampRadiance(lampsOf(lit([{}]))[0]!);
    expect(r).toBeGreaterThan(9.5);
    expect(g).toBeCloseTo(10, 0);
    expect(b).toBeGreaterThan(8);
  });

  it("las supuestas se pueden pasar al plano, y quedan en el mismo lugar", () => {
    const plan = room();
    const before = lampsOf(plan);
    const ops = suggestLights(plan, planSolids(plan).solids, spacesOf(plan), "r1");
    const result = apply(plan as Doc, ops);
    if (!result.ok) throw new Error(result.error.message);
    const after = lampsOf(result.value);
    const place = (l: (typeof after)[number]) => [l.at.x, l.at.y, l.kelvin, l.lumens];
    expect(after.map(place).sort()).toEqual(before.map(place).sort());
    expect(suggestLights(plan, [], spacesOf(plan), "nadie")).toEqual([]);
  });
});

describe("de qué es cada cosa", () => {
  const plan = room({
    equipment: {
      e1: {
        id: "e1",
        label: "mesón",
        position: P(3000, 500),
        rotation: 0,
        footprint: { w: 1200, d: 700 },
      },
    } as never,
  });
  const scene = {
    ...emptyScene("p"),
    materials: {
      "e1/top": { material: "granito_negro" },
      "r1:floor": { material: "porcelanato_gris_60x60" },
      "r1:walls": { material: "ceramica_blanca_20x20", up_to_z: 1500 },
    },
  };

  it("nombra cada parte con su material, y dice cuál es supuesto", () => {
    const parts = describePlan(plan, scene).finishesOf("e1");
    const top = parts.find((p) => p.part === "Cubierta");
    expect(top).toMatchObject({ assumed: false, material: { name: "Granito negro" } });
    expect(top?.targets).toEqual(["e1/top"]);
    expect(parts.find((p) => p.part === "Patas")).toMatchObject({ assumed: true });
  });

  it("de un recinto dice piso, muros y cielo; de un muro, sus lados", () => {
    const told = describePlan(plan, scene);
    expect(told.finishesOf("r1").map((p) => [p.part, p.material.key, p.assumed])).toEqual([
      ["Piso", "porcelanato_gris_60x60", false],
      ["Muros", "ceramica_blanca_20x20", false],
      ["Muros", "pintura_blanca", true],
      ["Cielo", "cielo_yeso_carton", true],
    ]);
    const wall = told.finishesOf("w1").map((p) => `${p.part}: ${p.material.key}`);
    expect(wall).toContain("Lado de Cocina: ceramica_blanca_20x20");
    expect(wall).toContain("Lado de afuera: pintura_blanca");
    expect(told.finishesOf("nada")).toEqual([]);
  });
});
