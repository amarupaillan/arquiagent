import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// D34: el arquitecto actualiza project.settings (fondo y calibración) y nada más del proyecto.
// D35: el bucket sources limita a 50 MB y a PDF, PNG, JPEG, WEBP, DXF y DWG.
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

describe("architect: project.settings (D34)", () => {
  it("guarda fondo y calibración en settings", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      `update public.project set settings = '{"background":{"type":"image"}}'::jsonb where id = $1`,
      [w.projectA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it.each([
    ["name", "update public.project set name = 'Renombrado' where id = $1"],
    ["client_name", "update public.project set client_name = 'Otro' where id = $1"],
    ["address", "update public.project set address = 'Calle 1' where id = $1"],
    ["phase", "update public.project set phase = 'render' where id = $1"],
    ["org_id", "update public.project set org_id = $2 where id = $1"],
    [
      "settings y name a la vez",
      "update public.project set settings = '{}'::jsonb, name = 'Renombrado' where id = $1",
    ],
  ])("no cambia %s, aunque RLS le dé la fila", async (_column, sql) => {
    await assume(c, { as: "user", uid: w.users.architect });
    const params = sql.includes("$2") ? [w.projectA, w.orgB] : [w.projectA];
    const r = await attempt(c, sql, params);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no toca proyectos de otra organización", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, `update public.project set settings = '{}'::jsonb where id = $1`, [
      w.projectB,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
  });

  it("no borra proyectos: borrar no es del arquitecto", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "delete from public.project where id = $1", [w.projectA]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
  });

  it.each(["operator", "admin"] as const)("%s sigue cambiando nombre y fase", async (role) => {
    await assume(c, { as: "user", uid: w.users[role] });
    const r = await attempt(
      c,
      "update public.project set name = 'Nuevo', phase = 'levantamiento' where id = $1",
      [w.projectA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("service_role (servidor y workers, sin sesión de usuario) sigue cambiando cualquier columna", async () => {
    await assume(c, { as: "service_role" });
    const r = await attempt(
      c,
      "update public.project set name = 'Desde el servidor', phase = 'maqueta' where id = $1",
      [w.projectA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("viewer no cambia settings", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(
      c,
      `update public.project set settings = '{"background":{}}'::jsonb where id = $1`,
      [w.projectA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
  });

  it("la guarda es SECURITY DEFINER y nadie la ejecuta directo", async () => {
    const r = await c.query<{ definer: boolean; anon: boolean; authenticated: boolean }>(
      `select p.prosecdef as definer,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'private' and p.proname = 'guard_architect_project_update'`,
    );
    expect(r.rows).toEqual([{ definer: true, anon: false, authenticated: false }]);
  });
});

// Los de SOURCE_ALLOWED_MIME_TYPES (apps/web/lib/projects/source-files.ts), y además DWFx y SVG: los
// guarda el importador de planos (migración 20261223120000).
const SOURCE_MIME_TYPES = [
  "application/acad",
  "application/dxf",
  "application/pdf",
  "application/x-acad",
  "application/x-dwg",
  "application/x-dxf",
  "image/jpeg",
  "image/png",
  "image/svg+xml",
  "image/vnd.dwg",
  "image/vnd.dxf",
  "image/webp",
  "model/vnd.dwfx+xps",
];

describe("bucket sources (D35)", () => {
  it("limita cada archivo a 50 MB", async () => {
    const r = await c.query<{ file_size_limit: string; public: boolean }>(
      "select file_size_limit, public from storage.buckets where id = 'sources'",
    );
    expect(r.rows).toHaveLength(1);
    expect(Number(r.rows[0]!.file_size_limit)).toBe(50 * 1024 * 1024);
    expect(r.rows[0]!.public).toBe(false);
  });

  it("acepta solo PDF, PNG, JPEG, WEBP, SVG, DXF, DWG y DWFx (sin application/octet-stream)", async () => {
    const r = await c.query<{ allowed_mime_types: string[] }>(
      "select allowed_mime_types from storage.buckets where id = 'sources'",
    );
    expect([...r.rows[0]!.allowed_mime_types].sort()).toEqual(SOURCE_MIME_TYPES);
  });
});
