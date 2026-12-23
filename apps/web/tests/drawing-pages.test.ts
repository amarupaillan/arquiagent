import { readFileSync } from "node:fs";

import type { PlanDoc } from "@arquiagent/plan-contract";
import { describe, expect, it } from "vitest";

import { straight } from "../components/drawings/section-picker";
import { across } from "../components/drawings/sheets-desk";
import { drawingHref, DrawingQuery, pagesFor } from "../lib/plans/drawing-pages";

const plan = JSON.parse(
  readFileSync(
    new URL("../../../packages/plan-contract/fixtures/cocina-en-l.json", import.meta.url),
    "utf8",
  ),
) as PlanDoc;
const read = (href: string) =>
  DrawingQuery.safeParse(Object.fromEntries(new URL(href, "http://x").searchParams));

describe("la dirección de una lámina", () => {
  it("lleva al archivo lo mismo que se ve en la pantalla", () => {
    const line = { a: { x: -100.4, y: 1500 }, b: { x: 6200, y: 1500 }, flip: true };
    const query = read(drawingHref("p", "v", "pdf", { tipo: "corte", line }));
    expect(query.data).toEqual({
      tipo: "corte",
      linea: { a: { x: -100, y: 1500 }, b: { x: 6200, y: 1500 } },
      lado: "otro",
    });
  });

  it("pide una sola elevación por su nombre", () => {
    const id = pagesFor(plan, { tipo: "elevaciones" })[1]?.id as string;
    const query = read(drawingHref("p", "v", "dxf", { tipo: "elevaciones", cual: id }));
    expect(pagesFor(plan, query.data as DrawingQuery).map((p) => p.id)).toEqual([id]);
  });

  it.each(["1,2,3", "1,2,3,x", "1e9,0,0,0", "1,2,3,4,5", "99999999,0,0,0", ""])(
    "no acepta la línea %j",
    (linea) => {
      expect(DrawingQuery.safeParse({ tipo: "corte", linea }).success).toBe(false);
    },
  );

  it("un corte sin línea, o fuera del plano, no da ninguna lámina", () => {
    expect(pagesFor(plan, { tipo: "corte" })).toEqual([]);
    const far = { a: { x: 90000, y: 0 }, b: { x: 95000, y: 0 } };
    expect(pagesFor(plan, { tipo: "corte", linea: far })).toEqual([]);
  });
});

describe("la línea del corte", () => {
  it("se endereza si quedó casi derecha", () => {
    const a = { x: 0, y: 0 };
    expect(straight(a, { x: 1000, y: 60 })).toEqual({ x: 1000, y: 0 });
    expect(straight(a, { x: -60, y: 1000 })).toEqual({ x: 0, y: 1000 });
    expect(straight(a, { x: 1000, y: 700 })).toEqual({ x: 1000, y: 700 });
  });

  it.each(["x", "y"] as const)("de lado a lado por el medio siempre corta algo: %s", (axis) => {
    expect(pagesFor(plan, { tipo: "corte", linea: across(plan, axis) })).toHaveLength(1);
  });
});
