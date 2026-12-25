import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { type EngineName, type SizeKey } from "./types.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type Progress =
  | { state: "queued" | "rendering" }
  | { state: "ready"; image: Uint8Array; seconds: number; usd: number }
  | { state: "failed"; reason: string };

/** Quien calcula la foto. Los dos corren el mismo programa: `services/render-worker`. */
export interface RenderEngine {
  readonly name: EngineName;
  /** Lo más que puede costar uno, USD. Es lo que se aparta del tope antes de mandarlo. */
  readonly most: Readonly<Record<SizeKey, number>>;
  /** El lado más largo que calcula, en píxeles. */
  readonly biggest: number;
  /** Rayos por punto. */
  readonly samples: Readonly<Record<SizeKey, number>>;
  /** Más o menos cuánto cuesta uno que corrió ese tiempo, USD. */
  cost(seconds: number): number;
  /**
   * Deja el pedido andando. Lo que devuelve sirve para preguntar por él, también mañana. Mandado dos
   * veces con el mismo `ticket`, se calcula una sola.
   */
  start(bundle: Uint8Array, ticket: string): Promise<string>;
  /** Lanza si no hubo respuesta: no se sabe cómo va, y hay que volver a preguntar. */
  check(id: string): Promise<Progress>;
  cancel(id: string): Promise<void>;
}

/**
 * Con la limpieza de ruido, más rayos casi no se notan y el tiempo sube parejo con ellos
 * (`docs/RENDER_GPU.md`).
 */
const SAMPLES = { borrador: 64, normal: 128, grande: 128 } as const;

// ---------- Modal ----------

/**
 * La tarjeta y los segundos con que se saca la cuenta. Son los de `modal_app.py`, y antes de mandar
 * cada foto se comprueba que lo publicado tenga estos mismos.
 */
const MODAL_LIMITS = { gpu: "T4", cores: 4, gib: 16, start: 180, most: 420, idle: 20 } as const;
/** USD por segundo de esa tarjeta, con sus núcleos y memoria (modal.com/pricing, 2026-12-23). */
export const MODAL_USD_PER_SECOND =
  0.00015 + MODAL_LIMITS.cores * 0.0000131 + MODAL_LIMITS.gib * 0.00000222;
/** Partir, cargar Blender y esperar un poco antes de apagarse también se paga. Es un aproximado. */
const AROUND_SECONDS = 60;
/**
 * Partir, calcular y apagarse, más otra partida: si Modal quita la máquina a medio camino, el pedido
 * parte de nuevo, ve que ya había empezado y se detiene (`render_worker/once.py`). Si la quitara dos
 * veces, cada partida de más puede sumar hasta USD 0,05; ahí corta el tope de la cuenta en Modal.
 */
const { start, most, idle } = MODAL_LIMITS;
export const MODAL_MOST_USD = roundUp((start + most + idle + start + idle) * MODAL_USD_PER_SECOND);

const SEND_MS = 120_000;
const ASK_MS = 60_000;
const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const CALL = /^fc-[A-Za-z0-9]{8,64}$/;

