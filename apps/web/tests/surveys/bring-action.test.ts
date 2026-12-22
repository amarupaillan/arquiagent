import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlanError } from "../../lib/plans/errors.ts";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ role: "architect", bringSurvey: vi.fn() }));
vi.mock("../../lib/auth/session.ts", () => ({
  getAccess: vi.fn(),
  requireMember: async () => ({ userId: "u", orgId: "o", role: fake.role }),
}));
vi.mock("../../lib/supabase/server.ts", () => ({ createServerSupabase: async () => ({}) }));
vi.mock("../../lib/surveys/store.ts", () => ({ bringSurvey: fake.bringSurvey }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`va a ${to}`);
  },
}));

const { bring } = await import("../../app/(planos)/(menu)/levantamientos/actions.ts");
const ID = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  fake.role = "architect";
  fake.bringSurvey.mockReset().mockResolvedValue("p1");
});

describe("botón Pasar a plano", () => {
  it("abre el plano que se hizo", async () => {
    await expect(bring(ID, ID)).rejects.toThrow("va a /planos/p1");
  });
  it.each(["viewer", "operator"])("%s no puede", async (role) => {
    fake.role = role;
    expect(await bring(ID, ID)).toBe("Su cuenta no puede crear planos.");
    expect(fake.bringSurvey).not.toHaveBeenCalled();
  });
  it("un id inventado no llega a la base", async () => {
    expect(await bring("../x", ID)).toBe("Esa pieza no existe.");
    expect(await bring(ID, { a: 1 } as unknown as string)).toBe("Esa pieza no existe.");
    expect(fake.bringSurvey).not.toHaveBeenCalled();
  });
  it("si falla, dice por qué", async () => {
    fake.bringSurvey.mockRejectedValue(new PlanError(409, "STALE", "Llegaron medidas nuevas."));
    expect(await bring(ID, ID)).toBe("Llegaron medidas nuevas.");
  });
});
