import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const ORG = "11111111-1111-4111-8111-111111111111";
const PLAN = "33333333-3333-4333-8333-333333333333";
const OTHER_PLAN = "44444444-4444-4444-8444-444444444444";

const fake = vi.hoisted(() => ({ role: "architect", signedIn: true, down: false }));
vi.mock("../lib/auth/session.ts", () => ({
  getAccess: async () => ({
    hasUser: fake.signedIn,
    member: fake.signedIn ? { userId: "u", orgId: ORG, role: fake.role } : null,
  }),
}));
// Como la base: solo existe el plano de esta organización.
vi.mock("../lib/supabase/server.ts", () => ({
  createServerSupabase: async () => ({
    from: () => {
      const wanted: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          wanted[column] = value;
          return query;
        },
        // Este plano no está en la papelera.
        is: () => query,
        maybeSingle: async () =>
          fake.down
            ? { data: null, error: { message: "fetch failed" } }
            : {
                data: wanted.id === PLAN && wanted.org_id === ORG ? { id: PLAN } : null,
                error: null,
              },
      };
      return query;
    },
  }),
}));

const folder = mkdtempSync(join(tmpdir(), "voz-"));
vi.stubEnv("ARQUIAGENT_DATA_DIR", folder);
vi.stubEnv("ARQUIAGENT_DEMO", "");
vi.stubEnv("AI_PROVIDER", "");
vi.stubEnv("AI_FALLBACK_PROVIDER", "");
vi.stubEnv("ANTHROPIC_API_KEY", "");
vi.stubEnv("STT_PROVIDER", "deepgram");
vi.stubEnv("STT_API_KEY", "clave-de-prueba");
vi.stubEnv("STT_USD_PER_MINUTE", ""); // Como viene de fábrica: sin precio.
vi.stubEnv("AI_DAILY_LIMIT_USD", "5");

const deepgram = vi.fn(async () =>
  Response.json({
    metadata: { duration: 60 },
    results: { channels: [{ alternatives: [{ transcript: "corre la puerta" }] }] },
  }),
);
vi.stubGlobal("fetch", deepgram);

const { POST } = await import("../app/api/transcribe/route.ts");
const { sharedCosts } = await import("../lib/costs/shared.ts");

const speak = async (plan = PLAN, bytes = 3) => {
  const response = await POST(
    new Request(`http://localhost/api/transcribe?project_id=${plan}&language=es`, {
      method: "POST",
      headers: { "content-type": "audio/mp4" },
      body: new Uint8Array(bytes).fill(1),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

beforeEach(() => {
  Object.assign(fake, { role: "architect", signedIn: true, down: false });
  deepgram.mockClear();
  vi.stubEnv("AI_DAILY_LIMIT_USD", "5");
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(folder, { recursive: true, force: true });
});

describe("respaldo de voz con la sesión de la persona", () => {
  it("transcribe y deja el gasto en el registro del día", async () => {
    expect(await speak()).toMatchObject({ status: 200, body: { text: "corre la puerta" } });
    expect(await sharedCosts().spentToday(ORG)).toBeCloseTo(0.02);
  });

  it("sin sesión, con solo lectura o en un plano ajeno no sale ningún audio", async () => {
    fake.signedIn = false;
    expect((await speak()).status).toBe(401);
    fake.signedIn = true;
    fake.role = "viewer";
    expect((await speak()).status).toBe(403);
    fake.role = "architect";
    expect((await speak(OTHER_PLAN)).status).toBe(403);
    expect(deepgram).not.toHaveBeenCalled();
  });

  it("si la base no responde no lo da por permitido ni por prohibido", async () => {
    fake.down = true;
    expect(await speak()).toMatchObject({
      status: 503,
      body: { error: { code: "AUTH_UNAVAILABLE" } },
    });
    expect(deepgram).not.toHaveBeenCalled();
  });

  it("varios pedidos a la vez no pasan juntos el tope", async () => {
    // Cada audio puede costar 2 centavos (180 KB); lo ya gastado más uno caben, dos no.
    vi.stubEnv("AI_DAILY_LIMIT_USD", String((await sharedCosts().spentToday(ORG)) + 0.03));
    const all = await Promise.all([1, 2, 3].map(() => speak(PLAN, 180_000)));
    expect(all.map(({ status }) => status).sort()).toEqual([200, 429, 429]);
    expect(deepgram).toHaveBeenCalledTimes(1);
  });

  it("con el tope del día gastado no llama al servicio", async () => {
    vi.stubEnv("AI_DAILY_LIMIT_USD", "0");
    expect(await speak()).toMatchObject({ status: 429, body: { error: { code: "DAILY_LIMIT" } } });
    expect(deepgram).not.toHaveBeenCalled();
  });
});
