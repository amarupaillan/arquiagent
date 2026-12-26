import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

import type { Doc } from "@arquiagent/plan-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { SEEDED, seedDemo } from "../../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoRow, demoStore } from "../../lib/demo/store";
import { servicesPayload, servicesWorkbook } from "../../lib/services/export";
import { loadServices, readFacts } from "../../lib/services/store";

const member: Member = {
  userId: DEMO_USER.id,
  email: DEMO_USER.email,
  orgId: DEMO_ORG.id,
  role: "architect",
  displayName: null,
};
const plan = SEEDED.simple;
const PRODUCT = "33333333-3333-4333-8333-333333333333";
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "instalaciones-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", folder);
  seedDemo(demoStore());
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true });
});

/** El primer equipo del plano pasa a ser un producto de la librería de esa organización. */
function useProduct(orgId: string): void {
  demoStore().change((tables) => {
    const last = tables.revision
      .filter((row) => row.project_id === plan)
      .sort((a, b) => Number(b.seq) - Number(a.seq))[0];
    const [first] = Object.values((last?.doc as Doc).equipment);
    if (!first) throw new Error("el plano no tiene equipos");
    first.catalog_id = PRODUCT;
    const row = {
      id: PRODUCT,
      org_id: orgId,
      name: "Horno <A> & B",
      category: "horno",
      source_url: "javascript:alert(1)",
      requirements: [
        { type: "power", spec: "10,8 kW", source: "ficha.pdf · Potencia eléctrica 10,8 kW" },
        { type: "gas", spec: null },
        { type: "drain", spec: "DN 50" },
        { type: "none", spec: "water_cold", source: "ficha.pdf" },
        { type: "none", spec: "water_hot", source: "ficha.pdf" },
      ],
    };
    tables.catalog_item.push(demoRow("catalog_item", row, tables.catalog_item));
  });
}

const load = (version?: string) => loadServices(demoClient(), member, plan, version);
const fileOf = async () => ({
  company: "Techline",
  name: "Plano A",
  version: 2,
  date: "26-12-2026",
  table: (await load()).table,
});

describe("cuadro de un plano guardado", () => {
  it("cruza la última versión con la ficha de cada equipo", async () => {
    useProduct(DEMO_ORG.id);
    const view = await load();
    expect(view.version).toMatchObject({ seq: 2, isLast: true });
    const row = view.table.rows[0];
    expect(row).toMatchObject({ name: "Horno <A> & B", sheet: "read", unconfirmed: true });
    // Una dirección que no es una página pública nunca llega a ser un enlace.
    expect(row?.url).toBeNull();
    expect(row?.cells.gas).toEqual({ state: "unknown" });
    expect(view.table.power).toMatchObject({ watts: 10_800, counted: 1 });
  });

  it("no usa productos de otra organización", async () => {
    useProduct("99999999-9999-4999-8999-999999999999");
    expect((await load()).table.rows.every(({ sheet }) => sheet === "none")).toBe(true);
  });

  it("dice cuando la versión o el plano no existen", async () => {
    await expect(load(PRODUCT)).rejects.toMatchObject({ status: 404 });
    await expect(loadServices(demoClient(), member, PRODUCT)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("un dato que no se entiende no bota los demás", () => {
    expect(readFacts([{ type: "gas", spec: "3/4" }, { type: 3 }, null])).toEqual([
      { type: "gas", spec: "3/4", source: null },
    ]);
    expect(readFacts("nada")).toEqual([]);
  });

  it("el Excel y el PDF llevan lo mismo que la pantalla, y la fuente de cada dato", async () => {
    useProduct(DEMO_ORG.id);
    const file = await fileOf();
    const payload = JSON.parse(servicesPayload(file)) as {
      columns: string[];
      groups: Array<{ rows: Array<{ cells: Array<{ text: string; known: boolean }> }> }>;
      sources: Array<{ lines: string[] }>;
    };
    const cells = payload.groups[0]?.rows[0]?.cells;
    expect(cells).toHaveLength(payload.columns.length);
    expect(cells?.map(({ text }) => text)).toEqual([
      "10,8 kW",
      "Sin dato",
      "No lleva",
      "No lleva",
      "DN 50",
      "Sin dato",
    ]);
    expect(payload.sources[0]?.lines).toEqual([
      "Electricidad: 10,8 kW — ficha.pdf · Potencia eléctrica 10,8 kW",
      "Desagüe: DN 50 — Sin fuente: por confirmar",
      "No lleva: Agua fría, Agua caliente — ficha.pdf",
    ]);

    const [table = "", sources = ""] = sheetsIn(servicesWorkbook(file));
    expect(table).toContain("Horno &lt;A&gt; &amp; B");
    // Pasada la columna G, cada celda sigue teniendo su letra.
    expect(table).toMatch(/r="K6"[^>]*><is><t[^>]*>Avisos/);
    expect(table).not.toContain("undefined");
    expect(sources).toContain("Sin fuente: por confirmar");
  });
});

/** Las hojas del .xlsx, en orden. */
function sheetsIn(bytes: Uint8Array): string[] {
  const data = Buffer.from(bytes);
  const sheets: string[] = [];
  let at = 0;
  while (data.readUInt32LE(at) === 0x04034b50) {
    const start = at + 30 + data.readUInt16LE(at + 26);
    const end = start + data.readUInt32LE(at + 18);
    if (data.toString("utf8", at + 30, start).startsWith("xl/worksheets/")) {
      sheets.push(inflateRawSync(data.subarray(start, end)).toString("utf8"));
    }
    at = end;
  }
  return sheets;
}
