import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// Proyectos (`folder`): carpetas de planos con sus documentos. Un plano sin carpeta es un plano suelto.
let c: pg.Client;
let w: World;
let folder: string;

beforeAll(async () => {
  c = await connect();
});
afterAll(async () => {
  await c.end();
});
beforeEach(async () => {
  await c.query("begin");
  w = await seedWorld(c);
  folder = uid();
  await c.query("insert into public.folder (id, org_id, name) values ($1, $2, 'Casino')", [
    folder,
    w.orgA,
  ]);
});
afterEach(async () => {
  await c.query("rollback");
});

const CREATE = "insert into public.folder (org_id, name) values ($1, 'Local')";
const MOVE = "update public.project set folder_id = $2 where id = $1";
const DOCUMENT = `insert into public.folder_document
  (org_id, folder_id, class, name, storage_path, sha256, size_bytes)
  values ($1, $2, 'equipment_sheet', 'ficha.pdf', $3, repeat('a', 64), 10)`;
const document = (): [string, string, string] => [w.orgA, folder, `${w.orgA}/${folder}/ficha.pdf`];

const asUser = (role: keyof World["users"]) => assume(c, { as: "user", uid: w.users[role] });

describe("proyectos", () => {
  it.each(["architect", "operator", "admin"] as const)(
    "%s crea un proyecto, mueve un plano dentro y lo saca",
    async (role) => {
      await asUser(role);
      expect((await attempt(c, CREATE, [w.orgA])).error).toBeUndefined();
      expect((await attempt(c, MOVE, [w.projectA, folder])).rowCount).toBe(1);
      expect((await attempt(c, MOVE, [w.projectA, null])).rowCount).toBe(1);
    },
  );

  it("viewer los ve y no crea, ni cambia, ni mueve", async () => {
    await asUser("viewer");
    expect((await attempt(c, "select name from public.folder")).rowCount).toBe(1);
    expect((await attempt(c, CREATE, [w.orgA])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "update public.folder set name = 'otro'")).rowCount).toBe(0);
    expect((await attempt(c, MOVE, [w.projectA, folder])).rowCount).toBe(0);
  });

  it("otra organización no lo ve ni mete un plano suyo adentro", async () => {
    await asUser("adminB");
    expect((await attempt(c, "select name from public.folder")).rowCount).toBe(0);
    expect((await attempt(c, "update public.folder set name = 'otro'")).rowCount).toBe(0);
    expect((await attempt(c, MOVE, [w.projectB, folder])).error?.code).toBe("23503");
  });

  it("ni el servidor cuelga un plano de una carpeta de otra organización", async () => {
    await assume(c, { as: "service_role" });
    expect((await attempt(c, MOVE, [w.projectB, folder])).error?.code).toBe("23503");
  });

  it("el arquitecto no lo manda a la papelera; el operador sí, y la base anota quién", async () => {
    const trash =
      "update public.folder set trashed_at = '2000-01-01' returning trashed_by, trashed_at";
    await asUser("architect");
    expect((await attempt(c, trash)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await asUser("operator");
    const done = await attempt(c, trash);
    expect(done.rows[0]?.trashed_by).toBe(w.users.operator);
    expect((done.rows[0]?.trashed_at as Date).getFullYear()).toBeGreaterThan(2000);
    await asUser("architect");
    const restore = "update public.folder set trashed_at = null";
    expect((await attempt(c, restore)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("nadie lo borra para siempre desde la app, y sus planos no se van con él", async () => {
    await asUser("admin");
    expect((await attempt(c, "delete from public.folder")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    await assume(c, { as: "superuser" });
    await c.query(MOVE, [w.projectA, folder]);
    await c.query("delete from public.folder where id = $1", [folder]);
    const left = await c.query("select folder_id from public.project where id = $1", [w.projectA]);
    expect(left.rows).toEqual([{ folder_id: null }]);
  });

  it("el arquitecto sigue sin cambiar el nombre de un plano", async () => {
    await asUser("architect");
    const r = await attempt(c, "update public.project set name = 'x', folder_id = $1", [folder]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("ni anon ni un agente los leen", async () => {
    for (const identity of [{ as: "anon" }, { as: "agent", orgId: w.orgA }] as const) {
      await assume(c, identity);
      for (const table of ["folder", "folder_document"]) {
        const r = await attempt(c, `select id from public.${table}`);
        expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      }
    }
  });
});

describe("documentos del proyecto", () => {
  it("el arquitecto los agrega y los quita de la lista, sin borrar", async () => {
    await asUser("architect");
    expect((await attempt(c, DOCUMENT, document())).error).toBeUndefined();
    const removed = "update public.folder_document set removed_at = now()";
    expect((await attempt(c, removed)).rowCount).toBe(1);
    expect((await attempt(c, "delete from public.folder_document")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it("el archivo tiene que estar en la carpeta de su proyecto", async () => {
    await asUser("architect");
    const [org, id] = document();
    for (const path of [`${w.orgB}/${id}/a.pdf`, `${org}/${uid()}/a.pdf`, `${org}/${id}/..`]) {
      expect((await attempt(c, DOCUMENT, [org, id, path])).error?.code).toBe("23514");
    }
  });

  it("viewer y otra organización no agregan", async () => {
    for (const role of ["viewer", "adminB"] as const) {
      await asUser(role);
      expect((await attempt(c, DOCUMENT, document())).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("el archivo se sube y se lee solo dentro de la organización", async () => {
    const put = "insert into storage.objects (bucket_id, name) values ('documents', $1)";
    const path = document()[2];
    await asUser("architect");
    expect((await attempt(c, put, [path])).error).toBeUndefined();
    const read = "select name from storage.objects where bucket_id = 'documents'";
    await asUser("viewer");
    expect((await attempt(c, read)).rowCount).toBe(1);
    expect((await attempt(c, put, [`${path}.2`])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await asUser("adminB");
    expect((await attempt(c, read)).rowCount).toBe(0);
    expect((await attempt(c, put, [`${path}.3`])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});
