import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE } from "./helpers.ts";
import { insertScene, seedWorld, type World } from "./fixtures.ts";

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

describe("inmutabilidad de revisiones", () => {
  it("UPDATE de doc falla para admin (sin privilegio de columna)", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const r = await attempt(c, "update public.revision set doc = '{}' where id = $1", [w.plan1]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("UPDATE de ops falla para admin (sin privilegio de columna)", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const r = await attempt(c, 'update public.revision set ops = \'[{"op":"x"}]\' where id = $1', [
      w.plan1,
    ]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el disparador rechaza UPDATE de doc y ops aun con privilegios de tabla", async () => {
    const doc = await attempt(c, "update public.revision set doc = '{\"x\":1}' where id = $1", [
      w.plan1,
    ]);
    expect(doc.error?.message).toMatch(/inmutable/);
    const ops = await attempt(
      c,
      'update public.revision set ops = \'[{"op":"x"}]\' where id = $1',
      [w.plan1],
    );
    expect(ops.error?.message).toMatch(/inmutable/);
  });

  it("el disparador rechaza cambios de identidad (kind, seq, org_id, created_by)", async () => {
    const kind = await attempt(c, "update public.revision set seq = 99 where id = $1", [w.plan1]);
    expect(kind.error?.message).toMatch(/inmutable/);
    const org = await attempt(c, "update public.revision set org_id = $2 where id = $1", [
      w.plan1,
      w.orgB,
    ]);
    expect(org.error?.message).toMatch(/inmutable/);
  });

  it("DELETE de revisión falla (también como superusuario) y TRUNCATE falla", async () => {
    const del = await attempt(c, "delete from public.revision where id = $1", [w.plan1]);
    expect(del.error?.message).toMatch(/inmutables/);
    const truncate = await attempt(c, "truncate public.revision");
    expect(truncate.error).toBeDefined();
  });

  it("un cliente no escribe stale directamente", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const r = await attempt(c, "update public.revision set stale = true where id = $1", [w.scene1]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("el arquitecto avanza el estado a ready", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'ready' where id = $1", [
      w.plan1,
    ]);
    expect(r.rowCount).toBe(1);
  });
});

describe("aprobación", () => {
  it("un arquitecto aprueba y el disparador fija quién y cuándo", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      "update public.revision set status = 'approved' where id = $1 returning status, approved_by, approved_at",
      [w.plan1],
    );
    expect(r.rowCount).toBe(1);
    expect(r.rows[0]?.status).toBe("approved");
    expect(r.rows[0]?.approved_by).toBe(w.users.architect);
    expect(r.rows[0]?.approved_at).not.toBeNull();
  });

  it("un admin también aprueba", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.rowCount).toBe(1);
  });

  it("un operador no aprueba (la fila no es visible para su política: 0 filas)", async () => {
    await assume(c, { as: "user", uid: w.users.operator });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.rowCount).toBe(0);
    await c.query("reset role");
    const row = await c.query("select status from public.revision where id = $1", [w.plan1]);
    expect(row.rows[0]?.status).toBe("draft");
  });

  it("un viewer no aprueba", async () => {
    await assume(c, { as: "user", uid: w.users.viewer });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.rowCount).toBe(0);
  });

  it("aprobada es terminal: no vuelve a draft ni a ready", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.plan1]);
    const back = await attempt(c, "update public.revision set status = 'draft' where id = $1", [
      w.plan1,
    ]);
    expect(back.error?.message).toMatch(/terminal/);
  });

  it("sin sesión de usuario (superusuario de migración) no aprueba", async () => {
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.error?.message).toMatch(/solo un arquitecto/);
  });

  it("service_role real no aprueba: no tiene auth.uid() ni membresía", async () => {
    await assume(c, { as: "service_role" });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.error?.message).toMatch(/solo un arquitecto/);
  });

  it("no se puede insertar una revisión ya aprobada", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, doc, status, created_by)
       values ($1, $2, 'plan', 8, '{}', 'approved', $3)`,
      [w.orgA, w.projectA, w.users.architect],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("obsolescencia", () => {
  async function renderStatus(): Promise<string> {
    const r = await c.query("select status from public.render_job where id = $1", [w.renderJobA]);
    return r.rows[0]?.status as string;
  }

  it("aprobar un plano nuevo marca stale la escena basada en el anterior y su render en cola a stale", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    expect(
      (await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.plan2]))
        .rowCount,
    ).toBe(1);
    await c.query("reset role");
    expect(
      (await c.query("select stale from public.revision where id = $1", [w.scene1])).rows[0]?.stale,
    ).toBe(true);
    expect(await renderStatus()).toBe("stale");
  });

  it("no marca escenas que no dependen de ese tipo de revisión", async () => {
    await c.query("reset role");
    const surveyOnly = await insertScene(c, {
      orgId: w.orgA,
      projectId: w.projectA,
      createdBy: w.users.admin,
      doc: { nodes: [] },
      basedOn: { survey: w.survey1 },
      seq: 2,
    });
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.plan2]);
    await c.query("reset role");
    const s = await c.query("select stale from public.revision where id = $1", [surveyOnly]);
    expect(s.rows[0]?.stale).toBe(false);
  });

  it("aprobar la revisión de la escena no la marca stale", async () => {
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.plan1]);
    await c.query("reset role");
    expect(
      (await c.query("select stale from public.revision where id = $1", [w.scene1])).rows[0]?.stale,
    ).toBe(false);
    expect(await renderStatus()).toBe("queued");
  });

  it("un render ya en ejecución no cambia a stale", async () => {
    await c.query("update public.render_job set status = 'running' where id = $1", [w.renderJobA]);
    await assume(c, { as: "user", uid: w.users.architect });
    await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.plan2]);
    await c.query("reset role");
    expect(await renderStatus()).toBe("running");
  });

  it("no afecta escenas de otra organización", async () => {
    await assume(c, { as: "user", uid: w.users.adminB });
    await attempt(c, "update public.revision set status = 'approved' where id = $1", [w.planB]);
    await c.query("reset role");
    expect(
      (await c.query("select stale from public.revision where id = $1", [w.scene1])).rows[0]?.stale,
    ).toBe(false);
  });
});

describe("licencia obligatoria en escenas", () => {
  async function sceneWith(doc: unknown): Promise<string> {
    return insertScene(c, {
      orgId: w.orgA,
      projectId: w.projectA,
      createdBy: w.users.admin,
      doc,
      basedOn: { plan: w.plan1 },
      seq: 10 + Math.floor(Math.random() * 1000),
    });
  }

  it("aprobar una escena con asset existente y con licencia pasa", async () => {
    const scene = await sceneWith({
      nodes: [{ id: "eq_12", kind: "equipment", asset_id: w.assetA }],
    });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("aprobar una escena con asset inexistente falla", async () => {
    const scene = await sceneWith({
      nodes: [{ id: "dec_3", asset_id: "00000000-0000-4000-8000-00000000dead" }],
    });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error?.message).toMatch(/sin registro o sin licencia/);
  });

  it("un asset de otra organización cuenta como inexistente", async () => {
    const scene = await sceneWith({ nodes: [{ asset_id: w.assetB }] });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error?.message).toMatch(/sin registro o sin licencia/);
  });

  it("asset_id que no es uuid falla", async () => {
    const scene = await sceneWith({ nodes: [{ asset_id: "tex-41" }] });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error).toBeDefined();
  });

  it("materials: referencia a un asset de otra organización falla", async () => {
    const scene = await sceneWith({ nodes: [], materials: { wall: `asset:${w.assetB}` } });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error?.message).toMatch(/sin registro o sin licencia/);
  });

  it("world: referencia a un asset inexistente falla", async () => {
    const scene = await sceneWith({
      nodes: [],
      world: { hdri: "asset:00000000-0000-4000-8000-00000000beef" },
    });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error?.message).toMatch(/sin registro o sin licencia/);
  });

  it("materials: referencia propia y válida pasa", async () => {
    const scene = await sceneWith({ nodes: [], materials: { floor: `asset:${w.assetA}` } });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("materials: 'asset:tex_41' (no uuid) no resuelve y falla de forma cerrada", async () => {
    const scene = await sceneWith({ nodes: [], materials: { floor_kitchen: "asset:tex_41" } });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error).toBeDefined();
  });

  it("based_on: una escena no puede basarse en una revisión de otra organización", async () => {
    const r = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, based_on, doc, created_by)
       values ($1, $2, 'scene', 77, $3::jsonb, '{}', $4)`,
      [w.orgA, w.projectA, JSON.stringify({ plan: w.planB }), w.users.admin],
    );
    expect(r.error?.code).toBe("42501");
    expect(r.error?.message).toMatch(
      /based_on\.plan = .* no es una revisión de la misma organización y proyecto/,
    );
  });

  it("based_on: un tipo que no es plan, survey ni scene se rechaza", async () => {
    const r = await attempt(
      c,
      `insert into public.revision (org_id, project_id, kind, seq, based_on, doc, created_by)
       values ($1, $2, 'scene', 78, $3::jsonb, '{}', $4)`,
      [w.orgA, w.projectA, JSON.stringify({ render: w.plan1 }), w.users.admin],
    );
    expect(r.error?.code).toBe("23514");
    expect(r.error?.message).toMatch(/tipo render no válido/);
  });

  it.each([
    ["ASSET mayúscula en materials", (b: string) => ({ materials: { floor: `ASSET:${b}` } })],
    ["espacio inicial en materials", (b: string) => ({ materials: { floor: ` asset:${b}` } })],
    ["Asset mixto en world", (b: string) => ({ world: { hdri: `Asset : ${b}` } })],
  ])("materials/world con referencia a otra organización falla: %s", async (_label, make) => {
    const scene = await sceneWith({ nodes: [], ...make(w.assetB) });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error?.message).toMatch(/sin registro o sin licencia/);
  });

  it("una referencia con mayúsculas a un asset propio pasa", async () => {
    const scene = await sceneWith({ nodes: [], materials: { floor: `ASSET:${w.assetA}` } });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      scene,
    ]);
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });
});

