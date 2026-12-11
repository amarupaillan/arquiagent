import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import { assume, attempt, connect, INSUFFICIENT_PRIVILEGE, uid } from "./helpers.ts";
import { seedWorld, type World } from "./fixtures.ts";

// agent_role (arquiagent-mcp): lectura en su organización; escritura en columnas y estados acotados.
// La organización sale del login de sesión vinculado en private.agent_org_binding, no de un GUC.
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

const agent = () => ({ as: "agent" as const, orgId: w.orgA });

describe("rol de base de datos", () => {
  it("agent_role es NOLOGIN, sin superusuario y sin BYPASSRLS", async () => {
    const r = await c.query(
      "select rolcanlogin, rolsuper, rolbypassrls from pg_roles where rolname = 'agent_role'",
    );
    expect(r.rows[0]).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false });
  });

  it("las migraciones no usan ALTER ROLE (Supabase no da superusuario al migrar)", () => {
    const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, file), "utf8").replace(/--.*$/gm, "");
      expect(sql, file).not.toMatch(/\balter\s+role\b/i);
    }
  });

  it("la verificación de la migración rechaza un agent_role con BYPASSRLS", async () => {
    const schema = readFileSync(
      fileURLToPath(new URL("../migrations/20261209120000_schema.sql", import.meta.url)),
      "utf8",
    );
    const guard = /do \$\$\nbegin\n {2}if exists \([\s\S]*?\nend\n\$\$;/.exec(schema)?.[0];
    expect(guard).toBeDefined();
    await c.query("savepoint guard");
    await c.query("alter role agent_role bypassrls");
    await expect(c.query(guard!)).rejects.toThrow(/agent_role tiene atributos peligrosos/);
    await c.query("rollback to savepoint guard");
  });
});

