import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { seedWorld, type World } from "./fixtures.ts";
import {
  assume,
  attempt,
  connect,
  type Identity,
  INSUFFICIENT_PRIVILEGE,
  type Outcome,
  uid,
} from "./helpers.ts";

// Levanta en su propio esquema, con los usuarios y las membresías de ArquiAgent.
const UNIQUE_VIOLATION = "23505";
const GONE = "23503";
const CHECK_VIOLATION = "23514";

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

const user = (id: string): Identity => ({ as: "user", uid: id });

const addSurvey = (id: string, org: string): Promise<Outcome> =>
  attempt(c, "insert into levanta.survey (id, org_id, name) values ($1, $2, 'Cocina')", [id, org]);

const addVersion = (id: string, org: string, survey: string, seq: number): Promise<Outcome> =>
  attempt(
    c,
    `insert into levanta.survey_version (id, org_id, survey_id, seq, piece, result, measured_at)
     values ($1, $2, $3, $4, '{"muros": []}', '{"puntos": []}', now())`,
    [id, org, survey, seq],
  );

/** Pieza con su primera versión, creada por el arquitecto de A. Deja la sesión en el arquitecto. */
async function surveyOfA(): Promise<{ survey: string; version: string }> {
  const survey = uid();
  const version = uid();
  await assume(c, user(w.users.architect));
  expect((await addSurvey(survey, w.orgA)).error).toBeUndefined();
  expect((await addVersion(version, w.orgA, survey, 1)).error).toBeUndefined();
  return { survey, version };
}

