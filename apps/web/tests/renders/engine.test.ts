import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { monthlyCapUsd } from "../../lib/renders/budget.ts";
import {
  EngineError,
  EngineMismatch,
  localEngine,
  MODAL_MOST_USD,
  MODAL_USD_PER_SECOND,
  modalEngine,
  renderEngine,
} from "../../lib/renders/engine.ts";
import { pixelsOf } from "../../lib/renders/types.ts";

const URL_ = "https://alguien--arquiagent-render-web.modal.run";
const CALL = "fc-01ABCDEFGHJK";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1]);

const LIMITS = { gpu: "T4", cores: 4, gib: 16, start: 180, most: 420, idle: 20 };
/** `health`: lo que dice de sí mismo el que está publicado. */
const engineThat = (answer: () => Response, health: object = LIMITS) => {
  const send = vi.fn<typeof fetch>(async (url) =>
    String(url).endsWith("/health") ? Response.json({ ok: true, ...health }) : answer(),
  );
  return { send, engine: modalEngine({ url: URL_, key: "wk-1", secret: "ws-1" }, send) };
};

describe("Modal", () => {
  it("manda la escena con la llave, y no la sigue a otra dirección", async () => {
    const { send, engine } = engineThat(() => Response.json({ id: CALL }, { status: 202 }));
    expect(await engine.start(new Uint8Array([1, 2]), "pedido-1")).toBe(CALL);
    const [url, init] = send.mock.calls[1] ?? [];
    expect(url).toBe(`${URL_}/renders`);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    expect(init?.headers).toMatchObject({
      "Modal-Key": "wk-1",
      "Modal-Secret": "ws-1",
      "X-Render-Order": "pedido-1",
    });
  });

  it("dice cómo va, y trae la foto con lo que costó", async () => {
    const at = async (answer: () => Response) => engineThat(answer).engine.check(CALL);
    expect(await at(() => Response.json({ state: "queued" }, { status: 202 }))).toEqual({
      state: "queued",
    });
    const photo = (body: Uint8Array<ArrayBuffer>, seconds: string) => () =>
      new Response(body, {
        headers: { "Content-Type": "image/jpeg", "X-Render-Seconds": seconds },
      });
    const ready = await at(photo(JPEG, "120"));
    expect(ready).toMatchObject({ state: "ready", seconds: 120 });
    expect(ready.state === "ready" && ready.usd).toBeCloseTo(0.043, 3);
    // Diga lo que diga, no cuenta más de lo que se apartó.
    expect(await at(photo(JPEG, "99999"))).toMatchObject({ usd: MODAL_MOST_USD });
    expect(await at(photo(new Uint8Array([1, 2, 3]), "1"))).toMatchObject({ state: "failed" });
    expect(await at(() => Response.json({ state: "failed" }))).toMatchObject({ state: "failed" });
    expect(await at(() => Response.json({ state: "failed", why: "cut" }))).toEqual({
      state: "failed",
      reason: "Modal cortó la foto. Puede pedirla de nuevo.",
    });
    expect(await at(() => new Response(null, { status: 410 }))).toMatchObject({ state: "failed" });
    // Esto no es que haya fallado el render: se pregunta de nuevo.
    await expect(at(() => new Response(null, { status: 503 }))).rejects.toBeInstanceOf(EngineError);
  });

  it("un nombre que no es de Modal no llega a la dirección", async () => {
    const { send, engine } = engineThat(() => Response.json({ id: "../x" }));
    await expect(engine.start(JPEG, "pedido-1")).rejects.toThrow();
    await expect(engine.check("../../otra")).rejects.toThrow();
    await expect(engine.cancel("fc-1/../x")).rejects.toThrow();
    // Preguntar qué hay publicado, y mandar: los otros dos no salieron.
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("si lo publicado no es lo que sabe cobrar, no manda nada", async () => {
    for (const other of [
      { gpu: "L40S" }, // el de antes: solo decía la tarjeta
      { gpu: "T4" },
      { ...LIMITS, gpu: "L40S" },
      { ...LIMITS, most: 600 },
      { ...LIMITS, cores: 8 },
    ]) {
      const { send, engine } = engineThat(() => Response.json({ id: CALL }), other);
      await expect(engine.start(JPEG, "pedido-1")).rejects.toBeInstanceOf(EngineMismatch);
      expect(send.mock.calls.map(([url]) => url)).toEqual([`${URL_}/health`]);
    }
  });
});

describe("cuál se usa", () => {
  const modal = {
    RENDER_ENGINE: "modal",
    MODAL_RENDER_URL: URL_,
    MODAL_KEY: "wk-1",
    MODAL_SECRET: "ws-1",
  };
  it("sin decirlo, ninguno; y si a Modal le falta algo, se dice y no se cambia por otro", () => {
    expect(renderEngine({})).toEqual({ kind: "none" });
    expect(renderEngine(modal)).toMatchObject({ kind: "engine", engine: { name: "modal" } });
    for (const wrong of [
      { ...modal, MODAL_KEY: "" },
      { ...modal, MODAL_SECRET: undefined },
      { ...modal, MODAL_RENDER_URL: undefined },
      { ...modal, RENDER_ENGINE: "otro" },
      { RENDER_ENGINE: "local", RENDER_WORKER_DIR: "/no/existe" },
    ]) {
      expect(renderEngine(wrong).kind).toBe("broken");
    }
  });

  it("los planos y la llave solo van a Modal", () => {
    for (const url of [
      "http://x.modal.run",
      "https://modal.run.otro.com",
      "https://otromodal.run",
      "https://x.modal.run:8443",
      "https://a:b@x.modal.run",
      "https://otro.com/x.modal.run",
      "x.modal.run",
    ]) {
      expect(renderEngine({ ...modal, MODAL_RENDER_URL: url }).kind).toBe("broken");
    }
  });

  it("un tope mal escrito no abre la llave", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const cap = (raw?: string) => monthlyCapUsd({ RENDER_MONTHLY_CAP_USD: raw });
    expect([cap(), cap(""), cap("diez"), cap("-1"), cap("Infinity")]).toEqual([10, 10, 10, 10, 10]);
    expect([cap("25"), cap("0")]).toEqual([25, 0]);
    vi.restoreAllMocks();
  });
});

describe("este computador", () => {
  it("si la app se reinició, ese render se perdió", async () => {
    const engine = localEngine({ worker: "/no/existe", sky: "/no/existe.hdr" });
    expect(await engine.check("abc")).toMatchObject({ state: "failed" });
    await engine.cancel("abc");
  });

  it("si Blender no parte, lo dice", async () => {
    const engine = localEngine({ worker: "/no/existe", sky: "/no/existe.hdr" });
    const id = await engine.start(JPEG, "pedido-1");
    await vi.waitFor(async () => {
      expect(await engine.check(id)).toMatchObject({ state: "failed" });
    });
  });
});

it("el tamaño sigue la forma de lo que se veía", () => {
  expect(pixelsOf("borrador", 1.5, 3840)).toEqual({ width: 960, height: 640 });
  expect(pixelsOf("normal", 1.5, 3840)).toEqual({ width: 1920, height: 1280 });
  expect(pixelsOf("grande", 0.75, 3840)).toEqual({ width: 2880, height: 3840 });
  expect(pixelsOf("grande", 4 / 3, 1280)).toEqual({ width: 1280, height: 960 });
});

it("en 4K ninguna forma pasa de lo que recibe el worker", () => {
  // `MOST_SIDE` y `MOST_PIXELS` de `services/render-worker/src/render_worker/bundle.py`.
  for (let aspect = 0.4; aspect <= 3; aspect += 0.01) {
    const { width, height } = pixelsOf("grande", aspect, 3840);
    expect(width * height).toBeLessThanOrEqual(3840 * 2880);
    expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
    expect(width / height).toBeCloseTo(aspect, 2);
    expect([width % 2, height % 2]).toEqual([0, 0]);
  }
  // La vista del iPad con el panel abierto.
  expect(pixelsOf("grande", 1.28, 3840).width).toBeGreaterThan(3700);
});

it("lo más caro cuenta lo que dice modal_app.py, y otra partida si Modal quita la máquina", async () => {
  const app = readFileSync(
    new URL("../../../../services/render-worker/modal_app.py", import.meta.url),
    "utf8",
  );
  const says = (name: string): number =>
    Number(new RegExp(`^${name} = (\\d+)$`, "m").exec(app)?.[1]);
  const start = says("START_SECONDS");
  const idle = says("IDLE_SECONDS");
  const limits = {
    start,
    most: says("MOST_SECONDS"),
    idle,
    cores: says("CORES"),
    gib: says("GIB"),
  };
  const gpu = /^GPU = "(.+)"$/m.exec(app)?.[1];
  // Con lo que hoy se publicaría, la app sí manda.
  const { engine } = engineThat(() => Response.json({ id: CALL }), { gpu, ...limits });
  expect(await engine.start(JPEG, "pedido-1")).toBe(CALL);
  // El tope por render que puso el dueño.
  expect(MODAL_MOST_USD).toBeLessThanOrEqual(0.2);
  const total = limits.most + 2 * (start + idle);
  expect(MODAL_MOST_USD).toBeGreaterThanOrEqual(total * MODAL_USD_PER_SECOND);
  expect(MODAL_MOST_USD).toBeLessThan(total * MODAL_USD_PER_SECOND + 0.011);
});
