import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Member } from "../lib/auth/session";
import { getAccess } from "../lib/auth/session";
import { demoClient } from "../lib/demo/client";
import { demoMode, fakeAi } from "../lib/demo/flag";
import { SEEDED, seedDemo } from "../lib/demo/seed";
import { DEMO_ORG, DEMO_USER, demoStore } from "../lib/demo/store";
import { publicSupabaseEnv } from "../lib/env";
import { supabaseConfig } from "../lib/exports/supabase-config";
import { isWorking, jobOf } from "../lib/plans/jobs";
import { listPlans } from "../lib/plans/list";
import { loadMarker } from "../lib/plans/marker";
import { viewOf } from "../lib/plans/state";
import {
  createPlan,
  decide,
  listLearned,
  loadPlan,
  type PlanSnapshot,
  sendMessage,
} from "../lib/plans/store";
import { createServerSupabase } from "../lib/supabase/server";
import { proxy } from "../proxy";

vi.mock("server-only", () => ({}));

// La configuración es JavaScript sin tipos: se carga por su ruta.
const { default: nextConfig } = (await import(resolve("next.config.mjs"))) as {
  default: (phase: string) => object;
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "arquiagent-demo-"));
  vi.stubEnv("ARQUIAGENT_DEMO", "1");
  vi.stubEnv("ARQUIAGENT_DEMO_DIR", dir);
  vi.stubEnv("ARQUIAGENT_DEMO_AI", "fake");
  vi.stubEnv("ARQUIAGENT_DEMO_DELAY_MS", "0");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const member: Member = {
  userId: DEMO_USER.id,
  orgId: DEMO_ORG.id,
  role: "architect",
  email: DEMO_USER.email,
  displayName: null,
};

describe("la demostración solo le contesta a este equipo", () => {
  const from = async (headers: Record<string, string>): Promise<number> =>
    (await proxy(new NextRequest("http://127.0.0.1:3461/api/planos", { headers }))).status;

  it("a otra máquina o a otra página web le dice que no", async () => {
    expect(await from({ host: "127.0.0.1:3461" })).toBe(200);
    expect(await from({ host: "localhost:3461", origin: "http://localhost:3461" })).toBe(200);
    expect(await from({ host: "192.168.1.20:3461" })).toBe(403);
    expect(await from({ host: "localhost.otro.cl" })).toBe(403);
    expect(await from({ host: "127.0.0.1:3461", origin: "https://otra.cl" })).toBe(403);
    expect(await from({ host: "127.0.0.1:3461", origin: "null" })).toBe(403);
  });

  it("no gasta si no se pide la IA de verdad con todas sus letras", () => {
    expect(fakeAi({ ARQUIAGENT_DEMO: "1" })).toBe(true);
    expect(fakeAi({ ARQUIAGENT_DEMO: "1", ARQUIAGENT_DEMO_AI: "real" })).toBe(false);
    expect(fakeAi({})).toBe(false);
  });
});

describe("la demostración nunca corre en producción", () => {
  it("está apagada si nadie la pide", () => {
    expect(demoMode({})).toBe(false);
    expect(demoMode({ ARQUIAGENT_DEMO: "0", NODE_ENV: "production" })).toBe(false);
    expect(demoMode({ ARQUIAGENT_DEMO: "1", NODE_ENV: "development" })).toBe(true);
  });

  it("con NODE_ENV=production se niega en todas las puertas", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const refused = /ARQUIAGENT_DEMO/;
    expect(() => demoMode()).toThrow(refused);
    await expect(createServerSupabase()).rejects.toThrow(refused);
    await expect(getAccess()).rejects.toThrow(refused);
    await expect(proxy(new NextRequest("http://localhost/planos"))).rejects.toThrow(refused);
    expect(() => demoClient()).toThrow(refused);
  });

  it("el servidor ni siquiera arranca ni se construye con la marca puesta", () => {
    expect(() => nextConfig("phase-production-server")).toThrow(/ARQUIAGENT_DEMO/);
    expect(() => nextConfig("phase-production-build")).toThrow(/ARQUIAGENT_DEMO/);
    expect(nextConfig("phase-development-server")).toHaveProperty("transpilePackages");
    vi.stubEnv("ARQUIAGENT_DEMO", "");
    expect(nextConfig("phase-production-server")).toHaveProperty("transpilePackages");
  });

  it("el resto de la app solo la carga con import dinámico", () => {
    const root = resolve(import.meta.dirname, "..");
    const skip = new Set(["node_modules", "tests", "e2e", "evals", "demo"]);
    const sources = (folder: string): string[] =>
      readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        if (name.startsWith(".") || skip.has(name)) return [];
        if (statSync(path).isDirectory()) return sources(path);
        return /\.tsx?$/.test(name) ? [path] : [];
      });
    const files = sources(root);
    expect(files.length).toBeGreaterThan(50);
    const guilty = files.filter((path) =>
      /from\s+"[^"]*\/demo\/(?!flag")[^"]*"/.test(readFileSync(path, "utf8")),
    );
    expect(guilty).toEqual([]);
  });

  it("encendida, nadie llega a la base alojada", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://real.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "publica");
    expect(() => publicSupabaseEnv()).toThrow(/demostración/);
    expect(() => supabaseConfig()).toThrow(/demostración/);
  });
});