export function modalEngine(
  { url, key, secret }: { url: string; key: string; secret: string },
  send: typeof fetch = fetch,
): RenderEngine {
  const ask = (path: string, init: RequestInit, ms: number): Promise<Response> =>
    send(`${url}${path}`, {
      ...init,
      headers: { ...init.headers, "Modal-Key": key, "Modal-Secret": secret },
      // La llave no se le pasa a otra dirección.
      redirect: "error",
      signal: AbortSignal.timeout(ms),
    });
  const callOf = (id: string): string => {
    if (!CALL.test(id)) throw new Error("not a call");
    return id;
  };
  const cost = (seconds: number): number =>
    Math.min(MODAL_MOST_USD, (seconds + AROUND_SECONDS) * MODAL_USD_PER_SECOND);
  return {
    name: "modal",
    cost,
    most: { borrador: MODAL_MOST_USD, normal: MODAL_MOST_USD, grande: MODAL_MOST_USD },
    biggest: 3840,
    samples: SAMPLES,
    async start(bundle, ticket) {
      const health = await ask("/health", {}, ASK_MS);
      if (!health.ok) throw new EngineError(health.status);
      const there = (await health.json()) as Record<string, unknown>;
      for (const [name, value] of Object.entries(MODAL_LIMITS)) {
        if (there[name] !== value) throw new EngineMismatch();
      }
      const reply = await ask(
        "/renders",
        {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "X-Render-Order": ticket },
          body: new Uint8Array(bundle),
        },
        SEND_MS,
      );
      if (!reply.ok) throw new EngineError(reply.status);
      const { id } = (await reply.json()) as { id?: unknown };
      if (typeof id !== "string") throw new Error("no id");
      return callOf(id);
    },
    async check(id) {
      const reply = await ask(`/renders/${callOf(id)}`, {}, ASK_MS);
      if (reply.status === 404 || reply.status === 410) {
        return { state: "failed", reason: "Modal ya no tiene ese render." };
      }
      if (!reply.ok) throw new EngineError(reply.status);
      if (reply.headers.get("content-type")?.startsWith("image/jpeg")) {
        const image = new Uint8Array(await reply.arrayBuffer());
        if (image.length > MAX_IMAGE_BYTES || !isJpeg(image)) {
          return { state: "failed", reason: "La foto llegó dañada." };
        }
        const seconds = Math.max(0, Number(reply.headers.get("x-render-seconds")) || 0);
        return { state: "ready", image, seconds, usd: cost(seconds) };
      }
      const { state, why } = (await reply.json()) as { state?: unknown; why?: unknown };
      if (state === "queued" || state === "rendering") return { state };
      if (why === "cut") {
        return { state: "failed", reason: "Modal cortó la foto. Puede pedirla de nuevo." };
      }
      return { state: "failed", reason: "Blender no pudo terminarlo en Modal." };
    },
    async cancel(id) {
      const reply = await ask(`/renders/${callOf(id)}`, { method: "DELETE" }, ASK_MS);
      if (!reply.ok && reply.status !== 404) throw new EngineError(reply.status);
    },
  };
}

/** Contestó que no. Con 401 o 403 la llave está mala, y con 4xx no llegó a prender la tarjeta. */
export class EngineError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`render engine answered ${status}`);
    this.name = "EngineError";
    this.status = status;
  }
}

/** Lo publicado en Modal no es lo que la app sabe cobrar: podría costar más que lo apartado. */
export class EngineMismatch extends Error {
  constructor() {
    super("the published render engine has other limits");
    this.name = "EngineMismatch";
  }
}

// ---------- Este computador ----------

interface LocalRun {
  folder: string;
  child: ChildProcess;
  started: number;
  /** Lo que ya se le contó a quien preguntó. */
  end?: { code: number | null; seconds: number };
}

const KEY = Symbol.for("arquiagent.renders.local");
const runs = (): Map<string, LocalRun> => {
  const shared = globalThis as Record<symbol, unknown>;
  shared[KEY] ??= new Map<string, LocalRun>();
  return shared[KEY] as Map<string, LocalRun>;
};

export interface LocalPlace {
  /** Carpeta de `services/render-worker`. */
  worker: string;
  /** La foto del cielo. */
  sky: string;
}

/**
 * El respaldo: Blender en el computador donde corre la app. No cuesta, pero demora varios minutos y
 * usa casi todo el procesador; por eso saca fotos más chicas y de a una.
 */
