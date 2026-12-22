import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAN_DELETE_PROJECTS, CAN_TRASH, type Role } from "../lib/auth/roles";
import type { Member } from "../lib/auth/session";
import { demoClient } from "../lib/demo/client";
import { SEEDED, seedDemo } from "../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoStore } from "../lib/demo/store";
import { deliveriesOf, savedVersions } from "../lib/plans/deliveries";
import { startJob } from "../lib/plans/jobs";
import { listPlans, listTrash } from "../lib/plans/list";
import { createPlan, loadPlan, versionToExport } from "../lib/plans/store";
import { deleteForever, sendToTrash, takeFromTrash } from "../lib/plans/trash";

const session = vi.hoisted(() => ({ role: "architect" as string }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const member: Member = {
  userId: DEMO_USER.id,
  orgId: DEMO_ORG.id,
  role: "architect",
  email: undefined,
  displayName: null,
};
vi.mock("../lib/auth/session", () => ({
  requireMember: async () => ({ ...member, role: session.role }),
  getAccess: async () => ({ hasUser: true, member: { ...member, role: session.role } }),
}));
vi.mock("../lib/supabase/server", () => ({ createServerSupabase: async () => demoClient() }));

const actions = await import("../app/(planos)/papelera/actions");
const { GET } = await import("../app/api/planos/[id]/archivo/route");

let dir: string;
beforeEach(() => {
  session.role = "architect";
  dir = mkdtempSync(join(tmpdir(), "arquiagent-trash-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  seedDemo(demoStore());
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const db = () => demoClient();
const listed = async () => (await listPlans(db())).map((plan) => plan.id);
const trashed = async () => (await listTrash(db())).map((plan) => plan.id);
const other: Member = { ...member, orgId: "de300000-0000-4000-8000-0000000000ff" };

describe("papelera de planos (D57)", () => {
  it("saca el plano de la lista y de Entregas, y al recuperarlo vuelve igual", async () => {
    const before = await loadPlan(db(), SEEDED.simple, member.orgId);
    await sendToTrash(db(), member, SEEDED.simple);
    expect(await listed()).not.toContain(SEEDED.simple);
    expect(await trashed()).toEqual([SEEDED.simple]);
    expect((await savedVersions(db())).has(SEEDED.simple)).toBe(false);

    await takeFromTrash(db(), member, SEEDED.simple);
    expect(await trashed()).toEqual([]);
    expect(await loadPlan(db(), SEEDED.simple, member.orgId)).toEqual(before);
  });

  it("en la papelera no se abre, no se cambia y no se exporta", async () => {
    const plan = await loadPlan(db(), SEEDED.simple, member.orgId);
    const version = plan?.current?.id ?? "";
    await sendToTrash(db(), member, SEEDED.simple);
    await expect(loadPlan(db(), SEEDED.simple, member.orgId)).rejects.toMatchObject({
      code: "TRASHED",
    });
    await expect(versionToExport(db(), member, SEEDED.simple, "x")).rejects.toMatchObject({
      code: "TRASHED",
    });
    const response = await GET(new Request(`http://localhost/api?version=${version}&formato=pdf`), {
      params: Promise.resolve({ id: SEEDED.simple }),
    });
    expect(response.status).toBe(409);
    expect(await response.text()).toContain("papelera");
  });

  it("mandarlo dos veces conserva la primera fecha", async () => {
    await sendToTrash(db(), member, SEEDED.simple);
    const [first] = await listTrash(db());
    await sendToTrash(db(), member, SEEDED.simple);
    expect((await listTrash(db()))[0]?.trashedAt).toBe(first?.trashedAt);
  });

  it("mientras la IA lee el plano, pide esperar", async () => {
    let finish = (): void => {};
    const reading = new Promise<void>((resolve) => {
      finish = resolve;
    });
    startJob(SEEDED.corner, () => reading);
    await expect(sendToTrash(db(), member, SEEDED.corner)).rejects.toMatchObject({ code: "BUSY" });
    finish();
    expect(await listed()).toContain(SEEDED.corner);
  });

  it("no toca un plano de otra organización, y lo dice", async () => {
    await expect(sendToTrash(db(), other, SEEDED.simple)).rejects.toMatchObject({ status: 404 });
    await sendToTrash(db(), member, SEEDED.simple);
    await expect(takeFromTrash(db(), other, SEEDED.simple)).rejects.toMatchObject({ status: 404 });
    await expect(deleteForever(db(), other, SEEDED.simple)).rejects.toMatchObject({ status: 404 });
  });
});

describe("borrar para siempre", () => {
  it("borra un plano sin nada guardado, solo desde la papelera", async () => {
    const id = await createPlan(db(), member, "Sin nada");
    await expect(deleteForever(db(), member, id)).rejects.toMatchObject({ status: 404 });
    expect(await listed()).toContain(id);
    await sendToTrash(db(), member, id);
    expect((await listTrash(db()))[0]).toMatchObject({ id, empty: true });
    await deleteForever(db(), member, id);
    expect(await trashed()).toEqual([]);
    expect(await listed()).not.toContain(id);
  });

  it("con versiones no se borra: sigue en la papelera y se puede recuperar", async () => {
    await sendToTrash(db(), member, SEEDED.simple);
    expect((await listTrash(db()))[0]?.empty).toBe(false);
    await expect(deleteForever(db(), member, SEEDED.simple)).rejects.toMatchObject({
      code: "HAS_VERSIONS",
    });
    await takeFromTrash(db(), member, SEEDED.simple);
    expect((await loadPlan(db(), SEEDED.simple, member.orgId))?.versions.length).toBeGreaterThan(0);
  });

  it("con un fondo subido tampoco: el archivo quedaría suelto", async () => {
    const id = await createPlan(db(), member, "Con fondo");
    demoStore().change((tables) => {
      const row = tables.project.find((project) => project.id === id);
      if (row) row.settings = { background: { path: "x" } };
    });
    await sendToTrash(db(), member, id);
    expect((await listTrash(db()))[0]?.empty).toBe(false);
    await expect(deleteForever(db(), member, id)).rejects.toMatchObject({ code: "HAS_VERSIONS" });
  });
});

describe("quién puede usar la papelera", () => {
  it("quien solo mira no, y el arquitecto no borra para siempre", () => {
    const roles: Role[] = ["viewer", "architect", "operator", "admin"];
    expect(roles.filter((role) => CAN_TRASH.includes(role))).toEqual([
      "architect",
      "operator",
      "admin",
    ]);
    expect(roles.filter((role) => CAN_DELETE_PROJECTS.includes(role))).toEqual([
      "operator",
      "admin",
    ]);
  });

  it("las acciones lo revisan en el servidor, aunque la pantalla no muestre el botón", async () => {
    session.role = "viewer";
    expect(await actions.trashPlan(SEEDED.simple)).toMatch(/no puede/);
    expect(await listed()).toContain(SEEDED.simple);

    session.role = "architect";
    const id = await createPlan(db(), member, "Sin nada");
    expect(await actions.trashPlan(id)).toBeNull();
    expect(await actions.deletePlan(id)).toMatch(/no puede/);
    expect(await trashed()).toEqual([id]);

    session.role = "viewer";
    expect(await actions.restorePlan(id)).toMatch(/no puede/);
    session.role = "admin";
    expect(await actions.deletePlan(id)).toBeNull();
    expect(await trashed()).toEqual([]);
  });

  it("un id que no es de un plano se rechaza con palabras simples", async () => {
    expect(await actions.trashPlan("no-es-un-id")).toBe("Ese plano no existe.");
  });
});

describe("lo que muestra Entregas", () => {
  it("ofrece la versión guardada, no la propuesta, y deja aparte lo que no tiene dibujo", async () => {
    const blank = await createPlan(db(), member, "Sin nada");
    const plans = await listPlans(db());
    const { ready, waiting } = deliveriesOf(plans, await savedVersions(db()));
    expect(waiting.map((plan) => plan.id)).toContain(blank);
    expect(ready.map((item) => item.plan.id)).toEqual(
      expect.arrayContaining([SEEDED.simple, SEEDED.corner]),
    );
    for (const { plan, doc, latest, earlier } of ready) {
      const stored = await loadPlan(db(), plan.id, member.orgId);
      expect(latest.id).toBe(stored?.current?.id);
      expect(doc).toEqual(stored?.base);
      // La primera versión es la hoja en blanco: no hay nada que bajar de ella.
      expect(earlier.every((version) => version.seq > 1 && version.seq < latest.seq)).toBe(true);
    }
  });

  it("un plano con su primera propuesta sin aceptar todavía no tiene archivos", async () => {
    const plans = await listPlans(db());
    const pending = plans.find((plan) => plan.pending);
    expect(pending).toBeDefined();
    const { ready } = deliveriesOf([{ ...pending!, saved: null }], new Map());
    expect(ready).toEqual([]);
  });
});