describe("la demostración", () => {
  it("entra sola con la persona de prueba", async () => {
    expect(await getAccess()).toEqual({ hasUser: true, member });
    const response = await proxy(new NextRequest("http://localhost/planos"));
    expect(response.headers.get("location")).toBeNull();
    const login = await proxy(new NextRequest("http://localhost/ingresar"));
    expect(login.headers.get("location")).toBe("http://localhost/inicio");
  });

  it("los datos siguen ahí al volver a abrirla", async () => {
    const id = await createPlan(demoClient(), member, "Cocina");
    expect((await loadPlan(demoClient(), id, member.orgId))?.name).toBe("Cocina");
    expect(await loadMarker(demoClient(), id)).toBe("||");
  });

  it("guarda y devuelve lo aprendido y las fotos", async () => {
    const db = demoClient();
    await db
      .from("learned_note")
      .insert({ org_id: DEMO_ORG.id, text: "Muros de 20", created_by: DEMO_USER.id });
    const [note] = await listLearned(db, member.orgId);
    expect(note?.text).toBe("Muros de 20");
    const gone = await db.from("learned_note").delete().eq("id", note!.id).select("id");
    expect([gone.data?.length, await listLearned(db, member.orgId)]).toEqual([1, []]);

    const photos = db.storage.from("sources");
    expect((await photos.upload("org/plano/a.jpg", new Uint8Array([1, 2]))).error).toBeNull();
    const { data } = await photos.download("org/plano/a.jpg");
    expect([...new Uint8Array(await data!.arrayBuffer())]).toEqual([1, 2]);
    expect((await photos.download("org/plano/no.jpg")).error).not.toBeNull();
    expect((await photos.upload("../../fuera.jpg", new Uint8Array([1]))).error).not.toBeNull();
  });

  it("respeta las reglas de la base que importan", async () => {
    seedDemo(demoStore());
    const db = demoClient();
    const plan = (await loadPlan(db, SEEDED.question, member.orgId))!;
    const revision = {
      org_id: DEMO_ORG.id,
      project_id: plan.id,
      kind: "plan" as const,
      seq: plan.current!.seq,
      doc: {},
      created_by: DEMO_USER.id,
    };
    expect((await db.from("revision").insert(revision)).error?.code).toBe("23505");
    const decided = plan.proposals.find((row) => row.status === "accepted")!;
    const change = await db
      .from("proposal")
      .update({ status: "rejected", decided_by: DEMO_USER.id })
      .eq("id", decided.id);
    expect(change.error?.code).toBe("42501");
  });
});

