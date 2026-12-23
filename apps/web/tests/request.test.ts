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

  it("lo que decide sobre el plano llega aunque se cierre la página", async () => {
    const sent: Array<boolean | undefined> = [];
    vi.stubGlobal("fetch", async (_path: string, init?: RequestInit) => {
      sent.push(init?.keepalive);
      return Response.json({ ok: true });
    });
    await ask("/api/planos/p/decidir", { method: "POST", body: "{}" });
    await ask("/api/planos/p/cambio", {
      method: "POST",
      body: JSON.stringify({ said: "x".repeat(30_000) }),
    });
    await ask("/api/planos/p/orden", { method: "POST", body: "{}" });
    expect(sent).toEqual([true, undefined, undefined]);
  });

  it("lo borrado contesta sin cuerpo, y es que resultó", async () => {
    answerWith(() => new Response(null, { status: 204 }));
    expect(await ask("/api/libreria/x", { method: "DELETE" })).toEqual({ ok: true, data: {} });
  });

  it("si el servidor no contesta nunca, avisa en vez de quedarse esperando", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        (_path: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener("abort", () => reject(new Error("abort")));
          }),
      );
      const reply = ask("/api/planos/1/decidir", { method: "POST", body: "{}" });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await reply).toMatchObject({
        ok: false,
        message: expect.stringContaining("Revise el wifi"),
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("subir una foto puede demorar lo que necesite", async () => {
    const signals: unknown[] = [];
    vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
      signals.push(init.signal);
      return Response.json({});
    });
    const form = new FormData();
    form.set("photo", new Blob(["x"]), "croquis.jpg");
    await ask("/api/planos", { method: "POST", body: form });
    expect(signals).toEqual([undefined]);
  });

  it("una respuesta que llega cortada no cuenta como guardada", async () => {
    answerWith(() => new Response('{"kind":"propo'));
    expect(await ask("/api/planos/1/cambio")).toMatchObject({ ok: false });
  });

  it("cada mensaje lleva lo que había en pantalla", () => {
    expect(messageForm({ said: "corre la puerta", photo: null, seen: "v1|p1" }).get("seen")).toBe(
      "v1|p1",
    );
  });
});
