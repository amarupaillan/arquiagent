import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Precio y grupo que una persona pone en la cotización de un plano. Los agentes no la leen (D48).
let c: pg.Client;
let w: World;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
});
afterEach(async () => {
  await c.query("rollback");
});

/** Lo mismo que manda `upsert` de supabase-js. */
const SAVE = `insert into public.quote_line (project_id, org_id, line_key, unit_price)
  values ($1, $2, 'pieza|meson', $3)
  on conflict (project_id, line_key) do update
  set project_id = excluded.project_id, org_id = excluded.org_id,
      line_key = excluded.line_key, unit_price = excluded.unit_price
  returning unit_price, updated_by`;

describe("quote_line", () => {
  it.each(["architect", "operator", "admin"] as const)(
    "%s pone y cambia un precio",
    async (role) => {
      await assume(c, { as: "user", uid: w.users[role] });
      expect((await attempt(c, SAVE, [w.projectA, w.orgA, 100])).error).toBeUndefined();
      const again = await attempt(c, SAVE, [w.projectA, w.orgA, 200]);
      expect(again.rows).toEqual([{ unit_price: 200, updated_by: w.users[role] }]);
    },
  );

  it("viewer la ve y no la cambia", async () => {
    await assume(c, { as: "superuser" });
    await c.query(SAVE, [w.projectA, w.orgA, 100]);
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await attempt(c, "select line_key from public.quote_line")).rowCount).toBe(1);
    expect((await attempt(c, SAVE, [w.projectA, w.orgA, 200])).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "update public.quote_line set unit_price = 1")).rowCount).toBe(0);
  });

  it("otra organización no la ve, ni la cambia, ni cuelga una fila de un plano ajeno", async () => {
    await assume(c, { as: "superuser" });
    await c.query(SAVE, [w.projectA, w.orgA, 100]);
    await assume(c, { as: "user", uid: w.users.adminB });
    expect((await attempt(c, "select line_key from public.quote_line")).rowCount).toBe(0);
    expect((await attempt(c, "update public.quote_line set unit_price = 1")).rowCount).toBe(0);
    for (const org of [w.orgA, w.orgB]) {
      const r = await attempt(c, SAVE.replace("meson", "otra"), [w.projectA, org, 1]);
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("ni anon ni un agente la leen", async () => {
    for (const identity of [{ as: "anon" }, { as: "agent", orgId: w.orgA }] as const) {
      await assume(c, identity);
      expect((await attempt(c, "select line_key from public.quote_line")).error?.code).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    }
  });

  it("no se firma por otra persona", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      `insert into public.quote_line (project_id, org_id, line_key, updated_by)
       values ($1, $2, 'x', $3)`,
      [w.projectA, w.orgA, w.users.admin],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("rechaza precios negativos y grupos desconocidos", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect((await attempt(c, SAVE, [w.projectA, w.orgA, -1])).error?.code).toBe("23514");
    const r = await attempt(
      c,
      `insert into public.quote_line (project_id, org_id, line_key, line_group)
       values ($1, $2, 'x', 'regalo')`,
      [w.projectA, w.orgA],
    );
    expect(r.error?.code).toBe("23514");
  });
});
