import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ error: null as unknown, throws: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("../lib/supabase/server.ts", () => ({
  createServerSupabase: async () => ({
    auth: {
      signInWithPassword: async () => {
        if (fake.throws) throw fake.throws;
        return { error: fake.error };
      },
    },
  }),
}));

const { signIn } = await import("../app/ingresar/actions.ts");
const { sendSignIn } = await import("../lib/auth/sign-in.ts");

const WRONG = "Correo o contraseña incorrectos.";
const form = (): FormData => {
  const data = new FormData();
  data.set("email", "a@b.cl");
  data.set("password", "x");
  return data;
};
const attempt = async (error: unknown, throws: unknown = null): Promise<string | undefined> => {
  Object.assign(fake, { error, throws });
  return (await signIn(undefined, form()))?.error;
};

describe("ingresar", () => {
  it("clave mala: lo dice sin revelar si la cuenta existe", async () => {
    expect(await attempt(new AuthApiError("Invalid login", 400, "invalid_credentials"))).toBe(
      WRONG,
    );
  });

  it.each([
    ["sin red", new AuthRetryableFetchError("fetch failed", 0)],
    ["servicio dormido", new AuthRetryableFetchError("Bad gateway", 502)],
    ["falla interna", new AuthApiError("Database error", 500, "unexpected_failure")],
  ])("%s: avisa de la conexión y no culpa a la clave", async (_name, error) => {
    const said = await attempt(error);
    expect(said).toContain("conexión");
    expect(said).not.toContain("incorrect");
  });

  it("si la llamada revienta también avisa de la conexión", async () => {
    expect(await attempt(null, new TypeError("fetch failed"))).toContain("conexión");
  });

  it("clave buena: entra", async () => {
    await expect(attempt(null)).rejects.toThrow("redirect:/inicio");
  });

  it("si el iPad no llega a la app, el formulario lo dice; otra cosa sigue su camino", async () => {
    const offline = async () => {
      throw new TypeError("Load failed");
    };
    expect((await sendSignIn(offline, undefined, form()))?.error).toContain("conexión");
    const redirected = async () => {
      throw new Error("NEXT_REDIRECT");
    };
    await expect(sendSignIn(redirected, undefined, form())).rejects.toThrow("NEXT_REDIRECT");
  });
});
