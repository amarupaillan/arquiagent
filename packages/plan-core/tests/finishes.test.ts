import type { Op } from "@arquiagent/ops-schema";
import { PlanDoc, readPlan } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { apply, diffDocs, type Doc, docsEqual, emptyDoc, invert } from "../src/index.ts";

const must = (doc: Doc, ops: readonly Op[]): Doc => {
  const result = apply(doc, ops);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};
const base = must(emptyDoc(), [
  { op: "space.add", id: "r1", name: "Cocina", anchor: { x: 0, y: 0 } },
  {
    op: "equipment.place",
    id: "e2",
    label: "Mesón",
    position: { x: 0, y: 0 },
    rotation: 0,
    footprint: { w: 1500, d: 700 },
  },
]);
const GREY = {
  material: "porcelanato",
  color: "#c3c5c4",
  tile: { w: 200, h: 200 },
  joint: { mm: 2 },
} as const;
const square = (side: number) => [
  { x: 0, y: 0 },
  { x: side, y: 0 },
  { x: side, y: side },
  { x: 0, y: side },
];

describe("terminaciones en el plano", () => {
  it("un plano sin terminaciones no las menciona: lo abre también la versión anterior", () => {
    expect(base).not.toHaveProperty("finishes");
    expect(base).not.toHaveProperty("zones");
  });

  it("guarda tono, palmeta y junta, y se vuelve a leer igual", () => {
    const doc = must(base, [{ op: "finish.set", target: "r1:floor", finish: GREY }]);
    expect(doc.finishes).toEqual({ "r1:floor": GREY });
    const read = readPlan(JSON.parse(JSON.stringify(doc)));
    expect(read.ok && read.plan.finishes).toEqual(doc.finishes);
    expect(docsEqual(base, doc)).toBe(false);
    expect(diffDocs(base, doc).finishes).toEqual(["r1:floor"]);
  });

  it("deshacer deja el plano idéntico, con y sin terminaciones de antes", () => {
    const first: Op[] = [{ op: "finish.set", target: "*:floor", finish: GREY }];
    const more: Op[] = [
      { op: "finish.set", target: "*:floor", finish: { material: "cobre" } },
      { op: "zone.add", polygon: square(1000), finish: GREY },
      { op: "equipment.remove", id: "e2" },
    ];
    const one = must(base, first);
    for (const [before, ops] of [
      [base, first],
      [one, more],
      [must(one, [{ op: "finish.set", target: "e2/top", finish: { material: "cobre" } }]), more],
    ] as const) {
      const token = invert(before, ops);
      if (!token.ok) throw new Error(token.error.message);
      const back = apply(must(before, ops), token.value);
      expect(back.ok && JSON.stringify(back.value)).toBe(JSON.stringify(before));
    }
  });

  it("sacar la última la deja como si nunca hubiera habido", () => {
    const doc = must(base, [{ op: "finish.set", target: "e2/top", finish: { material: "cobre" } }]);
    expect(must(doc, [{ op: "finish.clear", target: "e2/top" }])).toEqual(base);
  });

  it("borrar una pieza se lleva las suyas y no las de otra", () => {
    const doc = must(base, [
      { op: "finish.set", target: "e2/top", finish: { material: "cobre" } },
      { op: "finish.set", target: "e2", finish: { material: "laton" } },
      { op: "finish.set", target: "r1:floor", finish: GREY },
      { op: "equipment.remove", id: "e2" },
    ]);
    expect(Object.keys(doc.finishes ?? {})).toEqual(["r1:floor"]);
  });

  it("una zona cambia de terminación por su id, y su id no se reutiliza", () => {
    const doc = must(base, [{ op: "zone.add", polygon: square(1000), finish: GREY }]);
    expect(Object.keys(doc.zones ?? {})).toEqual(["z1"]);
    const red = must(doc, [{ op: "finish.set", target: "z1", finish: { material: "epoxico" } }]);
    expect(red.zones?.["z1"]?.finish).toEqual({ material: "epoxico" });
    expect(red.finishes).toBeUndefined();
    const again = must(doc, [
      { op: "zone.delete", id: "z1" },
      { op: "zone.add", polygon: square(500), finish: GREY },
    ]);
    expect(Object.keys(again.zones ?? {})).toEqual(["z2"]);
  });

  it.each<[string, Op]>([
    ["de una pieza que no está", { op: "finish.set", target: "e9/top", finish: GREY }],
    ["que no hay", { op: "finish.clear", target: "e2" }],
    [
      "en una zona con una entrada",
      {
        op: "zone.add",
        polygon: [...square(1000).slice(0, 3), { x: 900, y: 100 }],
        finish: GREY,
      },
    ],
    ["en una zona sin superficie", { op: "zone.add", polygon: square(0), finish: GREY }],
    ["una zona que no está", { op: "zone.delete", id: "z7" }],
  ])("rechaza la terminación %s", (_, op) => {
    expect(apply(base, [op]).ok).toBe(false);
  });

  it.each([
    { ...GREY, tile: { w: 5, h: 200 } },
    { ...GREY, color: "gris" },
    { ...GREY, joint: { mm: 80 } },
    { ...GREY, laying: "zigzag" },
  ])("no guarda medidas ni colores imposibles", (finish) => {
    expect(PlanDoc.safeParse({ ...base, finishes: { "r1:floor": finish } }).success).toBe(false);
  });
});
