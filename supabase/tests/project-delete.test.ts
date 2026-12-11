import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// D34: borrar proyectos es de admin y operator, cada uno solo en su organización. Nadie más borra.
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

// Proyecto sin revisiones: las revisiones son inmutables y su disparador impide borrarlas en cascada.
async function emptyProject(orgId: string, createdBy: string): Promise<string> {
  await assume(c, { as: "superuser" });
  const id = uid();
  await c.query(
    "insert into public.project (id, org_id, name, created_by) values ($1, $2, 'Para borrar', $3)",
    [id, orgId, createdBy],
  );
  return id;
}

async function projectExists(id: string): Promise<boolean> {
  await assume(c, { as: "superuser" });
  const r = await c.query("select 1 from public.project where id = $1", [id]);
  return r.rowCount === 1;
}

async function deleteAs(userId: string, projectId: string) {
  await assume(c, { as: "user", uid: userId });
  return attempt(c, "delete from public.project where id = $1", [projectId]);
}

describe("borrar proyectos (D34)", () => {
  it("el operador borra un proyecto de su organización", async () => {
    const id = await emptyProject(w.orgA, w.users.admin);
    const r = await deleteAs(w.users.operator, id);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
    expect(await projectExists(id)).toBe(false);
  });

  it("el operador no borra proyectos de otra organización", async () => {
    const id = await emptyProject(w.orgB, w.users.adminB);
    const r = await deleteAs(w.users.operator, id);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
    expect(await projectExists(id)).toBe(true);
  });

  it("el admin sigue borrando proyectos de su organización", async () => {
    const id = await emptyProject(w.orgA, w.users.admin);
    const r = await deleteAs(w.users.admin, id);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
    expect(await projectExists(id)).toBe(false);
  });

  it("el admin no borra proyectos de otra organización", async () => {
    const id = await emptyProject(w.orgB, w.users.adminB);
    const r = await deleteAs(w.users.admin, id);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
    expect(await projectExists(id)).toBe(true);
  });

  it.each(["architect", "viewer"] as const)("%s no borra proyectos", async (role) => {
    const id = await emptyProject(w.orgA, w.users.admin);
    const r = await deleteAs(w.users[role], id);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(0);
    expect(await projectExists(id)).toBe(true);
  });

  // Recorre el enum de la base: cuando llegue trainer (W29) u otro rol, esta prueba lo cubre sola.
  it("ningún rol fuera de admin y operator borra proyectos", async () => {
    await assume(c, { as: "superuser" });
    const { rows } = await c.query<{ role: string }>(
      "select unnest(enum_range(null::public.member_role))::text as role",
    );
    const others = rows
      .map((row) => row.role)
      .filter((role) => !["admin", "operator"].includes(role));
    expect(others).toEqual(expect.arrayContaining(["architect", "viewer"]));

    for (const role of others) {
      await assume(c, { as: "superuser" });
      const user = uid();
      await c.query("insert into auth.users (id, email) values ($1, $2)", [
        user,
        `${role}-${user}@example.com`,
      ]);
      await c.query(
        "insert into public.membership (org_id, user_id, role) values ($1, $2, $3::public.member_role)",
        [w.orgA, user, role],
      );
      const id = await emptyProject(w.orgA, w.users.admin);
      const r = await deleteAs(user, id);
      expect(r.error, role).toBeUndefined();
      expect(r.rowCount, role).toBe(0);
      expect(await projectExists(id), role).toBe(true);
    }
  });
});