describe("restricciones de esquema", () => {
  it("render_job.idem_key es único", async () => {
    const r = await attempt(
      c,
      `insert into public.render_job (org_id, project_id, scene_revision_id, camera_id, settings, idem_key)
       values ($1, $2, $3, 'cam-2', '{}', $4)`,
      [w.orgA, w.projectA, w.scene1, `idem-${w.renderJobA}`],
    );
    expect(r.error?.code).toBe("23505");
  });

  it("asset.license vacía se rechaza", async () => {
    const r = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, storage_path, sha256)
       values ($1, 'texture', 'sin licencia', '  ', 'x', $2)`,
      [w.orgA, "b".repeat(64)],
    );
    expect(r.error?.code).toBe("23514");
  });

  it("catálogo confirmado exige quien confirma; proyecto exige settings objeto", async () => {
    const confirmed = await attempt(
      c,
      `insert into public.catalog_item (org_id, category, status) values ($1, 'horno', 'confirmed')`,
      [w.orgA],
    );
    expect(confirmed.error?.code).toBe("42501");
    expect(confirmed.error?.message).toMatch(/se confirma con confirmed_by = auth.uid\(\)/);
    const settings = await attempt(
      c,
      `insert into public.project (org_id, name, settings) values ($1, 'X', '[]')`,
      [w.orgA],
    );
    expect(settings.error?.code).toBe("23514");
  });

  it("usd negativo se rechaza", async () => {
    const r = await attempt(
      c,
      "insert into public.cost_ledger (org_id, source, usd) values ($1, 'llm', -1)",
      [w.orgA],
    );
    expect(r.error?.code).toBe("23514");
  });
});

describe("based_on con uuid en mayúsculas", () => {
  it("una escena basada en la revisión aprobada (en mayúsculas) no se marca stale", async () => {
    const upper = w.plan2.toUpperCase();
    const scene = await insertScene(c, {
      orgId: w.orgA,
      projectId: w.projectA,
      createdBy: w.users.admin,
      doc: { nodes: [] },
      basedOn: { plan: upper },
      seq: 90,
    });
    await assume(c, { as: "user", uid: w.users.architect });
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan2,
    ]);
    expect(r.rowCount).toBe(1);
    await c.query("reset role");
    const s = await c.query("select stale from public.revision where id = $1", [scene]);
    expect(s.rows[0]?.stale).toBe(false);
  });
});
