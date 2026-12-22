import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// D57: un plano se manda a la papelera y se recupera. No se borra nada.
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

const TRASH = "update public.project set trashed_at = now() where id = $1";
const RESTORE = "update public.project set trashed_at = null where id = $1";

interface Trash {
  trashed: boolean;
  is_now: boolean | null;
  trashed_by: string | null;
}
async function trashOf(projectId: string): Promise<Trash> {
  await assume(c, { as: "superuser" });
  const r = await c.query<Trash>(
    `select trashed_at is not null as trashed, trashed_at = now() as is_now, trashed_by
     from public.project where id = $1`,
    [projectId],
  );
  return r.rows[0]!;
}

const IN_LIST: Trash = { trashed: false, is_now: null, trashed_by: null };

/** Lo deja en la papelera desde hace tiempo, sin pasar por los disparadores. */
async function trashedLongAgo(projectId: string, by: string): Promise<void> {
  await assume(c, { as: "superuser" });
  await c.query("set local session_replication_role = replica");
  await c.query(
    "update public.project set trashed_at = '2026-01-01T00:00:00Z', trashed_by = $2 where id = $1",
    [projectId, by],
  );
  await c.query("set local session_replication_role = origin");
}

describe("papelera de planos (D57)", () => {
  it.each(["architect", "operator", "admin"] as const)(
    "%s manda a la papelera un plano con versiones y lo recupera",
    async (role) => {
      await assume(c, { as: "user", uid: w.users[role] });
      const sent = await attempt(c, TRASH, [w.projectA]);
      expect(sent.error).toBeUndefined();
      expect(sent.rowCount).toBe(1);
      expect(await trashOf(w.projectA)).toEqual({
        trashed: true,
        is_now: true,
        trashed_by: w.users[role],
      });

      await assume(c, { as: "user", uid: w.users[role] });
      const back = await attempt(c, RESTORE, [w.projectA]);
      expect(back.error).toBeUndefined();
      expect(back.rowCount).toBe(1);
      expect(await trashOf(w.projectA)).toEqual(IN_LIST);
    },
  );

  it("una persona recupera lo que otra mandó a la papelera", async () => {
    await trashedLongAgo(w.projectA, w.users.admin);
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, RESTORE, [w.projectA]);
    expect(r.rowCount).toBe(1);
    expect(await trashOf(w.projectA)).toEqual(IN_LIST);
  });

  it("la fecha la pone la base, no quien llama", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(c, "update public.project set trashed_at = '2000-01-01' where id = $1", [
      w.projectA,
    ]);
    expect((await trashOf(w.projectA)).is_now).toBe(true);
  });

  it.each(["architect", "operator", "admin"] as const)(
    "%s no puede decir que fue otra persona",
    async (role) => {
      await assume(c, { as: "user", uid: w.users[role] });
      const r = await attempt(
        c,
        "update public.project set trashed_at = now(), trashed_by = $2 where id = $1",
        [w.projectA, w.users.viewer],
      );
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it("aunque se abriera esa columna, el arquitecto no la cambia", async () => {
    await trashedLongAgo(w.projectA, w.users.admin);
    await c.query("grant update (trashed_by) on public.project to authenticated");
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.project set trashed_by = $2 where id = $1", [
      w.projectA,
      w.users.viewer,
    ]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("mandarlo dos veces conserva la primera fecha y la primera persona", async () => {
    await trashedLongAgo(w.projectA, w.users.admin);
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, TRASH, [w.projectA]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
    expect(await trashOf(w.projectA)).toEqual({
      trashed: true,
      is_now: false,
      trashed_by: w.users.admin,
    });
  });

  it("guardar settings no saca un plano de la papelera", async () => {
    await trashedLongAgo(w.projectA, w.users.admin);
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, `update public.project set settings = '{"a":1}' where id = $1`, [
      w.projectA,
    ]);
    expect(r.rowCount).toBe(1);
    expect(await trashOf(w.projectA)).toEqual({
      trashed: true,
      is_now: false,
      trashed_by: w.users.admin,
    });
  });

  it("la papelera no le abre al arquitecto el resto del proyecto (D34)", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.project set trashed_at = now(), name = 'Otro' where id = $1",
      [w.projectA],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await trashOf(w.projectA)).toEqual(IN_LIST);
  });

  it("viewer no la usa, ni para mandar ni para recuperar", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await attempt(c, TRASH, [w.projectA])).rowCount).toBe(0);
    await trashedLongAgo(w.projectA, w.users.admin);
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await attempt(c, RESTORE, [w.projectA])).rowCount).toBe(0);
    expect((await trashOf(w.projectA)).trashed).toBe(true);
  });

  it.each(["architect", "operator", "admin"] as const)(
    "%s no toca planos de otra organización",
    async (role) => {
      await assume(c, { as: "user", uid: w.users[role] });
      expect((await attempt(c, TRASH, [w.projectB])).rowCount).toBe(0);
      expect(await trashOf(w.projectB)).toEqual(IN_LIST);
    },
  );

  it("sin sesión o como agente se rechaza", async () => {
    await assume(c, { as: "anon" });
    expect((await attempt(c, TRASH, [w.projectA])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "agent", orgId: w.orgA });
    expect((await attempt(c, TRASH, [w.projectA])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await trashOf(w.projectA)).toEqual(IN_LIST);
  });

  it("un plano no nace en la papelera", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const add = (columns: string, values: string) =>
      attempt(
        c,
        `insert into public.project (org_id, name, created_by${columns}) values ($1, 'X', $2${values})`,
        [w.orgA, w.users.operator],
      );
    expect((await add("", "")).error).toBeUndefined();
    expect((await add(", trashed_at", ", now()")).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("la organización ve su papelera y otra no", async () => {
    await trashedLongAgo(w.projectA, w.users.admin);
    const seen = "select id from public.project where trashed_at is not null";
    await assume(c, { as: "user", uid: w.users.viewer });
    expect((await attempt(c, seen)).rows).toEqual([{ id: w.projectA }]);
    await assume(c, { as: "user", uid: w.users.adminB });
    expect((await attempt(c, seen)).rows).toEqual([]);
  });

  it("si se borra la cuenta de quien lo mandó, sigue en la papelera, sin autor", async () => {
    await assume(c, { as: "superuser" });
    const gone = uid();
    await c.query("insert into auth.users (id, email) values ($1, $2)", [
      gone,
      `${gone}@test.invalid`,
    ]);
    await c.query(
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'architect')",
      [w.orgA, gone],
    );
    await trashedLongAgo(w.projectA, gone);
    await c.query("delete from auth.users where id = $1", [gone]);
    expect(await trashOf(w.projectA)).toEqual({ trashed: true, is_now: false, trashed_by: null });
  });

  it("el servidor (service_role) también puede, y queda sin autor", async () => {
    await assume(c, { as: "service_role" });
    const r = await attempt(c, TRASH, [w.projectA]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
    expect(await trashOf(w.projectA)).toEqual({ trashed: true, is_now: true, trashed_by: null });
  });
});