describe("datos de ejemplo", () => {
  it("cinco cocinas de ejemplo, una con dos propuestas, y una conversación con pregunta", async () => {
    seedDemo(demoStore());
    seedDemo(demoStore());
    const cards = await listPlans(demoClient());
    expect(cards.map((card) => [card.name, card.pending]).sort()).toEqual([
      ["PRUEBA Casino con isla", false],
      ["PRUEBA Cocina con instalaciones y desniveles", false],
      ["PRUEBA Cocina con una pregunta", true],
      ["PRUEBA Cocina en L", false],
      ["PRUEBA Cocina simple", false],
      ["PRUEBA Dos propuestas para comparar", false],
    ]);
    for (const card of cards) expect(Object.keys(card.doc!.walls).length).toBeGreaterThan(3);
    const plan = (await loadPlan(demoClient(), SEEDED.question, member.orgId))!;
    expect(plan.messages.at(-1)?.reply).toMatchObject({ outcome: "pending" });
    expect(plan.messages.at(-1)?.reply?.details.questions).toHaveLength(1);
    expect(plan.changed.length).toBeGreaterThan(0);
  });

  it("volver a sembrar no toca los planos que creó la persona", async () => {
    const mine = await createPlan(demoClient(), member, "Mío");
    seedDemo(demoStore());
    expect(await loadPlan(demoClient(), mine, member.orgId)).not.toBeNull();
  });

  it("un plano que no se entiende no bota la lista", async () => {
    const store = demoStore();
    seedDemo(store);
    store.change((tables) => {
      for (const row of tables.revision) {
        if (row.project_id === SEEDED.simple) row.doc = { version: 99 };
      }
    });
    const cards = await listPlans(demoClient());
    expect(cards).toHaveLength(Object.keys(SEEDED).length);
    expect(cards.find((card) => card.id === SEEDED.simple)).toMatchObject({
      doc: null,
      pending: false,
    });
  });
});

describe("IA de mentira", () => {
  const read = async (id: string): Promise<PlanSnapshot> =>
    (await loadPlan(demoClient(), id, member.orgId))!;
  async function say(id: string, said: string, answering = false): Promise<PlanSnapshot> {
    const plan = await read(id);
    await sendMessage(demoClient(), member, id, {
      said,
      photo: null,
      seen: plan.messages.length === 0 ? null : viewOf(plan.current?.id ?? null, plan.pendingId),
      answers: answering ? plan.messages.at(-1)!.reply!.id : null,
    });
    await vi.waitFor(() => expect(isWorking(jobOf(id))).toBe(false), {
      interval: 5,
      timeout: 5000,
    });
    expect(jobOf(id)?.error ?? null).toBeNull();
    return read(id);
  }

  it("recorre croquis, pregunta, respuesta, corrección y deshacer sin red", async () => {
    const id = await createPlan(demoClient(), member, "Cocina");
    const first = await say(id, "es una cocina");
    expect([first.current?.seq, first.pendingId !== null]).toEqual([1, true]);
    expect(first.messages[0]?.reply?.details.warnings).toEqual([]);
    const question = first.messages[0]!.reply!.details.questions[0]!;

    const answered = await say(id, `${question.text} ${question.options[1]}.`, true);
    expect(answered.current?.seq).toBe(1);
    expect(answered.doc.openings.p1).not.toEqual(first.doc.openings.p1);

    const asked = await say(id, "corre la puerta 80 cm");
    expect([asked.current?.seq, asked.pendingId]).toEqual([2, null]);
    const side = asked.messages.at(-1)!.reply!.details.questions[0]!;
    const moved = await say(id, `${side.text} ${side.options[0]}.`, true);
    expect(moved.doc.openings.p1!.offset - asked.doc.openings.p1!.offset).toBe(800);
    expect(moved.current?.seq).toBe(2);

    const seen = viewOf(moved.current!.id, moved.pendingId);
    await decide(demoClient(), member, id, "deshacer", seen);
    expect((await read(id)).doc.openings.p1).toEqual(asked.doc.openings.p1);
  });

  it("agrega un mesón preguntando, y lo saca si le dicen que no", async () => {
    seedDemo(demoStore());
    const before = await read(SEEDED.simple);
    const added = await say(SEEDED.simple, "agrega un mesón");
    const question = added.messages.at(-1)!.reply!.details.questions[0]!;
    expect(added.changed).toHaveLength(1);
    const kept = await say(SEEDED.simple, `${question.text} ${question.options[0]}.`, true);
    expect(kept.changed).toEqual(added.changed);
    const removed = await say(SEEDED.simple, "¿Seguro? No, sáquelo.", true);
    expect([removed.pendingId, removed.current?.seq]).toEqual([null, before.current?.seq]);
  });
});
