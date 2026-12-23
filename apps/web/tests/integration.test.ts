import { readPlan } from "@arquiagent/plan-contract";
import { apply, comparePlans, type Doc, invert, resolveCommand } from "@arquiagent/plan-core";
import { planSolids, sceneOf } from "@arquiagent/scene-core";
import { componentOf } from "@arquiagent/scene-core/drawings";
import { describe, expect, it } from "vitest";

import { room } from "../../../packages/scene-core/tests/room.ts";
import { compareFinishes } from "../lib/compare/finishes.ts";
import { readForAll } from "../lib/finishes/rules.ts";
import { itemsOf } from "../lib/quote/lines.ts";

const PLAN = { kind: "plan", rotation_deg: 0 } as const;
const start = (): Doc => {
  const plan = room() as unknown as Doc & { units?: string };
  delete plan.units;
  const placed = apply(plan, [
    {
      op: "equipment.place",
      id: "e1",
      label: "Estantería",
      position: { x: 1000, y: 500 },
      rotation: 0,
      footprint: { w: 1200, d: 600 },
      height: 1800,
    },
    {
      op: "equipment.place",
      id: "e2",
      label: "Mesón",
      position: { x: 3500, y: 500 },
      rotation: 0,
      footprint: { w: 1500, d: 700 },
      height: 900,
    },
  ]);
  if (!placed.ok) throw new Error(placed.error.message);
  return placed.value;
};
const order = (doc: Doc, command: Parameters<typeof resolveCommand>[1]) => {
  const answer = resolveCommand(doc, command, PLAN);
  if (answer.kind !== "ops") throw new Error(JSON.stringify(answer));
  const next = apply(doc, answer.ops);
  if (!next.ok) throw new Error(next.error.message);
  return { doc: next.value, ops: answer.ops };
};
/** Guardado como JSON y vuelto a abrir. */
const reopened = (doc: Doc): Doc => {
  const read = readPlan(JSON.parse(JSON.stringify(doc)));
  if (!read.ok) throw new Error(`${read.reason}: ${read.detail}`);
  return read.plan as unknown as Doc;
};

describe("un plano con partes, terminaciones, zonas y luces a la vez", () => {
  const before = start();
  const grid = { kind: "grid", pitch: 25 } as const;
  const { doc: built } = order(before, {
    verb: "set_component",
    id: "e1",
    changes: [
      { part: "shelf", count: 3 },
      { part: "shelf_2", surface: grid, material: "cobre" },
    ],
  });
  const { doc, ops } = order(built, {
    verb: "raw",
    ops: [
      { op: "finish.set", target: "e2/top", finish: { material: "granito-negro" } },
      { op: "finish.set", target: "r1:floor", finish: { material: "porcelanato" } },
      {
        op: "zone.add",
        polygon: [
          { x: 1000, y: 2000 },
          { x: 2000, y: 2000 },
          { x: 2000, y: 3000 },
        ],
        finish: { material: "gres" },
      },
      {
        op: "light.add",
        kind: "pendant",
        position: { x: 3000, y: 2000 },
        z: 2000,
        lumens: 1500,
        kelvin: 3000,
      },
    ],
  });

  it("se guarda, se abre y se deshace sin perder nada", () => {
    expect(reopened(doc)).toEqual(doc);
    const back = invert(built, ops);
    if (!back.ok) throw new Error(back.error.message);
    expect(apply(doc, back.value)).toMatchObject({ ok: true, value: built });
  });

  it("la maqueta, la cotización, la lámina y la comparación dicen el mismo material", () => {
    expect(sceneOf(doc).materials).toMatchObject({
      "e1/shelf_2": { material: "cobre" },
      "e2/top": { material: "granito-negro" },
    });
    expect(planSolids(doc).solids.some(({ id }) => id === "e1/shelf_3")).toBe(true);

    const [shelving, counter] = itemsOf(doc);
    expect(shelving?.detail).toMatch(/3 niveles.*rejilla.*Cobre/);
    expect(counter?.detail).toMatch(/Granito negro/);
    // Fabricarla de otra forma no cuesta lo mismo.
    expect(shelving?.key).not.toBe(itemsOf(before)[0]?.key);

    const part = componentOf(doc, "e1")?.parts.find(({ id }) => id === "shelf_2");
    expect(part?.material).toMatch(/Cobre/);

    const told = [...comparePlans(before, doc).changes, ...compareFinishes(before, doc)]
      .map(({ text }) => text)
      .join("\n");
    expect(told).toMatch(/cambió por partes .*rejilla/);
    expect(told).toMatch(/Cobre/);
    expect(told).toMatch(/Granito negro/);
  });
});

describe("una sola parte de varias iguales", () => {
  const plan = start() as never;
  const read = (said: string) =>
    readForAll(said, { plan, view: PLAN, selected: ["e1"], last: [] } as never);

  it.each([
    "la segunda repisa de cobre",
    "la repisa de arriba de cobre",
    "la repisa de abajo del mesón de cobre",
    "el nivel 2 de acero inoxidable",
  ])("«%s» no la pintan las reglas: ni todas, ni un pedazo del piso", (said) => {
    expect(read(said)?.kind).toBe("partial");
  });

  it("toda la pieza y una parte única sí", () => {
    expect(read("la estantería de cobre")).toMatchObject({ kind: "ops" });
    expect(read("la cubierta del mesón de granito negro")).toMatchObject({ kind: "ops" });
  });
});