describe("organización del agente", () => {
  it("lee su organización y no la de otra", async () => {
    await assume(c, agent());
    expect((await attempt(c, "select id from public.project")).rowCount).toBe(1);
    expect(
      (await attempt(c, "select id from public.project where org_id = $1", [w.orgB])).rowCount,
    ).toBe(0);
  });

  it("un login sin vínculo no ve filas", async () => {
    await assume(c, { as: "agent-unbound" });
    expect((await attempt(c, "select id from public.project")).rowCount).toBe(0);
  });

  it("set_config hacia otra organización: el binding decide, no el GUC", async () => {
    await assume(c, agent());
    const before = await c.query("select count(*)::int as n from public.project");
    expect(before.rows[0]?.n).toBe(1);
    await attempt(c, "select set_config('app.org_id', $1, false)", [w.orgB]);
    await attempt(c, "select set_config('request.jwt.claim.sub', $1, false)", [w.users.adminB]);
    const visibleB = await attempt(c, "select id from public.project where org_id = $1", [w.orgB]);
    expect(visibleB.rowCount).toBe(0);
    const visibleAll = await attempt(c, "select id from public.project");
    expect(visibleAll.rowCount).toBe(1);
    expect(visibleAll.rows[0]?.id).toBe(w.projectA);
  });

  it("sin binding, un GUC que apunte a A no le da filas", async () => {
    await assume(c, { as: "agent-unbound" });
    await attempt(c, "select set_config('app.org_id', $1, false)", [w.orgA]);
    expect((await attempt(c, "select id from public.project")).rowCount).toBe(0);
  });

  it("lee solo el gasto (cost_ledger.usd) que usa cost.summary; costos internos ocultos (W17)", async () => {
    await assume(c, agent());
    // Mínimo privilegio: migración 20261211130000 (W17). Antes había lectura de tabla completa.
    expect((await attempt(c, "select usd from public.cost_ledger")).error).toBeUndefined();
    expect((await attempt(c, "select cost_usd from public.proposal")).error).toBeDefined();
    expect(
      (await attempt(c, "select total_cost_usd from public.render_batch")).error,
    ).toBeDefined();
  });

  it("no registra asset con segmentos '.' o '..' en la ruta", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'CC0', true, $2, $3)`,
      [w.orgA, `${w.orgA}/../${w.orgB}/x.glb`, "c".repeat(64)],
    );
    expect(r.error?.code).toBe("23514");
  });

  it("no puede modificar su propio vínculo de organización", async () => {
    await assume(c, agent());
    const r = await attempt(c, "update private.agent_org_binding set org_id = $1", [w.orgB]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const insert = await attempt(
      c,
      "insert into private.agent_org_binding (role_name, org_id) values (current_user, $1)",
      [w.orgB],
    );
    expect(insert.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no lee membership ni budget", async () => {
    await assume(c, agent());
    expect((await attempt(c, "select * from public.membership")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "select * from public.budget")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe("no aprueba ni escribe revisiones", () => {
  it("no aprueba: sin UPDATE de status, sin política y sin uid de usuario", async () => {
    await assume(c, agent());
    const r = await attempt(c, "update public.revision set status = 'approved' where id = $1", [
      w.plan1,
    ]);
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    await c.query("reset session authorization");
    const row = await c.query("select status from public.revision where id = $1", [w.plan1]);
    expect(row.rows[0]?.status).toBe("draft");
  });

  it("no hace UPDATE de doc ni de stale, ni inserta revisiones", async () => {
    await assume(c, agent());
    expect(
      (await attempt(c, "update public.revision set doc = '{}' where id = $1", [w.plan1])).error
        ?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      (await attempt(c, "update public.revision set stale = true where id = $1", [w.scene1])).error
        ?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect(
      (
        await attempt(
          c,
          "insert into public.revision (org_id, project_id, kind, seq, doc) values ($1, $2, 'plan', 5, '{}')",
          [w.orgA, w.projectA],
        )
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no escribe en membership, proyectos ni presupuesto", async () => {
    await assume(c, agent());
    expect(
      (
        await attempt(
          c,
          "insert into public.membership (org_id, user_id, role) values ($1, $2, 'admin')",
          [w.orgA, w.users.viewerB],
        )
      ).error?.code,
    ).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "update public.project set name = 'X'")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "update public.budget set monthly_cap_usd = 999")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});

describe("propuestas", () => {
  it("propone (pending, source agent:...) en su organización", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source, ops)
       values ($1, $2, $3, 'agent:arquiagent-maqueta', '[]')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no crea propuestas aceptadas, ni con source realtime", async () => {
    await assume(c, agent());
    const accepted = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source, status) values ($1, $2, $3, 'agent:qa', 'accepted')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(accepted.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const realtime = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'realtime')`,
      [w.orgA, w.projectA, w.plan1],
    );
    expect(realtime.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each(["decided_by", "decided_at", "final_ops", "cost_usd", "resulting_revision_id"])(
    "no escribe la columna de decisión o costo %s",
    async (column) => {
      await assume(c, agent());
      const value =
        column === "final_ops"
          ? "'[]'"
          : column === "cost_usd"
            ? "0.1"
            : column === "decided_at"
              ? "now()"
              : column === "decided_by"
                ? `'${w.users.architect}'`
                : `'${w.plan2}'`;
      const r = await attempt(
        c,
        `insert into public.proposal (org_id, project_id, revision_id, source, ${column}) values ($1, $2, $3, 'agent:qa', ${value})`,
        [w.orgA, w.projectA, w.plan1],
      );
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it("no crea propuestas en otra organización ni con un proyecto de otra", async () => {
    await assume(c, agent());
    const otherOrg = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'agent:qa')`,
      [w.orgB, w.projectB, w.planB],
    );
    expect(otherOrg.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const crossProject = await attempt(
      c,
      `insert into public.proposal (org_id, project_id, revision_id, source) values ($1, $2, $3, 'agent:qa')`,
      [w.orgA, w.projectB, w.plan1],
    );
    expect(crossProject.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("assets y catálogo", () => {
  const sha = "c".repeat(64);

  it("registra solo assets provisionales con licencia de lista cerrada", async () => {
    await assume(c, agent());
    const ok = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'manufacturer', true, $2, $3)`,
      [w.orgA, `${w.orgA}/horno.glb`, sha],
    );
    expect(ok.error).toBeUndefined();
    expect(ok.rowCount).toBe(1);
    const notProvisional = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'manufacturer', false, $2, $3)`,
      [w.orgA, `${w.orgA}/h2.glb`, sha],
    );
    expect(notProvisional.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const freeLicense = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'lo-que-sea', true, $2, $3)`,
      [w.orgA, `${w.orgA}/h3.glb`, sha],
    );
    expect(freeLicense.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no registra un asset con ruta de Storage de otra organización", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'CC0', true, $2, $3)`,
      [w.orgA, `${w.orgB}/horno.glb`, sha],
    );
    expect(r.error?.code).toBe("23514");
  });

  it("crea catálogo solo en borrador y nunca confirmado", async () => {
    await assume(c, agent());
    const draft = await attempt(
      c,
      "insert into public.catalog_item (org_id, category) values ($1, 'horno')",
      [w.orgA],
    );
    expect(draft.error).toBeUndefined();
    const confirmed = await attempt(
      c,
      "insert into public.catalog_item (org_id, category, status) values ($1, 'horno', 'confirmed')",
      [w.orgA],
    );
    expect(confirmed.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("trabajos", () => {
  it("encola tipos permitidos", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload) values ($1, $2, 'scene.generate', '{}')",
      [w.orgA, w.projectA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });

  it("no encola render.dispatch ni tipos fuera de la lista", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload) values ($1, $2, 'render.dispatch', '{}')",
      [w.orgA, w.projectA],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no fija attempts ni max_attempts (el esquema los fija)", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload, attempts) values ($1, $2, 'scene.generate', '{}', 5)",
      [w.orgA, w.projectA],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("no crea trabajos ya en ejecución", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.job (org_id, project_id, type, payload, status) values ($1, $2, 'scene.generate', '{}', 'running')",
      [w.orgA, w.projectA],
    );
    expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it("escribe en el registro de acciones", async () => {
    await assume(c, agent());
    const r = await attempt(
      c,
      "insert into public.agent_action_log (org_id, agent, tool, args) values ($1, 'arquiagent-qa', 'plan.validate', '{}')",
      [w.orgA],
    );
    expect(r.error).toBeUndefined();
    expect(r.rowCount).toBe(1);
  });
});

describe("ruta de asset: nombres inválidos", () => {
  it.each([
    ["segmento .", (a: string) => `${a}/./x.glb`],
    ["barra final", (a: string) => `${a}/x/`],
    ["doble barra", (a: string) => `${a}//x.glb`],
  ])("el CHECK rechaza %s", async (_label, make) => {
    await assume(c, agent());
    const r = await attempt(
      c,
      `insert into public.asset (org_id, kind, name, license, provisional, storage_path, sha256)
       values ($1, 'model', 'Horno', 'CC0', true, $2, $3)`,
      [w.orgA, make(w.orgA), "c".repeat(64)],
    );
    expect(r.error?.code).toBe("23514");
  });
});

describe("lectura mínima del agente (D36)", () => {
  it.each(["client_name", "address", "created_by"])(
    "no lee project.%s (datos del cliente o de personas)",
    async (column) => {
      await assume(c, agent());
      const r = await attempt(c, `select ${column} from public.project`);
      expect(r.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it("no lee ni escribe el precio del catálogo (costo interno)", async () => {
    await assume(c, agent());
    expect((await attempt(c, "select price from public.catalog_item")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    expect((await attempt(c, "select * from public.catalog_item")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    const columns = await attempt(c, "select id, category, brand, status from public.catalog_item");
    expect(columns.error).toBeUndefined();
    const priced = await attempt(
      c,
      `insert into public.catalog_item (org_id, category, price) values ($1, 'horno', '{"amount": 1}')`,
      [w.orgA],
    );
    expect(priced.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe("clave de idempotencia de propuestas (D38)", () => {
  const insert = `insert into public.proposal (org_id, project_id, revision_id, source, ops, idem_key)
     values ($1, $2, $3, 'agent:qa', '[]', $4)`;

  it("una clave se usa una sola vez por organización", async () => {
    await assume(c, agent());
    const params = [w.orgA, w.projectA, w.plan1, "k-1"];
    expect((await attempt(c, insert, params)).error).toBeUndefined();
    expect((await attempt(c, insert, params)).error?.code).toBe("23505");
    // proposal.create reintenta con ON CONFLICT DO NOTHING: no falla ni duplica.
    const retry = await attempt(
      c,
      `${insert} on conflict (org_id, idem_key) do nothing returning id`,
      params,
    );
    expect(retry.error).toBeUndefined();
    expect(retry.rowCount).toBe(0);
    const found = await attempt(c, "select id from public.proposal where idem_key = 'k-1'");
    expect(found.rowCount).toBe(1);
  });

  it("la misma clave en otra organización no choca", async () => {
    await assume(c, { as: "superuser" });
    await c.query(insert, [w.orgB, w.projectB, w.planB, "k-2"]);
    await assume(c, agent());
    expect((await attempt(c, insert, [w.orgA, w.projectA, w.plan1, "k-2"])).error).toBeUndefined();
  });

  it.each([
    ["vacía", ""],
    ["de más de 128 caracteres", "x".repeat(129)],
    ["con caracteres de control", "a\nb"],
  ])("rechaza una clave %s", async (_label, key) => {
    await assume(c, agent());
    const r = await attempt(c, insert, [w.orgA, w.projectA, w.plan1, key]);
    expect(r.error?.code).toBe("23514");
  });
});

describe("tokens de agente (D37)", () => {
  const sha = "a".repeat(64);
  const check = "select agent, org_id, status from private.agent_token_check($1, $2)";

  // El hash es único en la tabla: cada token de prueba usa el suyo.
  async function issue(orgId: string, agentName = "arquiagent-qa", hash = sha): Promise<string> {
    await assume(c, { as: "superuser" });
    const id = uid();
    await c.query("select private.agent_token_issue($1, $2, $3, $4)", [id, orgId, agentName, hash]);
    return id;
  }

  it("la tabla guarda solo el hash del token", async () => {
    const r = await c.query(
      `select column_name from information_schema.columns
        where table_schema = 'private' and table_name = 'agent_token' order by ordinal_position`,
    );
    expect(r.rows.map((row: { column_name: string }) => row.column_name)).toEqual([
      "id",
      "org_id",
      "agent",
      "token_sha256",
      "created_at",
      "expires_at",
      "revoked_at",
    ]);
  });

  it("el agente verifica su token: ok en su organización, other_org desde otra", async () => {
    const id = await issue(w.orgA);
    await assume(c, agent());
    const ok = await attempt(c, check, [id, sha]);
    expect(ok.rows).toEqual([{ agent: "arquiagent-qa", org_id: w.orgA, status: "ok" }]);
    expect((await attempt(c, check, [id, "b".repeat(64)])).rowCount).toBe(0);
    await assume(c, { as: "agent", orgId: w.orgB });
    expect((await attempt(c, check, [id, sha])).rows[0]?.status).toBe("other_org");
  });

  it("un token revocado o vencido no sirve", async () => {
    const revoked = await issue(w.orgA, "agente-revocado", "c".repeat(64));
    await c.query("select private.agent_token_revoke($1)", [revoked]);
    const expired = await issue(w.orgA, "agente-vencido", "d".repeat(64));
    await c.query(
      `update private.agent_token set created_at = now() - interval '91 days',
         expires_at = now() - interval '1 day' where id = $1`,
      [expired],
    );
    await assume(c, agent());
    expect((await attempt(c, check, [revoked, "c".repeat(64)])).rows[0]?.status).toBe("revoked");
    expect((await attempt(c, check, [expired, "d".repeat(64)])).rows[0]?.status).toBe("expired");
  });

  it("vence a lo más en 90 días", async () => {
    await assume(c, { as: "superuser" });
    const r = await attempt(
      c,
      "select private.agent_token_issue($1, $2, 'arquiagent-qa', $3, 91)",
      [uid(), w.orgA, sha],
    );
    expect(r.error?.code).toBe("22023");
  });

  it("el agente no lee la tabla ni emite o revoca tokens", async () => {
    await assume(c, agent());
    expect((await attempt(c, "select token_sha256 from private.agent_token")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
    const issued = await attempt(
      c,
      "select private.agent_token_issue($1, $2, 'arquiagent-qa', $3)",
      [uid(), w.orgA, sha],
    );
    expect(issued.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    const revoked = await attempt(c, "select private.agent_token_revoke($1)", [uid()]);
    expect(revoked.error?.code).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it.each([
    ["anon", { as: "anon" as const }],
    ["service_role", { as: "service_role" as const }],
  ])("%s no verifica ni lee tokens", async (_label, identity) => {
    await assume(c, identity);
    expect((await attempt(c, check, [uid(), sha])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "select * from private.agent_token")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });

  it("un usuario de la app no verifica ni lee tokens", async () => {
    await assume(c, { as: "user", uid: w.users.admin });
    expect((await attempt(c, check, [uid(), sha])).error?.code).toBe(INSUFFICIENT_PRIVILEGE);
    expect((await attempt(c, "select * from private.agent_token")).error?.code).toBe(
      INSUFFICIENT_PRIVILEGE,
    );
  });
});
