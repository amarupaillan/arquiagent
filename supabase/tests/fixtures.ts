import type pg from "pg";
import { uid } from "./helpers.ts";

// Mundo de prueba: dos organizaciones (A y B) con un usuario por rol. Se crea como superusuario
// (es preparación, no la acción que se prueba) dentro de la transacción de cada prueba.
export interface World {
  orgA: string;
  orgB: string;
  users: {
    admin: string;
    architect: string;
    operator: string;
    viewer: string;
    adminB: string;
    viewerB: string;
  };
  projectA: string;
  projectB: string;
  plan1: string;
  plan2: string;
  survey1: string;
  scene1: string;
  planB: string;
  assetA: string;
  assetB: string;
  proposalA: string;
  renderJobA: string;
  renderBatchA: string;
  agentTaskA: string;
}

export async function seedWorld(c: pg.Client): Promise<World> {
  const world: World = {
    orgA: uid(),
    orgB: uid(),
    users: {
      admin: uid(),
      architect: uid(),
      operator: uid(),
      viewer: uid(),
      adminB: uid(),
      viewerB: uid(),
    },
    projectA: uid(),
    projectB: uid(),
    plan1: uid(),
    plan2: uid(),
    survey1: uid(),
    scene1: uid(),
    planB: uid(),
    assetA: uid(),
    assetB: uid(),
    proposalA: uid(),
    renderJobA: uid(),
    renderBatchA: uid(),
    agentTaskA: uid(),
  };
  const u = world.users;

  for (const [name, id] of Object.entries(u)) {
    await c.query("insert into auth.users (id, email) values ($1, $2)", [
      id,
      `${name}-${id}@test.invalid`,
    ]);
  }

  await c.query("insert into public.org (id, name) values ($1, 'Org A'), ($2, 'Org B')", [
    world.orgA,
    world.orgB,
  ]);

  await c.query(
    `insert into public.membership (org_id, user_id, role) values
       ($1, $2, 'admin'), ($1, $3, 'architect'), ($1, $4, 'operator'), ($1, $5, 'viewer'),
       ($6, $7, 'admin'), ($6, $8, 'viewer')`,
    [world.orgA, u.admin, u.architect, u.operator, u.viewer, world.orgB, u.adminB, u.viewerB],
  );

  await c.query(
    `insert into public.project (id, org_id, name, created_by) values
       ($1, $2, 'Proyecto A', $3), ($4, $5, 'Proyecto B', $6)`,
    [world.projectA, world.orgA, u.admin, world.projectB, world.orgB, u.adminB],
  );

  const sceneDoc = JSON.stringify({ nodes: [], materials: {} });
  await c.query(
    `insert into public.revision (id, org_id, project_id, kind, seq, doc, created_by) values
       ($1, $2, $3, 'plan', 1, '{"walls": []}', $4),
       ($5, $2, $3, 'plan', 2, '{"walls": []}', $4),
       ($6, $2, $3, 'survey', 1, '{"profiles": []}', $4)`,
    [world.plan1, world.orgA, world.projectA, u.admin, world.plan2, world.survey1],
  );
  await c.query(
    `insert into public.revision (id, org_id, project_id, kind, seq, based_on, doc, created_by)
     values ($1, $2, $3, 'scene', 1, $4::jsonb, $5::jsonb, $6)`,
    [
      world.scene1,
      world.orgA,
      world.projectA,
      JSON.stringify({ plan: world.plan1, survey: world.survey1 }),
      sceneDoc,
      u.admin,
    ],
  );
  await c.query(
    `insert into public.revision (id, org_id, project_id, kind, seq, doc, created_by)
     values ($1, $2, $3, 'plan', 1, '{"walls": []}', $4)`,
    [
      world.planB,
      world.orgB,
      (await c.query("select id from public.project where org_id = $1", [world.orgB])).rows[0].id,
      u.adminB,
    ],
  );

  const sha = "a".repeat(64);
  await c.query(
    `insert into public.asset (id, org_id, kind, name, license, storage_path, sha256) values
       ($1, $2, 'texture', 'Tex A', 'CC0', $2::uuid::text || '/tex/a.png', $3),
       ($4, $5, 'texture', 'Tex B', 'CC0', $5::uuid::text || '/tex/b.png', $3)`,
    [world.assetA, world.orgA, sha, world.assetB, world.orgB],
  );

  await c.query(
    `insert into public.proposal (id, org_id, project_id, revision_id, source, cost_usd, model, latency_ms)
     values ($1, $2, $3, $4, 'realtime', 0.12, 'haiku-test', 800)`,
    [world.proposalA, world.orgA, world.projectA, world.plan1],
  );

  await c.query(
    `insert into public.render_batch (id, org_id, scheduled_at, cap_usd, total_cost_usd)
     values ($1, $2, now(), 10, 1.23)`,
    [world.renderBatchA, world.orgA],
  );

  await c.query(
    `insert into public.render_job (id, org_id, project_id, scene_revision_id, camera_id, settings, idem_key, status, est_cost_usd, real_cost_usd, requested_by)
     values ($1, $2, $3, $4, 'cam-1', '{}', $5, 'queued', 0.40, 0.38, $6)`,
    [
      world.renderJobA,
      world.orgA,
      world.projectA,
      world.scene1,
      `idem-${world.renderJobA}`,
      u.admin,
    ],
  );

  await c.query(
    `insert into public.agent_task (id, org_id, project_id, agent, input, cost_usd)
     values ($1, $2, $3, 'arquiagent-maqueta', '{}', 0.50)`,
    [world.agentTaskA, world.orgA, world.projectA],
  );

  await c.query(
    "insert into public.cost_ledger (org_id, project_id, source, usd) values ($1, $2, 'llm', 0.05)",
    [world.orgA, world.projectA],
  );
  await c.query("insert into public.budget (org_id) values ($1)", [world.orgA]);

  return world;
}

// Escena nueva con documento propio (los documentos son inmutables: hay que crearlos con su contenido).
export async function insertScene(
  c: pg.Client,
  args: {
    orgId: string;
    projectId: string;
    createdBy: string;
    doc: unknown;
    basedOn: Record<string, string>;
    seq: number;
  },
): Promise<string> {
  const id = uid();
  await c.query(
    `insert into public.revision (id, org_id, project_id, kind, seq, based_on, doc, created_by)
     values ($1, $2, $3, 'scene', $4, $5::jsonb, $6::jsonb, $7)`,
    [
      id,
      args.orgId,
      args.projectId,
      args.seq,
      JSON.stringify(args.basedOn),
      JSON.stringify(args.doc),
      args.createdBy,
    ],
  );
  return id;
}
