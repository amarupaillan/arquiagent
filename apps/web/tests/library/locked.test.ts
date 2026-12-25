import type { Op } from "@arquiagent/ops-schema";
import { apply, type Doc, emptyDoc, resolveCommand } from "@arquiagent/plan-core";
import { describe, expect, it } from "vitest";

import { GENERIC } from "../../lib/library/kinds";
import { COPY_LABEL, halfOriginal, lockedAnswer, lockedPiece } from "../../lib/library/locked";
import { placeProduct, swapOps } from "../../lib/library/place";
import type { Product } from "../../lib/library/types";
import { PLAN_VIEW, runCommands } from "../../lib/plans/run-command";

const base = GENERIC.find((item) => item.id === "base:combi_oven")!;
const oven: Product = {
  ...base,
  id: "11111111-1111-4111-8111-111111111111",
  tag: "certified",
  name: "XEVC-0711 Combi Oven",
  brand: "Unox",
  model: "XEVC-0711",
  dims: { w: 750, d: 783, h: 843 },
  generic: false,
};
const bigger: Product = {
  ...oven,
  id: "22222222-2222-4222-8222-222222222222",
  model: "XEVC-1011",
  dims: { w: 750, d: 900, h: 1010 },
};
const own: Product = {
  ...base,
  id: "33333333-3333-4333-8333-333333333333",
  tag: "own",
  name: "Horno combi 600 × 600",
  dims: { w: 600, d: 600, h: 800 },
  component: { material: "cobre", parts: {} },
  generic: false,
};
const huge: Product = { ...oven, id: "4", model: "ZZ-1", dims: { w: 4600, d: 800, h: 900 } };
const fridge: Product = { ...oven, id: "5", category: "refrigerador", name: "TS-49" };

