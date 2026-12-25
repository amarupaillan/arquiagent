import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAN_DELETE_PROJECTS, CAN_TRASH, type Role } from "../lib/auth/roles";
import type { Member } from "../lib/auth/session";
import { demoClient } from "../lib/demo/client";
import { SEEDED, seedDemo } from "../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, type DemoRow, demoRow, demoStore } from "../lib/demo/store";
import { deliveriesOf, savedVersions } from "../lib/plans/deliveries";
import { startJob } from "../lib/plans/jobs";
import { listPlans, listTrash } from "../lib/plans/list";
import { createPlan, loadPlan, versionToExport } from "../lib/plans/store";
import { alone } from "../lib/understand/alone";
import { deleteForever, sendToTrash, takeFromTrash } from "../lib/plans/trash";

const session = vi.hoisted(() => ({ role: "architect" as string }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const member: Member = {
  userId: DEMO_USER.id,
  orgId: DEMO_ORG.id,
  role: "architect",
  email: undefined,
  displayName: null,
};
vi.mock("../lib/auth/session", () => ({
  CAN_EDIT_BACKGROUND: ["admin", "operator", "architect"],
  CAN_EDIT_PROJECTS: ["admin", "operator"],
  requireRole: async () => ({ ...member, role: session.role }),
  requireMember: async () => ({ ...member, role: session.role }),
  getAccess: async () => ({ hasUser: true, member: { ...member, role: session.role } }),
}));
vi.mock("../lib/supabase/server", () => ({ createServerSupabase: async () => demoClient() }));

const actions = await import("../app/(planos)/papelera/actions");
const versionsRoute = await import("../app/(planos)/planos/[id]/versiones/route");
const photoRoute = await import("../app/api/planos/[id]/foto/[messageId]/route");
const { planPort } = await import("../lib/auth/plan-port");
const projectActions = await import("../app/(app)/proyectos/actions");
const projectPages = [
  await import("../app/(app)/proyectos/[id]/page"),
  await import("../app/(app)/proyectos/[id]/fondo/page"),
  await import("../app/(app)/proyectos/[id]/calibrar/page"),
];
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
    await expect(versionToExport(db(), member, SEEDED.simple, "x", null)).rejects.toMatchObject({
      code: "TRASHED",
    });
    const response = await GET(new Request(`http://localhost/api?version=${version}&formato=pdf`), {
      params: Promise.resolve({ id: SEEDED.simple }),
    });
    expect(response.status).toBe(409);
    expect(await response.text()).toContain("papelera");
  });

  it("tampoco se leen sus dibujos ni sus fotos, ni se gasta en voz o en IA", async () => {
    const params = { params: Promise.resolve({ id: SEEDED.simple }) };
    const drawings = () => versionsRoute.GET(new Request("http://localhost/versiones"), params);
    const photo = () =>
      photoRoute.GET(new Request("http://localhost/foto"), {
        params: Promise.resolve({ id: SEEDED.simple, messageId: SEEDED.corner }),
      });
    const spend = () => planPort.authorize(new Request("http://localhost"), SEEDED.simple);
    expect((await drawings()).status).toBe(200);
    expect((await photo()).status).toBe(404);
    expect(await spend()).toMatchObject({ ok: true });
    await sendToTrash(db(), member, SEEDED.simple);
    expect((await drawings()).status).toBe(409);
    expect((await photo()).status).toBe(409);
    expect(await spend()).toMatchObject({ ok: false });
  });

  it("las pantallas de proyectos tampoco lo abren ni lo cambian", async () => {
    await sendToTrash(db(), member, SEEDED.simple);
    const props = { params: Promise.resolve({ id: SEEDED.simple }) };
    for (const page of projectPages) await expect(page.default(props)).rejects.toThrow("/papelera");
    const point = { x: 0, y: 0 };
    await expect(
      projectActions.saveCalibration({
        projectId: SEEDED.simple,
        p1: point,
        p2: point,
        distanceMm: 1000,
      }),
    ).rejects.toThrow("/papelera");
    await expect(
      projectActions.prepareBackgroundUpload({
        projectId: SEEDED.simple,
        fileName: "a.png",
        mime: "image/png",
        size: 10,
      }),
    ).rejects.toThrow("/papelera");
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

  it("mientras entiende una orden corta, también", async () => {
    await alone(SEEDED.simple, async () => {
      await expect(sendToTrash(db(), member, SEEDED.simple)).rejects.toMatchObject({
        code: "BUSY",
      });
    });
    await sendToTrash(db(), member, SEEDED.simple);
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
  const deliveries = async () => {
    const plans = await listPlans(db());
    return deliveriesOf(
      plans,
      await savedVersions(
        db(),
        plans.map((plan) => plan.id),
      ),
    );
  };
  /** Agrega versiones iguales a la última. */
  const grow = (planId: string, times: number) =>
    demoStore().change((tables) => {
      for (let turn = 0; turn < times; turn += 1) {
        const last = tables.revision.filter((row) => row.project_id === planId).at(-1) ?? {};
        tables.revision.push(
          demoRow(
            "revision",
            { ...last, id: randomUUID(), seq: Number(last.seq) + 1, created_at: undefined },
            [],
          ),
        );
      }
    });
  const seqs = async (planId: string) =>
    (await deliveries()).ready
      .find((item) => item.plan.id === planId)
      ?.earlier.map((version) => version.seq);

  it("ofrece la versión guardada, no la propuesta, y deja aparte lo que no tiene dibujo", async () => {
    const blank = await createPlan(db(), member, "Sin nada");
    const { ready, waiting } = await deliveries();
    expect(waiting.map((plan) => plan.id)).toEqual([blank]);
    expect(ready.some((item) => item.plan.pending)).toBe(true);
    for (const { plan, doc, latest } of ready) {
      const stored = await loadPlan(db(), plan.id, member.orgId);
      expect(latest.id).toBe(stored?.current?.id);
      expect(doc).toEqual(stored?.base);
      if (plan.pending) expect(doc).not.toEqual(plan.doc);
    }
  });

  it("ofrece todas las versiones anteriores, menos la hoja en blanco con que parte", async () => {
    grow(SEEDED.simple, 18);
    expect(await seqs(SEEDED.simple)).toEqual(Array.from({ length: 18 }, (_, i) => 19 - i));
  });

  it("si la primera versión ya venía dibujada, como las de Levanta, también se ofrece", async () => {
    demoStore().change((tables) => {
      const own = tables.revision.filter((row) => row.project_id === SEEDED.simple);
      const [first, second] = own;
      if (first && second) first.doc = second.doc;
    });
    expect(await seqs(SEEDED.simple)).toEqual([1]);
  });

  it("con su primera propuesta sin aceptar, un plano todavía no tiene archivos", async () => {
    // La primera lectura, como estaba antes de aceptarla.
    demoStore().change((tables) => {
      const ofPlan = (row: DemoRow) => row.project_id === SEEDED.question;
      tables.revision = tables.revision.filter((row) => !ofPlan(row) || row.seq === 1);
      const [read, ...later] = tables.proposal.filter(ofPlan);
      tables.proposal = tables.proposal.filter((row) => !later.includes(row));
      Object.assign(read ?? {}, { status: "pending", resulting_revision_id: null });
    });
    const { ready, waiting } = await deliveries();
    expect(waiting).toMatchObject([{ id: SEEDED.question, pending: true }]);
    expect(ready.map((item) => item.plan.id)).not.toContain(SEEDED.question);
  });
});
