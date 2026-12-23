import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { apply } from "@arquiagent/plan-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Member } from "../../lib/auth/session";
import { demoClient } from "../../lib/demo/client";
import { SEEDED, seedDemo } from "../../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoRow, demoStore } from "../../lib/demo/store";
import { loadQuote, readPrice, saveLine } from "../../lib/quote/store";

const member: Member = {
  userId: DEMO_USER.id,
  email: DEMO_USER.email,
  orgId: DEMO_ORG.id,
  role: "architect",
  displayName: null,
};
const plan = SEEDED.simple;
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "cotizacion-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", folder);
  seedDemo(demoStore());
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true });
});

const load = (wanted = {}) => loadQuote(demoClient(), member, plan, wanted);
const lineOf = async (name: string) => {
  const line = (await load()).quote.groups
    .flatMap(({ lines }) => lines)
    .find((item) => item.name.startsWith(name));
  if (!line) throw new Error(`no está ${name}`);
  return line;
};

/** Guarda una versión nueva con esos cambios, como al aceptar una propuesta. */
function nextVersion(ops: unknown[]): void {
  demoStore().change((tables) => {
    const last = tables.revision
      .filter((row) => row.project_id === plan)
      .sort((a, b) => Number(b.seq) - Number(a.seq))[0];
    const next = apply(last?.doc as never, ops as never);
    if (!next.ok) throw new Error(next.error.message);
    const row = { org_id: DEMO_ORG.id, project_id: plan, seq: Number(last?.seq) + 1 };
    tables.revision.push(demoRow("revision", { ...row, doc: next.value }, tables.revision));
  });
}

describe("cotización de un plano guardado", () => {
  it("sigue al plano: al mover queda igual, al quitar baja sola", async () => {
    await saveLine(demoClient(), member, plan, (await lineOf("Campana")).key, { price: 700_000 });
    expect((await load()).quote.net).toBe(700_000);

    nextVersion([{ op: "equipment.move", id: "e3", position: { x: 4400, y: 1500 } }]);
    const moved = await load();
    expect(moved).toMatchObject({ version: { seq: 3 }, against: { seq: 2 } });
    expect(moved.quote.net).toBe(700_000);
    expect(moved.changes).toMatchObject([{ kind: "moved" }]);

    nextVersion([{ op: "equipment.remove", id: "e3" }]);
    const removed = await load();
    expect(removed.quote.net).toBe(0);
    expect(removed.changes).toMatchObject([{ kind: "removed", delta: -700_000 }]);

    const old = await load({ version: moved.version.id });
    expect(old.quote.net).toBe(700_000);
  });

  it("avisa si hay una propuesta sin aceptar, y no la suma", async () => {
    const view = await loadQuote(demoClient(), member, SEEDED.question);
    expect(view.pending).toBe(true);
    // La versión aceptada tiene un mesón; el que propone la IA todavía no cuenta.
    const lines = view.quote.groups.flatMap((group) => group.lines);
    expect(lines).toMatchObject([{ quantity: 1, detail: "2,60 × 0,70 m" }]);
    expect((await load()).pending).toBe(false);
  });

  it("precio y grupo se guardan sin pisarse, y vaciar el precio lo quita", async () => {
    const { key } = await lineOf("Campana");
    await saveLine(demoClient(), member, plan, key, { price: 700_000 });
    await saveLine(demoClient(), member, plan, key, { group: "buy" });
    expect(await lineOf("Campana")).toMatchObject({ manual: 700_000, group: "buy" });
    await saveLine(demoClient(), member, plan, key, { price: null });
    expect(await lineOf("Campana")).toMatchObject({ unit: null, group: "buy" });
  });

  it("no compara con una versión posterior ni con la de otro plano", async () => {
    const { versions } = await load();
    const [last, first] = versions;
    const view = await load({ version: first?.id, against: last?.id });
    expect(view.against).toBeNull();
    const other = await loadQuote(demoClient(), member, SEEDED.corner);
    await expect(load({ version: other.version.id })).rejects.toMatchObject({ status: 404 });
  });

  it("otra organización no la ve ni le pone precios", async () => {
    const stranger = { ...member, orgId: "de300000-0000-4000-8000-00000000ffff" };
    await expect(loadQuote(demoClient(), stranger, plan)).rejects.toMatchObject({ status: 404 });
    await expect(saveLine(demoClient(), stranger, plan, "x", { price: 1 })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("en la papelera no se abre ni se cambia", async () => {
    await demoClient().from("project").update({ trashed_at: "2026-12-22" }).eq("id", plan);
    await expect(load()).rejects.toMatchObject({ code: "TRASHED" });
    await expect(saveLine(demoClient(), member, plan, "x", { price: 1 })).rejects.toMatchObject({
      code: "TRASHED",
    });
  });

  it("sin la tabla de precios la lista funciona, y guardar dice qué falta", async () => {
    const { key } = await lineOf("Campana");
    const real = demoClient();
    const missing = { data: null, error: { code: "PGRST205" } };
    const query = { select: () => query, upsert: () => query, eq: async () => missing };
    const selectAfter = { select: async () => missing };
    const db = {
      from: (table: "project") =>
        (table as string) === "quote_line"
          ? { ...query, upsert: () => selectAfter }
          : real.from(table),
    } as unknown as ReturnType<typeof demoClient>;
    const view = await loadQuote(db, member, plan);
    expect(view.canSave).toBe(false);
    expect(view.quote.missing).toBeGreaterThan(0);
    await expect(saveLine(db, member, plan, key, { price: 1 })).rejects.toMatchObject({
      code: "NOT_READY",
    });
  });

  it("un precio de librería que no se entiende es como no tenerlo", () => {
    expect(readPrice({ amount: 10, currency: "clp", kind: "oferta" })).toEqual({
      amount: 10,
      currency: "CLP",
      kind: "oferta",
    });
    for (const raw of [
      null,
      {},
      { amount: "10", currency: "CLP" },
      { amount: -1, currency: "CLP" },
      { amount: 5 },
    ]) {
      expect(readPrice(raw)).toBeNull();
    }
  });
});
