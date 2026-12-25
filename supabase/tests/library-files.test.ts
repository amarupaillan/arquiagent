import type pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { seedWorld, type World } from "./fixtures.ts";
import { assume, connect } from "./helpers.ts";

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

// Lo que hace lib/library/intake/keep.ts, con los permisos de verdad.
it("el arquitecto guarda los archivos que trae y los anota en el equipo", async () => {
  await assume(c, { as: "user", uid: w.users.architect });
  const { rows: made } = await c.query(
    `insert into public.catalog_item (org_id, category, name, brand, model, requirements, source_key)
     values ($1, 'horno', 'Horno HL-600', 'Hobart', 'HL-600', '[]', 'hand:hobart-hl-600')
     returning id, tag, status`,
    [w.orgA],
  );
  // Un archivo en la mano no dice de qué página salió: no lo certifica.
  expect(made).toMatchObject([{ tag: "file", status: "draft" }]);
  const item = made[0].id as string;
  for (const kind of ["model", "photo", "datasheet"]) {
    const { rows } = await c.query(
      `insert into public.asset
         (org_id, kind, name, license, attribution, storage_path, sha256, meta, provisional)
       values ($1, $2, 'Horno', 'manufacturer', 'Hobart', $3, $4, $5, true) returning id`,
      [
        w.orgA,
        kind,
        `${w.orgA}/library/${kind}.bin`,
        "a".repeat(64),
        JSON.stringify({ item, format: "x", permission: { said: "Ana Soto, 5 de enero" } }),
      ],
    );
    const { rowCount } = await c.query(
      `update public.catalog_item set ${kind}_asset_id = $1 where id = $2 and status = 'draft'`,
      [rows[0].id, item],
    );
    expect(rowCount, kind).toBe(1);
  }
  const { rows: found } = await c.query(
    "select kind from public.asset where meta->>'item' = $1 order by created_at",
    [item],
  );
  expect(found).toHaveLength(3);
});