const wall = (id: string, a: [number, number], b: [number, number]): Op => ({
  op: "wall.add",
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  thickness: 100,
  kind: "existing",
});
function room(product = oven): Doc {
  const walls = apply(emptyDoc(), [
    wall("n", [0, 0], [4000, 0]),
    wall("e", [4000, 0], [4000, 3000]),
    wall("s", [4000, 3000], [0, 3000]),
    wall("w", [0, 3000], [0, 0]),
  ]);
  if (!walls.ok) throw new Error("muros");
  const commands = placeProduct(walls.value, product, { id: "e1", at: { x: 2000, y: 500 } })!;
  const ran = runCommands(walls.value, commands, PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  return ran.doc;
}
const after = (doc: Doc, answer: ReturnType<typeof lockedAnswer>, index: number) => {
  const ran = runCommands(doc, [answer.options[index]!.command], PLAN_VIEW, resolveCommand);
  if (ran.kind !== "ops") throw new Error(JSON.stringify(ran));
  return ran.doc;
};

describe("un producto de marca no se modifica", () => {
  const all = [fridge, huge, bigger, own, oven, ...GENERIC];

  it("lo dice, ofrece otros que caben y una copia propia", () => {
    const { text, options } = lockedAnswer({ doc: room(), id: "e1", products: all });
    expect(text).toBe("«Horno combi Unox XEVC-0711» es un producto de marca y no se modifica.");
    // Ni el que no cabe, ni el de otro tipo, ni el mismo, ni las genéricas.
    expect(options.map((item) => item.label)).toEqual([
      "Cambiar por «Horno combi Unox XEVC-1011»",
      "Cambiar por «Horno combi 600 × 600»",
      COPY_LABEL,
    ]);
  });

  it("otro modelo queda con su ficha y con la espalda en el mismo muro", () => {
    const doc = room();
    const answer = lockedAnswer({ doc, id: "e1", products: all });
    const swapped = after(doc, answer, 0);
    expect(swapped.equipment["e1"]).toMatchObject({
      catalog_id: bigger.id,
      provisional: false,
      footprint: { w: 750, d: 900 },
      height: 1010,
      attach: { to: { kind: "wall", wall_id: "n" } },
    });
    expect(swapped.equipment["e1"]!.position.y).toBeCloseTo(50 + 450, 0);
    expect(swapped.facts["e1.footprint"]).toMatchObject({ source: "catalog", ref: bigger.id });

    const mine = after(doc, answer, 1);
    expect(mine.equipment["e1"]).toMatchObject({
      label: "Horno combi",
      library_id: own.id,
      provisional: true,
      component: { material: "cobre" },
      attach: { to: { kind: "wall", wall_id: "n" } },
    });
    expect(mine.equipment["e1"]).not.toHaveProperty("catalog_id");
    expect(mine.equipment["e1"]!.position.y).toBeCloseTo(50 + 300, 0);
  });

  it("la copia pierde la marca y conserva medidas y lugar; la ficha pasa a supuesta", () => {
    const doc = room();
    const answer = lockedAnswer({ doc, id: "e1", products: [oven] });
    const copy = after(doc, answer, 0);
    const { catalog_id: _id, ...before } = doc.equipment["e1"]!;
    expect(copy.equipment["e1"]).toEqual({ ...before, label: "Horno combi", provisional: true });
    expect(copy.facts["e1.footprint"]).toEqual({ source: "default", sure: "assumed" });
    expect(copy.facts["e1.height"]).toEqual({ source: "default", sure: "assumed" });
  });

  it("con un toque queda la copia y el cambio que había pedido", () => {
    const doc = room();
    const then: Op[] = [
      {
        op: "equipment.set",
        id: "e1",
        patch: { component: { parts: { door: { material: "cobre" } } } },
      },
    ];
    const copy = after(doc, lockedAnswer({ doc, id: "e1", products: [oven], then }), 0);
    expect(copy.equipment["e1"]?.component?.parts["door"]?.material).toBe("cobre");
  });

  it("si el cambio no se puede, ofrece la copia sola", () => {
    const doc = room();
    const then: Op[] = [
      { op: "equipment.set", id: "e1", patch: { footprint: { w: 4900, d: 700 } } },
    ];
    const copy = after(doc, lockedAnswer({ doc, id: "e1", products: [], then }), 0);
    expect(copy.equipment["e1"]).toMatchObject({ label: "Horno combi", footprint: { w: 750 } });
  });

  it("conserva lo que le da la forma y no se cae con una marca rara", () => {
    const doc = room();
    doc.equipment["e1"]!.label = "Cocina 6 quemadores A+B (Pro) X-1";
    doc.equipment["e1"]!.category = "cocina";
    const range = { ...oven, brand: "A+B (Pro)", model: "X-1" };
    const answer = lockedAnswer({ doc, id: "e1", products: [range] });
    expect(after(doc, answer, 0).equipment["e1"]?.label).toBe("Cocina 6 quemadores");
  });

  it("un archivo 3D sin marca se dice como lo que es, y lo que no está no se cae", () => {
    const source = { site: "polyhaven.com", url: "https://polyhaven.com/a/x" };
    const none = { brand: null, model: null, name: "Horno viejo" };
    const file: Product = { ...oven, ...none, tag: "file", source };
    const doc = room(file);
    expect(lockedAnswer({ doc, id: "e1", products: [file] }).text).toContain("modelo 3D");
    expect(lockedAnswer({ doc, id: "nada", products: [] }).options).toEqual([]);
    const unknown: Product = { ...file, source: null };
    expect(lockedAnswer({ doc, id: "e1", products: [unknown] }).text).toContain("por confirmar");
  });

  it("no queda a medias: ni una copia con la marca, ni la marca con otra medida", () => {
    const doc = room();
    const set = (patch: Extract<Op, { op: "equipment.set" }>["patch"]) => {
      const next = apply(doc, [{ op: "equipment.set", id: "e1", patch }]);
      if (!next.ok) throw new Error(next.error.message);
      return halfOriginal(doc as never, next.value as never, all);
    };
    expect(set({ catalog_id: null })).toContain("nombre de la marca");
    expect(set({ catalog_id: null, label: "Horno combi" })).toBeNull();
    expect(set({ catalog_id: bigger.id })).toContain("medidas de su ficha");
    const { w, d, h } = bigger.dims!;
    expect(set({ catalog_id: bigger.id, footprint: { w, d }, height: h })).toBeNull();
    expect(set({ label: "Horno" })).toBeNull();
  });

  it("un mueble propio para un equipo de marca se cambia; el equipo de marca, no", () => {
    const named = (label: string) => {
      const piece = { ...room(own).equipment["e1"]!, label };
      const build = { ...piece, build: { rows: 2 } };
      const plan = (one: object) => ({ equipment: { e1: one } }) as never;
      return [
        lockedPiece(piece as never, all)?.label ?? null,
        halfOriginal(plan(piece), plan(build), all),
      ];
    };
    expect(named("Mesón para horno Rational")).toEqual([null, null]);
    expect(named("Horno Rational")).toEqual(["Horno Rational", expect.stringContaining("marca")]);
  });

  it("algo guardado como propio que nombra una marca entra bloqueado al plano", () => {
    const fake: Product = { ...own, name: "Horno Rational" };
    expect(room(fake).equipment["e1"]?.catalog_id).toBe(own.id);
    expect(room(own).equipment["e1"]?.catalog_id).toBeUndefined();
  });
});

it("un producto puesto sobre lo que parecía un mueble es un equipo", () => {
  const doc = room();
  doc.equipment["e1"]!.group = "furniture";
  doc.facts["e1.label"] = { source: "import", sure: "assumed" };
  const done = apply(doc, swapOps(doc.equipment["e1"]!, bigger)!);
  if (!done.ok) throw new Error(done.error.message);
  expect(done.value.equipment["e1"]).not.toHaveProperty("group");
  expect(done.value.facts).not.toHaveProperty(["e1.label"]);
});
