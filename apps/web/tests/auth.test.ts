import { describe, expect, it } from "vitest";

import { gate, type AuthPort } from "../lib/auth";

const req = () => new Request("http://localhost/api/x", { method: "POST" });

const port = (decision: Awaited<ReturnType<AuthPort["authorize"]>>): AuthPort => ({
  authorize: async () => decision,
});

describe("control de acceso (falla cerrado)", () => {
  it("regla: sin puerto de acceso (W09 pendiente) responde 503 y no autoriza", async () => {
    const result = await gate(null, req(), "p1");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(503);
      expect(await result.response.json()).toMatchObject({
        error: { code: "AUTH_NOT_CONFIGURED" },
      });
    }
  });

  it("regla: sin sesión válida responde 401", async () => {
    const result = await gate(port({ ok: false, reason: "unauthenticated" }), req(), "p1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("regla: proyecto de otra organización responde 403", async () => {
    const result = await gate(port({ ok: false, reason: "forbidden" }), req(), "p-ajeno");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(403);
  });

  it("regla: un puerto que falla se trata como denegado (503, no 200)", async () => {
    const broken: AuthPort = {
      authorize: async () => {
        throw new Error("sesión corrupta");
      },
    };
    const result = await gate(broken, req(), "p1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(503);
  });

  it("con sesión válida devuelve la organización de la sesión", async () => {
    const result = await gate(
      port({ ok: true, scope: { orgId: "org-real", userId: "u1" } }),
      req(),
      "p1",
    );
    expect(result).toEqual({ ok: true, scope: { orgId: "org-real", userId: "u1" } });
  });
});
