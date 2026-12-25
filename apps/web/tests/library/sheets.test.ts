import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { LIMITS } from "@arquiagent/ops-schema";
import { emptyDoc } from "@arquiagent/plan-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { DEMO_ORG, DEMO_USER } from "../../lib/demo/store";
import { GOAL, goalOf } from "../../lib/library/goal";
import { placeProduct } from "../../lib/library/place";
import type { Product } from "../../lib/library/types";
import { needsWritten } from "../../lib/library/portal/written";
import { pendingOf, ROWS, SHEETS, sheetOf } from "../../lib/library/sheets";
import { addSheets } from "../../lib/library/sheet-store";
import { changeProduct, listProducts, removeProduct } from "../../lib/library/store";
import { standingOf, tagFor } from "../../lib/library/tags";
import type { Db } from "../../lib/plans/store";

describe("las fichas", () => {
  it("hay una para cada equipo de la meta, y ninguna de más", () => {
    expect(GOAL.filter((item) => !sheetOf(item))).toEqual([]);
    expect(SHEETS).toHaveLength(GOAL.length);
    expect(new Set(ROWS.map(({ row }) => row.source_key)).size).toBe(GOAL.length);
  });

  // La medida se compara con la frase de la página: en mm, cm o pulgadas.
  it.each(SHEETS.flatMap((sheet) => (sheet.dims ? [[sheet.model, sheet.dims] as const] : [])))(
    "las medidas de %s salen de su frase",
    (_, { quote, ...dims }) => {
      // El alto a veces es la suma de dos cotas del dibujo: la cubierta y el respaldo.
      const read = numbersIn(quote);
      const said = [...read, ...read.flatMap((a) => read.map((b) => a + b))];
      for (const side of Object.values(dims)) {
        const near = said.some((n) =>
          [n, n * 10, n * 1000, n * 25.4, n * 304.8].some((mm) => Math.abs(mm - side) <= 3),
        );
        expect(near, `${side} en «${quote}»`).toBe(true);
      }
    },
  );

  it("los 120 son originales: ninguno se edita", () => {
    expect(ROWS).toHaveLength(120);
    for (const { item, row } of ROWS) {
      const product = { tag: tagFor({ ...row }), brand: row.brand, name: item.model };
      expect(standingOf(product), item.model).toBe("original");
    }
  });

  it("solo la página del fabricante certifica", () => {
    for (const { item, row } of ROWS) {
      const sheet = sheetOf(item);
      const tag = tagFor({ ...row });
      expect(tag, item.model).toBe(sheet?.from === "manufacturer" ? "certified" : "file");
      if (sheet?.source) expect(needsWritten(new URL(sheet.source).hostname)).toBe(false);
    }
  });
});

it("cada una con medidas se puede poner en un plano, con su tamaño de verdad", () => {
  for (const { row } of ROWS) {
    if (!row.dims_mm) continue;
    const { name, brand, model, category, family, mount, dims_mm: dims } = row;
    const about = { name, brand, model, category, family, mount, dims, id: randomUUID() };
    const product: Product = { ...BLANK, ...about };
    const placed = placeProduct(emptyDoc(), product, { id: "e1", at: { x: 0, y: 0 } });
    const [command] = placed ?? [];
    const op = command?.verb === "raw" ? command.ops[0] : undefined;
    expect(op, name).toMatchObject({ op: "equipment.place", height: dims.h });
    if (Math.min(dims.w, dims.d) >= LIMITS.equipmentSideMm.min) {
      expect(op).toMatchObject({ footprint: { w: dims.w, d: dims.d } });
    }
  }
});
const BLANK = {
  tag: "file" as const,
  photo: null,
  model3d: null,
  source: null,
  license: null,
  licenseUrl: null,
  attribution: null,
  confirmed: false,
  generic: false,
};

/** "29-1/2", "29 1/2", "29½" y "29.5" son el mismo número. */
function numbersIn(text: string): number[] {
  const halves: Record<string, string> = {
    "¼": "1/4",
    "½": "1/2",
    "¾": "3/4",
    "⅛": "1/8",
    "⅜": "3/8",
    "⅝": "5/8",
    "⅞": "7/8",
  };
  const plain = text.replace(/[¼½¾⅛⅜⅝⅞]/g, (mark) => ` ${halves[mark]}`);
  return [...plain.matchAll(/(\d+(?:[.,]\d+)?)(?:[\s-–⁄]*(\d+)\s*[/⁄]\s*(\d+))?/g)].flatMap(
    ([, whole = "0", up, down]) => {
      const n = Number(whole.replace(",", "."));
      return up && down
        ? [n, n + Number(up) / Number(down)]
        : [n, Number(whole.replace(/[.,]/, ""))];
    },
  );
}

