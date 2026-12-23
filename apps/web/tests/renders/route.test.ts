import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { kitchen } from "../understand/fixture.ts";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const PLAN = "33333333-3333-4333-8333-333333333333";
const REVISION = "44444444-4444-4444-8444-444444444444";

const fake = vi.hoisted(() => ({ role: "architect", signedIn: true, bundled: [] as unknown[] }));
vi.mock("../../lib/auth/session.ts", () => ({
  getAccess: async () => ({
    hasUser: fake.signedIn,
    member: fake.signedIn ? { userId: "u", orgId: ORG, role: fake.role } : null,
  }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({ createServerSupabase: async () => ({}) }));
vi.mock("../../lib/plans/store.ts", async () => {
  const { PlanError } = await import("../../lib/plans/errors.ts");
  return {
    PlanError,
    loadPlan: async (_db: unknown, id: string, orgId: string) =>
      id === PLAN && orgId === ORG ? { revisions: [{ id: REVISION, seq: 3 }] } : null,
    versionDocs: async () => [{ id: REVISION, doc: kitchen() }],
  };
});
vi.mock("../../lib/library/store.ts", () => ({ listProducts: async () => [], openFile: vi.fn() }));
vi.mock("../../lib/renders/bundle.ts", () => ({
  // Nunca termina de armarse: aquí solo importa qué se pidió, y nada sale a internet.
  sceneBundle: (order: unknown) => {
    fake.bundled.push(order);
    return new Promise(() => undefined);
  },
}));

const { POST, GET } = await import("../../app/api/planos/[id]/renders/route.ts");
const one = await import("../../app/api/planos/[id]/renders/[jobId]/route.ts");

const spot = { x: 1, y: 1.5, z: 2 };
const order = {
  revision: REVISION,
  camera: { position: spot, target: { ...spot, x: 3 }, lens: 24 },
  size: "normal",
  aspect: 1.5,
};
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = async (response: Response) => ({
  status: response.status,
  body: (await response.json()) as Body,
});
const send = async (body: unknown = order, id = PLAN) =>
  read(
    await POST(
      new Request("http://localhost/x", {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
    ),
  );
const list = async (id = PLAN) =>
  read(await GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) }));
const cancel = async (jobId: string, id = PLAN) =>
  read(
    await one.DELETE(new Request("http://localhost/x", { method: "DELETE" }), {
      params: Promise.resolve({ id, jobId }),
    }),
  );

let folder = "";
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "renders-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "");
  vi.stubEnv("ARQUIAGENT_DATA_DIR", folder);
  vi.stubEnv("RENDER_ENGINE", "modal");
  vi.stubEnv("MODAL_RENDER_URL", "https://x.modal.run");
  vi.stubEnv("MODAL_KEY", "wk-secreta");
  vi.stubEnv("MODAL_SECRET", "ws-secreta");
  vi.stubEnv("RENDER_MONTHLY_CAP_USD", "");
  Object.assign(fake, { role: "architect", signedIn: true, bundled: [] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

it("manda el plano de la base, no uno de la pantalla, y se ve en la lista", async () => {
  const { status, body } = await send();
  expect(status).toBe(202);
  expect(body.job).toMatchObject({ state: "preparing", version: 3, engine: "modal" });
  await vi.waitFor(() => expect(fake.bundled).toHaveLength(1));
  expect(fake.bundled[0]).toMatchObject({ plan: kitchen(), width: 1920, height: 1280 });
  expect(await send({ ...order, plan: { mio: true } })).toMatchObject({ status: 400 });
  // Las terminaciones salen del plano, no de la pantalla.
  expect(await send({ ...order, scene: {} })).toMatchObject({ status: 400 });

  const listed = await list();
  expect(listed.body.jobs).toEqual([body.job]);
  expect(listed.body.offer).toMatchObject({ engine: "modal", budget: { cap: 10 } });
  expect(listed.body.offer.budget.spent).toBeGreaterThan(0.4);
  expect(JSON.stringify(listed.body)).not.toMatch(/secreta|modal\.run/);

  expect((await send()).status).toBe(200);
  expect((await cancel(body.job.id)).body.job.state).toBe("cancelled");
  expect((await list()).body.offer.budget.spent).toBe(0);
});

it("sin sesión 401, sin permiso 403, y un plano de otra organización no existe", async () => {
  const { body } = await send();
  const { id } = body.job;
  const all = async (plan?: string) =>
    (await Promise.all([send(order, plan), list(plan), cancel(id, plan)])).map((r) => r.status);
  expect(await all(OTHER)).toEqual([404, 404, 404]);
  fake.role = "viewer";
  expect(await all()).toEqual([403, 403, 403]);
  fake.signedIn = false;
  expect(await all()).toEqual([401, 401, 401]);
  Object.assign(fake, { role: "architect", signedIn: true });
  await cancel(id);
});

it("rechaza lo que no se entiende, muy grande, o de una versión que no existe", async () => {
  expect((await send("{")).status).toBe(400);
  expect((await send({ ...order, size: "enorme" })).status).toBe(400);
  expect((await send({ ...order, aspect: 90 })).status).toBe(400);
  expect((await send("x".repeat(600_001))).status).toBe(400);
  expect((await send({ ...order, revision: OTHER })).status).toBe(409);
});

it("con el tope en cero no manda nada, y sin conectar lo dice", async () => {
  vi.stubEnv("RENDER_MONTHLY_CAP_USD", "0");
  expect(await send()).toMatchObject({ status: 409, body: { error: { code: "OVER_BUDGET" } } });
  vi.stubEnv("MODAL_SECRET", "");
  expect((await send()).status).toBe(503);
  expect((await list()).body.offer).toMatchObject({ engine: null, problem: expect.any(String) });
  vi.stubEnv("RENDER_ENGINE", "");
  expect((await list()).body.offer.problem).toBeUndefined();
  expect(fake.bundled).toEqual([]);
});
