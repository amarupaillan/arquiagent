import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { connect } from "./helpers.ts";
import { generateDatabaseTypes, TYPES_PATH } from "../scripts/gen-types.ts";

// Los tipos commiteados en apps/web deben coincidir con el esquema migrado.
let c: pg.Client;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});

describe("tipos generados", () => {
  it("apps/web/lib/database.types.ts está sincronizado con las migraciones", async () => {
    const generated = await generateDatabaseTypes(c);
    const committed = await readFile(TYPES_PATH, "utf8");
    expect(committed).toBe(generated);
  });

  it("incluye las tablas, vistas y enums del esquema", async () => {
    const committed = await readFile(TYPES_PATH, "utf8");
    expect(committed).toContain("proposal_costs");
    expect(committed).toContain("member_role");
    expect(committed).toContain("agent_action_log: {");
  });
});
