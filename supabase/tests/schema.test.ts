import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { connect } from "./helpers.ts";
import { SUPABASE_DIR } from "../scripts/local-db.ts";

// Esquema: RLS en todas las tablas, grants sin anon, funciones endurecidas, semilla idempotente.
let c: pg.Client;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
});
afterEach(async () => {
  await c.query("rollback");
});

describe("RLS y grants", () => {
  it("todas las tablas de public tienen RLS activo", async () => {
    const r = await c.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it("anon no tiene ningún privilegio en public", async () => {
    const r = await c.query(
      "select table_name from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'",
    );
    expect(r.rowCount).toBe(0);
  });

  it("ninguna política se define para anon ni public", async () => {
    const r = await c.query(
      "select tablename, policyname from pg_policies where schemaname = 'public' and (roles @> array['anon']::name[] or roles @> array['public']::name[])",
    );
    expect(r.rowCount).toBe(0);
  });

  it("las vistas de costos no son accesibles para anon", async () => {
    const r = await c.query(
      "select has_table_privilege('anon', 'public.render_job_costs', 'select') as ok",
    );
    expect(r.rows[0]?.ok).toBe(false);
  });
});

describe("funciones", () => {
  it("las funciones SECURITY DEFINER tienen search_path vacío", async () => {
    const r = await c.query<{ proname: string }>(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('private') and p.prosecdef
        and not (coalesce(p.proconfig, '{}') @> array['search_path=""'])`);
    expect(r.rows.map((x) => x.proname)).toEqual([]);
  });

  it("anon no puede ejecutar helpers de autorización", async () => {
    const r = await c.query(
      "select has_function_privilege('anon', 'private.is_member(uuid)', 'execute') as ok",
    );
    expect(r.rows[0]?.ok).toBe(false);
  });
});

describe("semilla", () => {
  const SEED_ORG = "00000000-0000-4000-8000-000000000001";

  it("carga una organización y un proyecto de ejemplo", async () => {
    const org = await c.query("select name from public.org where id = $1", [SEED_ORG]);
    expect(org.rows[0]?.name).toBe("Organización de ejemplo");
    const project = await c.query(
      "select count(*)::int as n from public.project where org_id = $1",
      [SEED_ORG],
    );
    expect(project.rows[0]?.n).toBe(1);
  });

  it("es idempotente: correrla dos veces no duplica nada", async () => {
    const seed = await readFile(join(SUPABASE_DIR, "seed.sql"), "utf8");
    await c.query(seed);
    await c.query(seed);
    const project = await c.query(
      "select count(*)::int as n from public.project where org_id = $1",
      [SEED_ORG],
    );
    expect(project.rows[0]?.n).toBe(1);
  });

  it("no crea membresías sin usuario de Auth; con usuario, crea una sola", async () => {
    const before = await c.query(
      "select count(*)::int as n from public.membership where org_id = $1",
      [SEED_ORG],
    );
    expect(before.rows[0]?.n).toBe(0);
    await c.query(
      "insert into auth.users (id, email) values (gen_random_uuid(), 'admin-ejemplo@ejemplo.invalid')",
    );
    const seed = await readFile(join(SUPABASE_DIR, "seed.sql"), "utf8");
    await c.query(seed);
    await c.query(seed);
    const after = await c.query("select role from public.membership where org_id = $1", [SEED_ORG]);
    expect(after.rows).toEqual([{ role: "admin" }]);
  });

  it("no contiene secretos ni claves", async () => {
    const seed = await readFile(join(SUPABASE_DIR, "seed.sql"), "utf8");
    expect(seed).not.toMatch(/eyJ|password\s*=|secret\s*=|api[_-]?key\s*=/i);
  });
});

describe("configuración de Auth", () => {
  it("supabase/config.toml deshabilita el registro abierto", async () => {
    const text = await readFile(join(SUPABASE_DIR, "config.toml"), "utf8");
    expect(text).toMatch(/\[auth\][\s\S]*enable_signup = false/);
    expect(text).toMatch(/\[auth\.email\][\s\S]*enable_signup = false/);
  });
});
