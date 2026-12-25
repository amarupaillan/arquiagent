import { readFileSync } from "node:fs";

import type pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { seedWorld, type World } from "./fixtures.ts";
import { assume, connect } from "./helpers.ts";

interface Sheet {
  brand: string;
  model: string;
  source: string;
  from: "manufacturer" | "dealer";
  dims: { w: number; d: number; h: number; quote: string } | null;
  needs: Array<{ type: string; spec: string; quote: string }>;
}
const sheets = JSON.parse(
  readFileSync(new URL("../../apps/web/lib/library/sheets.json", import.meta.url), "utf8"),
) as Sheet[];

let c: pg.Client;
let w: World;
beforeAll(async () => {
  c = await connect();
  await c.query("begin");
  w = await seedWorld(c);
});
afterAll(async () => {
  await c.query("rollback");
  await c.end();
});

it("el arquitecto guarda las fichas, y solo las del fabricante quedan certificadas", async () => {
  await assume(c, { as: "user", uid: w.users.architect });
  for (const [i, { brand, model, source, from, dims, needs }] of sheets.entries()) {
    const maker = from === "manufacturer";
    const { rows } = await c.query(
      `insert into public.catalog_item
         (org_id, category, name, brand, model, dims_mm, dims_source, requirements, source_url, source_key)
       values ($1, 'equipo', $2, $3, $4, $5, $6, $7, $8, $9)
       returning tag, status`,
      [
        w.orgA,
        model,
        brand,
        model,
        dims && { w: dims.w, d: dims.d, h: dims.h },
        dims?.quote ?? null,
        JSON.stringify(needs),
        source,
        maker ? `web:${source}#${i}` : `sheet:${i}`,
      ],
    );
    expect(rows, model).toEqual([{ tag: maker ? "certified" : "file", status: "draft" }]);
  }
  expect(sheets).toHaveLength(120);
});