describe("esquema levanta: cerrado por defecto", () => {
  it("todas sus tablas tienen RLS", async () => {
    const r = await c.query<{ relname: string; relrowsecurity: boolean }>(`
      select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'levanta' and c.relkind = 'r' order by 1`);
    expect(r.rows.map((x) => x.relname)).toEqual([
      "item",
      "plan_link",
      "scale_version",
      "scan",
      "scan_model",
      "survey",
      "survey_version",
    ]);
    expect(r.rows.every((x) => x.relrowsecurity)).toBe(true);
  });

  it("anon, agent_role y service_role no tienen ningún permiso", async () => {
    const r = await c.query(`
      select grantee, table_name from information_schema.role_table_grants
      where table_schema = 'levanta' and grantee in ('anon', 'agent_role', 'service_role', 'PUBLIC')`);
    expect(r.rows).toEqual([]);
    await assume(c, { as: "anon" });
    expect((await attempt(c, "select 1 from levanta.survey")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it("una persona ejecuta solo tres funciones, import_plan sin privilegios propios; todas fijan search_path", async () => {
    const r = await c.query<{ proname: string; open: boolean; fixed: boolean }>(`
      select p.proname,
             has_function_privilege('anon', p.oid, 'execute')
               or has_function_privilege('authenticated', p.oid, 'execute') as open,
             coalesce(p.proconfig, '{}') @> array['search_path=""'] as fixed
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'levanta'`);
    expect(
      r.rows
        .filter((f) => f.open)
        .map((f) => f.proname)
        .sort(),
    ).toEqual(["confirm_item", "import_plan", "request_scan"]);
    expect(r.rows.every((f) => f.fixed)).toBe(true);
    const own = await c.query(
      "select prosecdef from pg_proc where oid = 'levanta.import_plan(uuid, text, jsonb)'::regprocedure",
    );
    expect(own.rows).toEqual([{ prosecdef: false }]);
  });
});

describe("piezas y versiones", () => {
  it("architect y admin crean; el autor lo pone la base", async () => {
    for (const who of [w.users.architect, w.users.admin]) {
      const id = uid();
      await assume(c, user(who));
      expect((await addSurvey(id, w.orgA)).error).toBeUndefined();
      const r = await attempt(c, "select created_by from levanta.survey where id = $1", [id]);
      expect(r.rows).toEqual([{ created_by: who }]);
    }
  });

  it("nadie puede firmar a nombre de otro", async () => {
    await assume(c, user(w.users.architect));
    const r = await attempt(
      c,
      "insert into levanta.survey (id, org_id, name, created_by) values ($1, $2, 'x', $3)",
      [uid(), w.orgA, w.users.admin],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("viewer y operator leen y no escriben", async () => {
    const { survey } = await surveyOfA();
    for (const who of [w.users.viewer, w.users.operator]) {
      await assume(c, user(who));
      expect((await attempt(c, "select 1 from levanta.survey")).rowCount).toBe(1);
      expect((await attempt(c, "select 1 from levanta.survey_version")).rowCount).toBe(1);
      expect((await addSurvey(uid(), w.orgA)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await addVersion(uid(), w.orgA, survey, 2)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect((await attempt(c, "update levanta.survey set name = 'x'")).rowCount).toBe(0);
    }
  });

  it("otra organización no ve ni toca nada, ni cruza ids", async () => {
    const { survey } = await surveyOfA();
    await assume(c, user(w.users.adminB));
    expect((await attempt(c, "select 1 from levanta.survey")).rowCount).toBe(0);
    expect((await attempt(c, "select 1 from levanta.survey_version")).rowCount).toBe(0);
    expect((await attempt(c, "update levanta.survey set deleted_at = now()")).rowCount).toBe(0);
    expect((await addSurvey(uid(), w.orgA)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    // Mismo código con la pieza viva o inexistente: el error no revela si existe.
    expect((await addVersion(uid(), w.orgA, survey, 2)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await addVersion(uid(), w.orgA, uid(), 2)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    // Con su propia organización, colgándose de una pieza ajena.
    expect((await addVersion(uid(), w.orgB, survey, 2)).error?.code).toBe(GONE);
  });

  it("quien se registra sin membresía no ve ni crea nada", async () => {
    await surveyOfA();
    const stranger = uid();
    await assume(c, { as: "superuser" });
    await c.query("insert into auth.users (id, email) values ($1, $2)", [
      stranger,
      `${stranger}@test.invalid`,
    ]);
    await assume(c, user(stranger));
    expect((await attempt(c, "select 1 from levanta.survey")).rowCount).toBe(0);
    expect((await addSurvey(uid(), w.orgA)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("una versión no se cambia ni se borra", async () => {
    await surveyOfA();
    for (const sql of [
      "update levanta.survey_version set piece = '{}'",
      "delete from levanta.survey_version",
      "delete from levanta.survey",
    ]) {
      expect((await attempt(c, sql)).error?.code, sql).toBe(INSUFFICIENT_PRIVILEGE);
    }
  });

  it("rechaza datos que no son un objeto o son enormes", async () => {
    const { survey } = await surveyOfA();
    const insert = (piece: string): Promise<Outcome> =>
      attempt(
        c,
        `insert into levanta.survey_version (id, org_id, survey_id, seq, piece, measured_at)
         values ($1, $2, $3, 2, $4, now())`,
        [uid(), w.orgA, survey, piece],
      );
    expect((await insert("[]")).error?.code).toBe(CHECK_VIOLATION);
    expect((await insert(JSON.stringify({ x: "a".repeat(600_000) }))).error?.code).toBe(
      CHECK_VIOLATION,
    );
  });
});

describe("subir desde el teléfono", () => {
  it("reintentar el mismo envío no duplica", async () => {
    const { survey, version } = await surveyOfA();
    const again = await attempt(
      c,
      `insert into levanta.survey_version (id, org_id, survey_id, seq, piece, measured_at)
       values ($1, $2, $3, 1, '{}', now()) on conflict (id) do nothing`,
      [version, w.orgA, survey],
    );
    expect(again.error).toBeUndefined();
    expect(again.rowCount).toBe(0);
  });

  it("dos teléfonos con la misma base: el segundo se entera y no pisa nada", async () => {
    const { survey } = await surveyOfA();
    expect((await addVersion(uid(), w.orgA, survey, 2)).error).toBeUndefined();
    await assume(c, user(w.users.admin));
    expect((await addVersion(uid(), w.orgA, survey, 2)).error?.code).toBe(UNIQUE_VIOLATION);
    expect((await addVersion(uid(), w.orgA, survey, 3)).error).toBeUndefined();
  });

  it("no se salta números: un número enorme dejaría la pieza sin poder recibir más", async () => {
    const { survey } = await surveyOfA();
    expect((await addVersion(uid(), w.orgA, survey, 2_147_483_647)).error?.code).toBe(
      CHECK_VIOLATION,
    );
    expect((await addVersion(uid(), w.orgA, survey, 2)).error).toBeUndefined();
  });
});

describe("borrar una pieza", () => {
  it("la borra para todos: quedan solo el id y la fecha, y no revive", async () => {
    const { survey } = await surveyOfA();
    const del = await attempt(
      c,
      "update levanta.survey set deleted_at = '2000-01-01' where id = $1",
      [survey],
    );
    expect(del.rowCount).toBe(1);
    const left = await attempt(
      c,
      "select name, project_name, deleted_at > now() - interval '1 minute' as fresh from levanta.survey",
    );
    expect(left.rows).toEqual([{ name: null, project_name: null, fresh: true }]);
    expect((await attempt(c, "select 1 from levanta.survey_version")).rowCount).toBe(0);
    // El otro teléfono, con una versión sin subir, no la puede revivir.
    await assume(c, user(w.users.admin));
    expect((await addVersion(uid(), w.orgA, survey, 2)).error?.code).toBe(GONE);
    expect(
      (await attempt(c, "update levanta.survey set deleted_at = null, name = 'x'")).rowCount,
    ).toBe(0);
  });

  it("no toca el plano de ArquiAgent que salió de ella", async () => {
    const { survey, version } = await surveyOfA();
    expect((await link(version, w.projectA, w.plan1)).error).toBeUndefined();
    await attempt(c, "update levanta.survey set deleted_at = now() where id = $1", [survey]);
    expect((await attempt(c, "select 1 from levanta.plan_link")).rowCount).toBe(0);
    expect(
      (await attempt(c, "select 1 from public.revision where id = $1", [w.plan1])).rowCount,
    ).toBe(1);
  });
});

const link = (version: string, project: string, revision: string): Promise<Outcome> =>
  attempt(
    c,
    `insert into levanta.plan_link (org_id, survey_version_id, project_id, revision_id)
     values ($1, $2, $3, $4)`,
    [w.orgA, version, project, revision],
  );

describe("enlace con el plano de ArquiAgent", () => {
  it("solo une una versión con un plano de su organización y de ese proyecto", async () => {
    const { version } = await surveyOfA();
    expect((await link(version, w.projectA, w.plan1)).error).toBeUndefined();
    expect((await link(version, w.projectA, w.plan1)).error?.code).toBe(UNIQUE_VIOLATION);
    // Plano de otra organización, proyecto que no es el del plano, y una escena en vez de un plano.
    expect((await link(version, w.projectB, w.planB)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await link(version, w.projectB, w.plan2)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await link(version, w.projectA, w.scene1)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("quien está en dos organizaciones tampoco cruza una pieza de A con un plano de B", async () => {
    await c.query(
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'architect')",
      [w.orgB, w.users.architect],
    );
    const { version } = await surveyOfA();
    expect((await link(version, w.projectB, w.planB)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("import_plan crea plano y enlace juntos, y repetirlo devuelve el mismo", async () => {
    const { version } = await surveyOfA();
    const bring = (): Promise<Outcome> =>
      attempt(c, "select levanta.import_plan($1, 'Cocina', '{\"version\": 2}') as id", [version]);
    const first = await bring();
    expect(first.error).toBeUndefined();
    expect((await bring()).rows).toEqual(first.rows);
    const made = await attempt(
      c,
      `select r.kind, r.seq, r.status, r.created_by, r.doc from public.revision r
       join levanta.plan_link l on l.revision_id = r.id and l.project_id = r.project_id
       where r.project_id = $1`,
      [first.rows[0]?.id],
    );
    expect(made.rows).toEqual([
      { kind: "plan", seq: 1, status: "draft", created_by: w.users.architect, doc: { version: 2 } },
    ]);
  });

  it("import_plan respeta los permisos y no deja nada a medias", async () => {
    const { version } = await surveyOfA();
    const bring = (): Promise<Outcome> =>
      attempt(c, "select levanta.import_plan($1, 'Cocina', '{}')", [version]);
    await assume(c, user(w.users.viewer));
    expect((await bring()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    // El operator sí crea proyectos en ArquiAgent, pero no planos: tampoco le queda el proyecto vacío.
    await assume(c, user(w.users.operator));
    expect((await bring()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, user(w.users.adminB));
    expect((await bring()).error?.code).toBe(GONE);
    await assume(c, { as: "anon" });
    expect((await bring()).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, { as: "superuser" });
    const left = await c.query("select 1 from public.project where name = 'Cocina'");
    expect(left.rowCount).toBe(0);
  });

  it("viewer no enlaza y nadie cambia un enlace", async () => {
    const { version } = await surveyOfA();
    await link(version, w.projectA, w.plan1);
    expect(
      (await attempt(c, "update levanta.plan_link set revision_id = $1", [w.plan2])).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    await assume(c, user(w.users.viewer));
    expect((await link(version, w.projectA, w.plan2)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("borrar un proyecto sin planos sigue funcionando igual en ArquiAgent", async () => {
    await assume(c, { as: "superuser" });
    const project = uid();
    await c.query("insert into public.project (id, org_id, name) values ($1, $2, 'vacío')", [
      project,
      w.orgA,
    ]);
    await assume(c, user(w.users.operator));
    expect((await attempt(c, "delete from public.project where id = $1", [project])).rowCount).toBe(
      1,
    );
  });
});

describe("archivos (bucket levanta)", () => {
  const put = (name: string): Promise<Outcome> =>
    attempt(c, "insert into storage.objects (bucket_id, name) values ('levanta', $1)", [name]);

  it("es privado, con tope de tamaño y lista cerrada de tipos", async () => {
    const r = await c.query("select * from storage.buckets where id = 'levanta'");
    expect(r.rows[0]).toMatchObject({ public: false, file_size_limit: "52428800" });
    expect(r.rows[0].allowed_mime_types).toContain("image/jpeg");
    expect(r.rows[0].allowed_mime_types).not.toContain("text/html");
  });

  it("solo se sube dentro de una pieza viva de la organización", async () => {
    // En las dos organizaciones: la ruta de B con una pieza de A falla por la pieza, no por el rol.
    await c.query(
      "insert into public.membership (org_id, user_id, role) values ($1, $2, 'architect')",
      [w.orgB, w.users.architect],
    );
    const { survey } = await surveyOfA();
    expect((await put(`${w.orgA}/${survey}/muro-a.jpg`)).error).toBeUndefined();
    for (const bad of [
      `${w.orgA}/${uid()}/muro-a.jpg`,
      `${w.orgB}/${survey}/muro-a.jpg`,
      `${w.orgA}/muro-a.jpg`,
      `${w.orgA}/${survey}`,
      `${w.orgA}/${survey}/sub/muro-a.jpg`,
      `${w.orgA}/${survey}/../x.jpg`,
    ]) {
      expect((await put(bad)).error?.code, bad).toBe(INSUFFICIENT_PRIVILEGE);
    }
    await attempt(c, "update levanta.survey set deleted_at = now() where id = $1", [survey]);
    expect((await put(`${w.orgA}/${survey}/tarde.jpg`)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("la organización lee; viewer no sube ni borra; otra organización no ve nada", async () => {
    const { survey } = await surveyOfA();
    await put(`${w.orgA}/${survey}/muro-a.jpg`);
    const seen = "select 1 from storage.objects where bucket_id = 'levanta'";
    const remove = "delete from storage.objects where bucket_id = 'levanta'";
    await assume(c, user(w.users.viewer));
    expect((await attempt(c, seen)).rowCount).toBe(1);
    expect((await put(`${w.orgA}/${survey}/b.jpg`)).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, remove)).rowCount).toBe(0);
    await assume(c, user(w.users.adminB));
    expect((await attempt(c, seen)).rowCount).toBe(0);
    expect((await attempt(c, remove)).rowCount).toBe(0);
    await assume(c, user(w.users.architect));
    expect((await attempt(c, remove)).rowCount).toBe(1);
  });

  it("subir un croquis en ArquiAgent no depende de los permisos de levanta", async () => {
    await c.query("revoke all on levanta.survey from authenticated");
    await assume(c, user(w.users.architect));
    const r = await attempt(
      c,
      "insert into storage.objects (bucket_id, name) values ('sources', $1)",
      [`${w.orgA}/croquis.jpg`],
    );
    expect(r.error).toBeUndefined();
  });

  it("poder borrar en levanta no permite borrar en los buckets de ArquiAgent", async () => {
    await c.query("insert into storage.objects (bucket_id, name) values ('sources', $1)", [
      `${w.orgA}/a.dxf`,
    ]);
    await assume(c, user(w.users.admin));
    expect((await attempt(c, "delete from storage.objects")).rowCount).toBe(0);
  });
});