describe("agregarlas a la librería", () => {
  let dir: string;
  let db: Db;
  const member = { userId: DEMO_USER.id, orgId: DEMO_ORG.id, role: "architect" } as Member;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "fichas-"));
    vi.stubEnv("ARQUIAGENT_DEMO", "1");
    vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
    vi.stubGlobal("fetch", () => {
      throw new Error("no debe salir a internet");
    });
    db = demoClient() as Db;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });
  const saved = async () => (await listProducts(db, member)).filter(({ generic }) => !generic);

  it("quedan los 120 sin confirmar, y repetirlo no duplica", async () => {
    expect(await addSheets(db, member)).toEqual({ added: 120, completed: 0 });
    const products = await saved();
    expect(products).toHaveLength(120);
    expect(products.every(({ confirmed, model3d }) => !confirmed && model3d === null)).toBe(true);
    expect(goalOf(products).rows.every(({ product }) => product !== null)).toBe(true);
    expect(pendingOf(products)).toEqual({ fresh: [], lacking: [] });
    expect(await addSheets(db, member)).toEqual({ added: 0, completed: 0 });
    expect(await saved()).toHaveLength(120);
  });

  it("si se cortó, sigue con los que faltan", async () => {
    await addSheets(db, member);
    for (const { id } of (await saved()).slice(0, 7)) await removeProduct(db, member, id);
    expect(await addSheets(db, member)).toEqual({ added: 7, completed: 0 });
  });

  it("completa lo que falta en uno que ya estaba, sin cambiarle lo que tiene", async () => {
    const found = ROWS.find(({ row }) => row.dims_mm && row.requirements.length > 0);
    if (!found) throw new Error("ninguna ficha con medidas");
    const { row } = found;
    const mine = { org_id: member.orgId, name: "El mío", brand: row.brand, model: row.model };
    const dims_mm = { w: 1, d: 2, h: 3 };
    await db.from("catalog_item").insert({ ...mine, category: "x", source_key: "a", dims_mm });
    expect(await addSheets(db, member)).toEqual({ added: 119, completed: 1 });
    const product = (await saved()).find(({ name }) => name === "El mío");
    expect(product?.dims).toEqual(dims_mm);
    expect(product?.facts?.length).toBe(row.requirements.length);
  });

  it("uno confirmado no se toca", async () => {
    const { brand, model } = ROWS[0]!.row;
    const dims_mm = { w: 1, d: 2, h: 3 };
    const mine = { org_id: member.orgId, name: "Listo", brand, model, category: "x", dims_mm };
    await db.from("catalog_item").insert({ ...mine, source_key: "a" });
    const { id } = (await saved())[0]!;
    await changeProduct(db, member, id, { confirmed: true });
    expect(await addSheets(db, member)).toEqual({ added: 119, completed: 0 });
  });
});

it("las medidas de la guía `equipos-de-cocina` son las de estas fichas", () => {
  const path = resolve(import.meta.dirname, "../../../../knowledge/equipos-de-cocina/SKILL.md");
  const lines = readFileSync(path, "utf8").split("\n");
  let checked = 0;
  for (const type of new Set(ROWS.map(({ item }) => item.type))) {
    const line = lines.find((text) => text.startsWith(`| ${type} | `) && /\| \d+ \|$/.test(text));
    if (!line) continue;
    const dims = ROWS.flatMap(({ item }) =>
      item.type === type ? (sheetOf(item)?.dims ?? []) : [],
    );
    const range = (side: "w" | "d" | "h"): string => {
      const all = dims.map((size) => size[side]);
      const [low, high] = [Math.min(...all), Math.max(...all)];
      return low === high ? `${low}` : `${low} a ${high}`;
    };
    expect(line).toBe(
      `| ${type} | ${range("w")} | ${range("d")} | ${range("h")} | ${dims.length} |`,
    );
    checked += 1;
  }
  expect(checked).toBeGreaterThanOrEqual(8);
});

it("cada cifra de `equipos-familias` y `equipos-instalacion` está en la ficha que nombra", () => {
  const read = (name: string): string[] =>
    readFileSync(
      resolve(import.meta.dirname, `../../../../knowledge/${name}/SKILL.md`),
      "utf8",
    ).split("\n");
  // Conexiones: el modelo va en la segunda columna y sus números tienen que estar en lo que pide.
  const text = read("equipos-instalacion");
  const from = text.findIndex((line) => line.startsWith("## Conexiones leídas"));
  const to = text.findIndex((line, i) => i > from && line.startsWith("## "));
  const rows = text.slice(from, to).filter((line) => /^\| [^-]/.test(line));
  const wrong: string[] = [];
  for (const line of rows.slice(1)) {
    const [, , model = "", asks = ""] = line.split("|").map((cell) => cell.trim());
    const sheet = SHEETS.find((one) => model === `${one.brand} ${one.model}`);
    if (!sheet) {
      wrong.push(`${model}: no está`);
      continue;
    }
    const said = JSON.stringify([sheet.needs, sheet.note]);
    // "2 tomas" y "de 6 bandejas" son palabras; se miran las cifras con su unidad.
    for (const [figure = ""] of asks.matchAll(
      /\d[\d.,/ ]*(?=\s?(?:"|kW|W\b|V\b|BTU|mm|m³|°C|A\b|CFM))/g,
    )) {
      for (const part of figure.trim().split(/ |-/)) {
        if (!said.includes(part)) wrong.push(`${model}: ${part}`);
      }
    }
  }
  // Familias: "914 × 686 (Vulcan VCRB36)".
  let sized = 0;
  for (const line of read("equipos-familias")) {
    for (const [, w, d, name = ""] of line.matchAll(/(\d+) × (\d+)[ ,]\(?([A-Z][^)×]+)\)/g)) {
      const code = name.split(" ").at(-1) ?? "";
      const sheet = SHEETS.find((one) => `${one.brand} ${one.model}`.includes(code));
      if (sheet?.dims?.w !== Number(w) || sheet.dims.d !== Number(d)) wrong.push(`${name} ${w}`);
      sized += 1;
    }
  }
  expect(wrong).toEqual([]);
  expect(rows.length).toBeGreaterThan(20);
  expect(sized).toBeGreaterThanOrEqual(12);
});
