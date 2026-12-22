import { afterEach, describe, expect, it, vi } from "vitest";

import { ask, messageForm } from "../components/plan/request.ts";
import { once, REPEATED, REQUEST_ID } from "../lib/plans/once.ts";

const asked = (id: string | null, path = "/api/planos/1/orden"): Request =>
  new Request(`http://localhost${path}`, {
    method: "POST",
    headers: id === null ? {} : { [REQUEST_ID]: id },
  });
const as = (userId: string) => ({ member: { userId } });
const ID = "a".repeat(32);

describe("un pedido repetido no se hace dos veces", () => {
  it("contesta lo mismo que la primera vez, y lo dice", async () => {
    let done = 0;
    const act = async () => Response.json({ n: (done += 1) }, { status: 202 });
    const first = await once(asked(ID), act)(as("u1"));
    const again = await once(asked(ID), act)(as("u1"));
    expect([first.status, await first.json(), first.headers.get(REPEATED)]).toEqual([
      202,
      { n: 1 },
      null,
    ]);
    expect([again.status, await again.json(), again.headers.get(REPEATED)]).toEqual([
      202,
      { n: 1 },
      "1",
    ]);
  });

  it("si el segundo llega antes de que termine el primero, lo espera", async () => {
    let finish: () => void = () => undefined;
    const act = vi.fn(async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      return Response.json({ ok: true });
    });
    const id = "b".repeat(32);
    const both = [once(asked(id), act)(as("u1")), once(asked(id), act)(as("u1"))];
    await Promise.resolve();
    finish();
    expect(await Promise.all(both.map(async (one) => (await one).status))).toEqual([200, 200]);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it("otra persona, otra dirección, un número raro o ninguno: se hace de nuevo", async () => {
    const act = vi.fn(async () => Response.json({}));
    const id = "c".repeat(32);
    await once(asked(id), act)(as("u1"));
    await once(asked(id), act)(as("u2"));
    await once(asked(id, "/api/planos/2/orden"), act)(as("u1"));
    await once(asked("x"), act)(as("u1"));
    await once(asked("x"), act)(as("u1"));
    await once(asked(null), act)(as("u1"));
    expect(act).toHaveBeenCalledTimes(6);
  });

  it("lo que falló sí se puede intentar otra vez", async () => {
    const id = "d".repeat(32);
    await once(asked(id), async () => Response.json({}, { status: 409 }))(as("u1"));
    await expect(
      once(asked(id), async () => Promise.reject(new Error("base caída")))(as("u1")),
    ).rejects.toThrow("base caída");
    expect((await once(asked(id), async () => Response.json({}))(as("u1"))).status).toBe(200);
  });
});

describe("si se pierde la respuesta", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  /** El servidor recibe todo; la pantalla no recibe las primeras `lose` respuestas. */
  function flaky(lose: number) {
    vi.useFakeTimers();
    const did: string[] = [];
    let left = lose;
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      const request = new Request(`http://localhost${path}`, {
        method: "POST",
        headers: init.headers as Headers,
      });
      const reply = await once(request, async () => {
        did.push(path);
        return Response.json({ kind: "proposed" });
      })(as("u9"));
      if (left > 0) {
        left -= 1;
        throw new TypeError("Failed to fetch");
      }
      return reply;
    });
    const send = async (path: string, body: BodyInit) => {
      const reply = ask(path, { method: "POST", body });
      await vi.advanceTimersByTimeAsync(2_000);
      return reply;
    };
    return { did, send };
  }
  const order = (seen: string) =>
    JSON.stringify({ said: "corre la puerta 20 a la derecha", seen, view: { kind: "plan" } });

  it("un corte corto se pasa solo y se hace una vez", async () => {
    const { did, send } = flaky(1);
    expect(await send("/api/planos/1/orden", order("r1|"))).toMatchObject({ ok: true });
    expect(did).toHaveLength(1);
  });

  it("si él la manda de nuevo con el plano ya cambiado, tampoco se hace dos veces", async () => {
    const { did, send } = flaky(2);
    expect(await send("/api/planos/1/orden", order("r1|"))).toMatchObject({ ok: false });
    expect(await send("/api/planos/1/orden", order("r1|n1"))).toMatchObject({
      ok: true,
      repeated: true,
    });
    expect(did).toHaveLength(1);
    // Ya le contestaron: pedirlo otra vez es pedirlo otra vez.
    await send("/api/planos/1/orden", order("r2|"));
    expect(did).toHaveLength(2);
  });

  it("lo mismo con un mensaje para la IA y con Deshacer", async () => {
    for (const [path, body] of [
      ["/api/planos/1/mensajes", () => messageForm({ said: "agrega un mesón", photo: null })],
      ["/api/planos/1/decidir", () => JSON.stringify({ decision: "deshacer", seen: "x" })],
    ] as const) {
      const { did, send } = flaky(2);
      await send(path, body());
      await send(path, body());
      expect(did).toHaveLength(1);
    }
  });

  it("otra cosa, o la flecha apretada de nuevo, sí se hace", async () => {
    const { did, send } = flaky(2);
    await send("/api/planos/1/cambio", order("r1|"));
    await send("/api/planos/1/cambio", order("r1|n1"));
    expect(did).toHaveLength(2);
    const other = flaky(2);
    await other.send("/api/planos/1/orden", order("r1|"));
    await other.send("/api/planos/1/orden", JSON.stringify({ said: "borra la puerta" }));
    expect(other.did).toHaveLength(2);
  });

  const said = (text: string, answers: string | null) =>
    messageForm({ said: text, photo: null, seen: "r1|n1", answers });

  it("un «Sí» a otra pregunta no es el mismo «Sí»", async () => {
    const { did, send } = flaky(2);
    await send("/api/planos/1/mensajes", said("Sí", "p1"));
    await send("/api/planos/1/mensajes", said("Sí", "p2"));
    expect(did).toHaveLength(2);
  });

  it("la misma frase sobre otra pieza tampoco es la misma", async () => {
    const about = (id: string) => JSON.stringify({ said: "córrela 20", selected: [id], seen: "x" });
    const { did, send } = flaky(2);
    await send("/api/planos/1/orden", about("p1"));
    await send("/api/planos/1/orden", about("v1"));
    expect(did).toHaveLength(2);
  });

  it("lo que pasó a la IA grande no se hace dos veces, aunque la orden corta sí conteste", async () => {
    const { did, send } = flaky(0);
    const lost = flaky(2);
    await lost.send("/api/planos/1/mensajes", said("agrega un mesón", null));
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", async () => Response.json({ kind: "escalate" }));
    await send("/api/planos/1/orden", order("r1|n1"));
    const ids: (string | null)[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      ids.push((init.headers as Headers).get("X-Request-Id"));
      return Response.json({ ok: true }, { headers: { "X-Repeated": "1" } });
    });
    const again = await send("/api/planos/1/mensajes", said("agrega un mesón", null));
    expect(again).toMatchObject({ ok: true, repeated: true, again: true });
    expect(did).toHaveLength(0);
    expect(ids).toHaveLength(1);
  });

  it("después de aceptar, la misma frase es un cambio nuevo", async () => {
    const { did, send } = flaky(2);
    await send("/api/planos/1/orden", order("r1|"));
    await send("/api/planos/1/decidir", JSON.stringify({ decision: "aceptar", seen: "r1|n1" }));
    await send("/api/planos/1/orden", order("r2|"));
    expect(did).toHaveLength(3);
  });
});
