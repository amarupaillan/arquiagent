import { afterEach, describe, expect, it, vi } from "vitest";

import { ask, messageForm } from "../components/plan/request";

afterEach(() => {
  vi.unstubAllGlobals();
});

const answerWith = (response: () => Response): void => {
  vi.stubGlobal("fetch", async () => response());
};

describe("pedidos de la pantalla", () => {
  it("un primer envío que falla dice en qué plano seguir", async () => {
    answerWith(() =>
      Response.json(
        { id: "plano-1", error: { code: "PHOTO_FAILED", message: "No pude guardar la foto." } },
        { status: 503 },
      ),
    );
    const reply = await ask<{ id: string }>("/api/planos", { method: "POST" });
    expect(reply).toMatchObject({
      ok: false,
      code: "PHOTO_FAILED",
      message: "No pude guardar la foto.",
      data: { id: "plano-1" },
    });
    const next = messageForm({ said: "es la cocina", photo: null, plan: "plano-1" });
    expect(next.get("plan")).toBe("plano-1");
  });

  it("habla en simple aunque el servidor no responda JSON o no haya wifi", async () => {
    answerWith(() => new Response("<html>", { status: 502 }));
    expect(await ask("/api/planos")).toMatchObject({
      ok: false,
      message: expect.stringContaining("Vuelva a intentarlo"),
    });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await ask("/api/planos")).toMatchObject({
      ok: false,
      message: expect.stringContaining("Revise el wifi"),
    });
  });

  it("cada mensaje lleva lo que había en pantalla", () => {
    expect(messageForm({ said: "corre la puerta", photo: null, seen: "v1|p1" }).get("seen")).toBe(
      "v1|p1",
    );
  });
});
