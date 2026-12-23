import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({ role: "viewer", signedIn: true, reads: 0 }));
vi.mock("../lib/auth/session.ts", () => ({
  getAccess: async () => ({
    hasUser: fake.signedIn,
    member: fake.signedIn ? { userId: "u", orgId: "o", role: fake.role } : null,
  }),
}));
// Ningún plano: quien pasa la puerta recibe 404, y se nota que la base se leyó.
vi.mock("../lib/supabase/server.ts", () => ({
  createServerSupabase: async () => {
    fake.reads += 1;
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: null }),
    };
    return { from: () => query };
  },
}));

const sheet = await import("../app/api/planos/[id]/archivo/route.ts");
const drawings = await import("../app/api/planos/[id]/laminas/route.ts");

const ID = "33333333-3333-4333-8333-333333333333";

describe.each([
  ["el plano", sheet.GET, ""],
  ["las láminas", drawings.GET, "&tipo=elevaciones"],
])("quién puede bajar el PDF y el DXF: %s", (_, GET, more) => {
  const download = async (role: string, formato = "pdf", signedIn = true): Promise<number> => {
    Object.assign(fake, { role, signedIn, reads: 0 });
    const response = await GET(
      new Request(`http://localhost/api/planos/${ID}/x?version=${ID}&formato=${formato}${more}`),
      { params: Promise.resolve({ id: ID }) },
    );
    return response.status;
  };

  it.each(["viewer", "trainer", "operator"])(
    "%s no puede, ni con la dirección directa",
    async (role) => {
      expect(await download(role, "pdf")).toBe(403);
      expect(await download(role, "dxf")).toBe(403);
      expect(fake.reads).toBe(0);
    },
  );

  it.each(["architect", "admin"])("%s sí puede", async (role) => {
    expect(await download(role)).toBe(404);
    expect(fake.reads).toBe(1);
  });

  it("sin sesión pide ingresar", async () => {
    expect(await download("admin", "pdf", false)).toBe(401);
  });
});
