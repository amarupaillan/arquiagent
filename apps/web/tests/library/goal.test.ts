import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { GOAL, type GoalItem, goalOf } from "../../lib/library/goal";
import { goalTable } from "../../lib/library/goal-table";
import type { Product } from "../../lib/library/types";

const item = (over: Partial<GoalItem>): GoalItem => ({
  group: "frio",
  type: "Refrigerador vertical",
  brand: "True",
  model: "T-49-HC",
  why: "dos puertas, el tamaño habitual",
  whySource: null,
  source: "https://www.truemfg.com/product/t-49-hc/",
  model3d: "yes",
  note: "",
  ...over,
});
const product = (over: Partial<Product>): Product => ({
  id: "p1",
  tag: "certified",
  name: "T-49-HC Reach-In",
  brand: "True",
  model: "T-49-HC",
  family: "equipment",
  category: "refrigerador",
  dims: { w: 1375, d: 750, h: 1991 },
  mount: null,
  photo: null,
  model3d: null,
  source: null,
  license: null,
  licenseUrl: null,
  attribution: null,
  confirmed: false,
  generic: false,
  ...over,
});
const glb = (ready: boolean) => ({ url: "/x", format: ready ? "glb" : "rfa", ready, bounds: null });
const lack = (over: Partial<GoalItem>, products: Product[] = [], permitted = true) =>
  goalOf(products, () => permitted, [item(over)]).rows[0]?.lack;

it("son 120, sin repetir, con el reparto pedido y una página en cada uno", () => {
  const counts: Record<string, number> = {};
  for (const { group } of GOAL) counts[group] = (counts[group] ?? 0) + 1;
  expect(counts).toEqual({
    coccion: 30,
    frio: 20,
    lavado: 12,
    preparacion: 15,
    acero: 18,
    extraccion: 8,
    autoservicio: 12,
    bar: 5,
  });
  const names = GOAL.map(({ brand, model }) => `${brand} ${model}`.toLowerCase());
  expect(new Set(names).size).toBe(120);
  // Sin página se dice, en vez de inventarla.
  for (const { source, note } of GOAL) if (source === null) expect(note).toMatch(/por confirmar/i);
});

it("la tabla de docs es la misma lista", () => {
  const file = fileURLToPath(
    new URL("../../../../docs/catalogo/lista-equipos.md", import.meta.url),
  );
  expect(readFileSync(file, "utf8")).toBe(goalTable());
});

it("reconoce el mismo modelo escrito de otra forma, y no uno parecido", () => {
  const has = (over: Partial<Product>, model = "T-49-HC", brand = "True") =>
    goalOf([product(over)], undefined, [item({ model, brand })]).sheets === 1;
  expect(has({})).toBe(true);
  expect(has({ model: null, name: "True T 49 HC" })).toBe(true);
  expect(has({ model: "T-49F-HC", name: "T-49F-HC" })).toBe(false);
  expect(has({ model: "XT-49-HC", name: "XT-49-HC" })).toBe(false);
  expect(has({ brand: "Turbo Air" })).toBe(false);
  expect(has({ generic: true })).toBe(false);
  const combi = { brand: "Rational", model: null, name: "iCombi Pro 6-1/1 combi oven" };
  expect(has(combi, "iCombi Pro 6-1/1", "Rational")).toBe(true);
  expect(has(combi, "iCombi Pro 10-1/1", "Rational")).toBe(false);
  const code = { brand: "Electrolux Professional", model: "727738", name: "Abatidor 727738" };
  expect(has(code, "SkyLine ChillS 101 (727738)", "Electrolux Professional")).toBe(true);
});

it("dice por qué falta cada uno", () => {
  expect(lack({})).toBe("sheet");
  expect(lack({}, [], false)).toBe("permission");
  expect(lack({ source: null })).toBe("unconfirmed");
  expect(lack({}, [product({})])).toBe("model");
  // Está en la librería, pero no se sabe nada de él.
  expect(lack({}, [product({ dims: null })])).toBe("sheet");
  const facts = [{ type: "power", spec: "0,5 kW" }];
  expect(lack({}, [product({ dims: null, facts })])).toBe("model");
  expect(lack({ model3d: "account" }, [product({})])).toBe("account");
  expect(lack({ model3d: "unseen" }, [product({})])).toBe("unpublished");
  expect(lack({}, [product({ model3d: glb(false) })])).toBe("format");
  expect(lack({}, [product({ model3d: glb(true) })])).toBeNull();
});

it("si está dos veces cuenta una, la que trae el 3D", () => {
  const goal = goalOf([product({}), product({ id: "p2", model3d: glb(true) })], undefined, [
    item({}),
  ]);
  expect(goal).toMatchObject({ total: 1, sheets: 1, models: 1, lacks: [] });
  expect(goal.rows[0]?.product).toBe("p2");
});
