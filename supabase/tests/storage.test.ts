import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Storage: buckets privados; la organización sale del prefijo de la ruta "<org>/...".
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

const path = (org: string, file: string) => `${org}/${file}`;

describe("migración de Storage", () => {
  it("las migraciones no hacen ALTER TABLE sobre storage (sus tablas son de supabase_storage_admin)", () => {
    const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, file), "utf8").replace(/--.*$/gm, "");
      expect(sql, file).not.toMatch(/\balter\s+table\s+(if\s+exists\s+)?(only\s+)?storage\./i);
    }
  });

  it("la verificación de la migración rechaza storage.objects sin RLS", async () => {
    const storage = readFileSync(
      fileURLToPath(new URL("../migrations/20261209120400_storage.sql", import.meta.url)),
      "utf8",
    );
    const guard = /do \$\$\nbegin\n {2}if not exists \([\s\S]*?\nend\n\$\$;/.exec(storage)?.[0];
    expect(guard).toBeDefined();
    await c.query(guard!);
    await c.query("savepoint guard");
    await c.query("alter table storage.objects disable row level security");
    await expect(c.query(guard!)).rejects.toThrow(/storage.objects no tiene RLS activo/);
    await c.query("rollback to savepoint guard");
  });
});

describe("buckets", () => {
  it("todos los buckets son privados", async () => {
    const r = await c.query("select id from storage.buckets where public = true");
    expect(r.rowCount).toBe(0);
    const names = await c.query("select id from storage.buckets order by id");
    expect(names.rows.map((x) => x.id)).toEqual([
      "assets",
      "documents",
      "exports",
      "levanta",
      "renders",
      "scenes",
      "snapshots",
      "sources",
    ]);
  });
});

describe("escritura por rol y organización", () => {
  it("architect sube un plano a sources en su organización", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', $1)",
      [path(w.orgA, "plano.dxf")],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no sube a la ruta de otra organización", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', $1)",
      [path(w.orgB, "plano.dxf")],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("una ruta sin uuid de organización no se escribe", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', 'sin-org/x.dxf')",
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("viewer no escribe en ningún bucket", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', $1)",
      [path(w.orgA, "x.dxf")],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("operator sube assets pero no escenas; nadie de usuario escribe renders ni snapshots", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    expect(
      (
        await attempt(c, "insert into storage.objects (bucket_id, name) values ('assets', $1)", [
          path(w.orgA, "tex.png"),
        ])
      ).error,
    ).toBeUndefined();
    expect(
      (
        await attempt(c, "insert into storage.objects (bucket_id, name) values ('scenes', $1)", [
          path(w.orgA, "s.glb"),
        ])
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "user", uid: w.users.admin });
    expect(
      (
        await attempt(c, "insert into storage.objects (bucket_id, name) values ('renders', $1)", [
          path(w.orgA, "r.png"),
        ])
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      (
        await attempt(c, "insert into storage.objects (bucket_id, name) values ('snapshots', $1)", [
          path(w.orgA, "s.png"),
        ])
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("nadie borra ni cambia objetos desde el cliente", async () => {
    await c.query("insert into storage.objects (bucket_id, name) values ('sources', $1)", [
      path(w.orgA, "a.dxf"),
    ]);
    await assume(c, { as: "user", uid: w.users.admin });
    const del = await attempt(c, "delete from storage.objects where name = $1", [
      path(w.orgA, "a.dxf"),
    ]);
    expect(del.rowCount).toBe(0);
  });
});

describe("lectura", () => {
  it("viewer de la organización lee objetos de sources; otra organización no", async () => {
    await c.query("insert into storage.objects (bucket_id, name) values ('sources', $1)", [
      path(w.orgA, "a.dxf"),
    ]);
    await assume(c, { as: "user", uid: w.users.viewer });
    expect(
      (await attempt(c, "select name from storage.objects where bucket_id = 'sources'")).rowCount,
    ).toBe(1);
    await assume(c, { as: "user", uid: w.users.adminB });
    expect(
      (await attempt(c, "select name from storage.objects where bucket_id = 'sources'")).rowCount,
    ).toBe(0);
  });

  it("anon no lee objetos", async () => {
    await c.query("insert into storage.objects (bucket_id, name) values ('renders', $1)", [
      path(w.orgA, "r.png"),
    ]);
    await assume(c, { as: "anon" });
    expect((await attempt(c, "select name from storage.objects")).rowCount).toBe(0);
  });
});

describe("nombres de objeto inválidos", () => {
  it.each([
    ["segmento ..", (a: string, b: string) => `${a}/../${b}/x.dxf`],
    ["segmento .", (a: string) => `${a}/./x.dxf`],
    ["barra final", (a: string) => `${a}/x/`],
    ["doble barra", (a: string) => `${a}//x.dxf`],
  ])("architect no sube con %s", async (_label, make) => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', $1)",
      [make(w.orgA, w.orgB)],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
