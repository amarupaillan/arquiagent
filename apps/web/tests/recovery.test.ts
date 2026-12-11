import { describe, expect, it } from "vitest";

import {
  canSetPasswordFromAmr,
  hasPasswordSetupSession,
  PASSWORD_SETUP_WINDOW_SECONDS,
} from "../lib/auth/recovery";

const NOW = 1_800_000_000;

function fakeClient(amr: unknown) {
  return {
    auth: { getClaims: async () => ({ data: { claims: { amr } }, error: null }) },
  } as unknown as Parameters<typeof hasPasswordSetupSession>[0];
}

describe("canSetPasswordFromAmr", () => {
  // Supabase registra "otp" al verificar el token_hash de una invitación o de una recuperación.
  it.each(["otp", "recovery", "invite"])("acepta una sesión reciente con %s", (method) => {
    expect(canSetPasswordFromAmr([{ method, timestamp: NOW - 60 }], NOW)).toBe(true);
  });

  it("rechaza una sesión de contraseña", () => {
    expect(canSetPasswordFromAmr([{ method: "password", timestamp: NOW - 60 }], NOW)).toBe(false);
  });

  it("rechaza un enlace usado hace más del plazo", () => {
    const old = NOW - PASSWORD_SETUP_WINDOW_SECONDS - 1;
    expect(canSetPasswordFromAmr([{ method: "otp", timestamp: old }], NOW)).toBe(false);
  });

  it("rechaza entradas sin fecha o con otra forma", () => {
    expect(canSetPasswordFromAmr(["invite"], NOW)).toBe(false);
    expect(canSetPasswordFromAmr([{ method: "otp" }], NOW)).toBe(false);
    expect(canSetPasswordFromAmr(undefined, NOW)).toBe(false);
    expect(canSetPasswordFromAmr("otp", NOW)).toBe(false);
  });

  it("basta con una entrada válida entre varias", () => {
    const amr = [
      { method: "password", timestamp: NOW - 10 },
      { method: "otp", timestamp: NOW - 120 },
    ];
    expect(canSetPasswordFromAmr(amr, NOW)).toBe(true);
  });
});

describe("hasPasswordSetupSession", () => {
  it("lee el claim amr de la sesión", async () => {
    const now = Date.now();
    const recent = [{ method: "otp", timestamp: Math.floor(now / 1000) - 30 }];
    expect(await hasPasswordSetupSession(fakeClient(recent), now)).toBe(true);
    expect(await hasPasswordSetupSession(fakeClient([{ method: "password" }]), now)).toBe(false);
    expect(await hasPasswordSetupSession(fakeClient(undefined), now)).toBe(false);
  });
});
