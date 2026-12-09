import { describe, expect, it } from "vitest";

import { hasPasswordSetupSession } from "../lib/auth/recovery";

function fakeClient(amr: unknown) {
  return {
    auth: { getClaims: async () => ({ data: { claims: { amr } }, error: null }) },
  } as unknown as Parameters<typeof hasPasswordSetupSession>[0];
}

describe("hasPasswordSetupSession", () => {
  it("accepts recovery and invite sessions", async () => {
    expect(await hasPasswordSetupSession(fakeClient([{ method: "recovery" }]))).toBe(true);
    expect(await hasPasswordSetupSession(fakeClient(["invite"]))).toBe(true);
  });

  it("rejects ordinary password sessions", async () => {
    expect(await hasPasswordSetupSession(fakeClient([{ method: "password" }]))).toBe(false);
    expect(await hasPasswordSetupSession(fakeClient(undefined))).toBe(false);
  });
});
