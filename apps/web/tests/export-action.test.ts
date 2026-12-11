import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// La acción usa la sesión de cookies de W11. Se reemplazan los módulos de servidor (cookies de Next,
// "server-only") por dobles; handleExport es el real.
const state = vi.hoisted(() => ({
  session: { access_token: "cookie-token" } as { access_token: string } | null,
  memberError: null as Error | null,
  tokens: [] as string[],
  inserted: [] as Record<string, unknown>[],
}));

vi.mock("../lib/auth/session", () => ({
  requireMember: async () => {
    if (state.memberError) throw state.memberError;
    return { userId: "op-1", orgId: "org-1", role: "operator" };
  },
}));

vi.mock("../lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: { getSession: async () => ({ data: { session: state.session }, error: null }) },
  }),
}));

vi.mock("../lib/exports/token-client", () => ({
  tokenClient: (accessToken: string) => {
    state.tokens.push(accessToken);
    const single = (data: unknown) => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data, error: null }),
    });
    return {
      auth: { getUser: async () => ({ data: { user: { id: "op-1" } }, error: null }) },
      from(table: string) {
        if (table === "project") return single({ org_id: "org-1" });
        if (table === "revision") return single({ id: REVISION });
        return {
          insert(row: Record<string, unknown>) {
            state.inserted.push(row);
            return { select: async () => ({ data: [{ id: "job-1" }], error: null }) };
          },
        };
      },
    } as unknown as SupabaseClient;
  },
}));

const { requestExport } = await import("../lib/exports/actions");

const PROJECT = "84cecf3b-2e4f-47df-9dc7-f13159f1cd12";
const REVISION = "0aabd8a2-a189-42d9-b9eb-ee76ed37d9c6";

beforeEach(() => {
  state.session = { access_token: "cookie-token" };
  state.memberError = null;
  state.tokens = [];
  state.inserted = [];
});

describe("requestExport (acción de servidor)", () => {
  it("encola con el token de la sesión en cookies", async () => {
    const result = await requestExport(PROJECT, REVISION, "dxf");
    expect(result).toEqual({ status: 202, body: { status: "queued", format: "dxf" } });
    expect(state.tokens).toEqual(["cookie-token"]);
    expect(state.inserted).toHaveLength(1);
    expect(state.inserted[0]).toMatchObject({
      project_id: PROJECT,
      type: "cad.export",
      idem_key: `cad.export:${REVISION}:dxf`,
    });
  });

  it("sin sesión en cookies responde 401 y no encola", async () => {
    state.session = null;
    const result = await requestExport(PROJECT, REVISION, "dxf");
    expect(result.status).toBe(401);
    expect(state.inserted).toHaveLength(0);
  });

  it("exige membresía antes de tocar la base", async () => {
    state.memberError = new Error("NEXT_REDIRECT");
    await expect(requestExport(PROJECT, REVISION, "dxf")).rejects.toThrow("NEXT_REDIRECT");
    expect(state.tokens).toHaveLength(0);
    expect(state.inserted).toHaveLength(0);
  });

  it("valida el formato con las mismas reglas que la API", async () => {
    const result = await requestExport(PROJECT, REVISION, "exe");
    expect(result.status).toBe(400);
    expect(state.inserted).toHaveLength(0);
  });
});