export function localEngine({ worker, sky }: LocalPlace, device = "cpu"): RenderEngine {
  return {
    name: "local",
    cost: () => 0,
    most: { borrador: 0, normal: 0, grande: 0 },
    // Con lo que hay en un MacBook, una 4K no termina.
    biggest: 1280,
    samples: SAMPLES,
    async start(bundle) {
      if ([...runs().values()].some((run) => run.end === undefined)) throw new EngineBusy();
      const folder = await mkdtemp(join(tmpdir(), "arquiagent-render-"));
      const input = join(folder, "scene.bundle");
      await writeFile(input, bundle);
      const child = spawn(
        // Con menos prioridad que la app.
        "nice",
        [
          ...["-n", "15", join(worker, ".venv/bin/python"), "-m", "render_worker.cli", input],
          ...["--out", join(folder, "photo.jpg"), "--sky", sky, "--device", device],
          ...["--seconds", "600", "--natural"],
        ],
        {
          cwd: folder,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            PYTHONPATH: join(worker, "src"),
            NODE_ENV: "production",
            // Al cortarlo no alcanza a borrar lo suyo: queda en la carpeta que se borra aquí.
            TMPDIR: folder,
          },
          stdio: "ignore",
          timeout: LOCAL_MOST_MS,
          killSignal: "SIGKILL",
        },
      );
      const id = folder.slice(folder.lastIndexOf("-") + 1);
      const run: LocalRun = { folder, child, started: Date.now() };
      runs().set(id, run);
      const finish = (code: number | null): void => {
        run.end ??= { code, seconds: (Date.now() - run.started) / 1000 };
      };
      child.on("error", () => finish(null));
      child.on("close", finish);
      return id;
    },
    async check(id) {
      const run = runs().get(id);
      if (!run) return { state: "failed", reason: "La app se reinició mientras lo calculaba." };
      if (run.end === undefined) return { state: "rendering" };
      const image =
        run.end.code === 0 ? await readFile(join(run.folder, "photo.jpg")).catch(() => null) : null;
      runs().delete(id);
      await rm(run.folder, { recursive: true, force: true });
      return image && isJpeg(image)
        ? { state: "ready", image, seconds: run.end.seconds, usd: 0 }
        : { state: "failed", reason: "Blender no pudo terminarlo en este computador." };
    },
    async cancel(id) {
      const run = runs().get(id);
      if (!run) return;
      runs().delete(id);
      run.child.kill("SIGKILL");
      await rm(run.folder, { recursive: true, force: true });
    },
  };
}

const LOCAL_MOST_MS = 20 * 60_000;
/** Ya hay uno calculándose en este computador: el próximo espera su turno. */
export class EngineBusy extends Error {}

const isJpeg = (image: Uint8Array): boolean =>
  image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff;

function roundUp(usd: number): number {
  return Math.ceil(usd * 100) / 100;
}

// ---------- Cuál ----------

export type Configured =
  { kind: "engine"; engine: RenderEngine } | { kind: "none" } | { kind: "broken"; problem: string };

/**
 * El que diga `RENDER_ENGINE`. Sin esa línea no hay ninguno, y si le falta algo a Modal se dice: nunca
 * se pasa solo de uno a otro, porque uno cuesta plata y el otro deja lento este computador.
 */
export function renderEngine(env: Env = process.env): Configured {
  const wanted = env.RENDER_ENGINE?.trim();
  if (!wanted) return { kind: "none" };
  if (wanted === "local") {
    const worker = resolve(
      env.RENDER_WORKER_DIR || join(process.cwd(), "../../services/render-worker"),
    );
    if (!existsSync(join(worker, ".venv/bin/python"))) {
      return { kind: "broken", problem: "Falta instalar Blender en este computador." };
    }
    return {
      kind: "engine",
      engine: localEngine(
        { worker, sky: resolve(process.cwd(), "public/estudio/patio.hdr") },
        env.RENDER_LOCAL_DEVICE === "gpu" ? "gpu" : "cpu",
      ),
    };
  }
  if (wanted !== "modal") return { kind: "broken", problem: "RENDER_ENGINE no es modal ni local." };
  const url = modalUrl(env.MODAL_RENDER_URL);
  const [key, secret] = [env.MODAL_KEY?.trim(), env.MODAL_SECRET?.trim()];
  if (!url) return { kind: "broken", problem: "Falta la dirección de Modal, o no es de Modal." };
  if (!key || !secret) return { kind: "broken", problem: "Falta la llave de Modal." };
  return { kind: "engine", engine: modalEngine({ url, key, secret }) };
}

/** Los planos y la llave solo van a Modal. */
function modalUrl(raw: string | undefined): string | null {
  try {
    const url = new URL(raw?.trim() ?? "");
    const fine = url.protocol === "https:" && url.hostname.endsWith(".modal.run") && !url.port;
    return fine && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}
