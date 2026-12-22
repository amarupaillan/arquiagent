import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import { shared } from "./bvh.ts";
import { denoiseJob, STAGES } from "./denoise.ts";
import { FILM, FILM_STRIDE } from "./film.ts";
import { checkScene, packScene } from "./pack.ts";
import type { Packed } from "./pack.ts";
import { autoExposure, toneMap } from "./post.ts";
import { createTracer } from "./tracer.ts";
import type { TraceSettings } from "./tracer.ts";
import type { RenderOptions, RenderScene, RenderStats, StillImage } from "./types.ts";
import type { Done, Task, WorkerData } from "./worker.ts";

const TILE = 32;
const CHUNK = 8;
/** Share of the budget kept for cleaning and developing, and its floor per million pixels. */
const FINISH = { ms_per_megapixel: 1500 };
/** Brightest indirect sample, in units of the exposed picture (white is about 1). */
const CLAMP = 12;

export interface LinearImage {
  readonly width: number;
  readonly height: number;
  readonly linear: Float32Array;
  readonly exposure: number;
  readonly stats: RenderStats;
}

const integer = (name: string, value: number, min: number, max: number): number => {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError(`${name} must be a whole number from ${min} to ${max}, not ${value}`);
  return value;
};

const surfaces = (film: Float32Array): Float32Array => {
  const out = new Float32Array(film.length / FILM_STRIDE);
  for (let i = 0; i < out.length; i++) {
    const p = i * FILM_STRIDE;
    out[i] = film[p + FILM.surface]! / (film[p + FILM.count]! || 1);
  }
  return out;
};

/** A tiny picture first, to know how bright the room is before deciding what is too bright. */
function probe(scene: Packed, settings: TraceSettings): number {
  const width = 40;
  const height = Math.max(1, Math.round((width * settings.height) / settings.width));
  const film = new Float32Array(width * height * FILM_STRIDE);
  const tracer = createTracer(scene, { ...settings, width, height, spp: 8, clamp: Infinity });
  tracer.render(film, 0, 0, width, height, 0, 8);
  const linear = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++)
    for (let k = 0; k < 3; k++) {
      const p = i * FILM_STRIDE + k;
      linear[i * 3 + k] = (film[p + FILM.diffuse]! + film[p + FILM.gloss]!) / 8;
    }
  return autoExposure(linear, surfaces(film));
}

/** Hands tasks to idle workers until there are none left. */
class Crew {
  private readonly workers: Worker[] = [];
  private readonly counts: number[] = [];
  private failure: ((reason: unknown) => void) | undefined;

  constructor(size: number, data: WorkerData) {
    for (let i = 0; i < size; i++) {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), { workerData: data });
      // Between runs nobody is waiting: an early failure is kept and told to the next run.
      worker.on("error", (error) => this.fail(error));
      this.workers.push(worker);
      this.counts.push(0);
    }
  }

  private broken: unknown;

  fail(reason: unknown): void {
    this.broken ??= reason;
    this.failure?.(this.broken);
  }

  get rays(): number {
    return this.counts.reduce((a, b) => a + b, 0);
  }

  run(next: () => Task | undefined, finished: (task: Task) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.broken !== undefined) return reject(this.broken as Error);
      this.failure = reject;
      let busy = 0;
      const idle = new Set<number>(this.workers.keys());
      const feed = (): void => {
        for (const i of idle) {
          const task = next();
          if (!task) break;
          idle.delete(i);
          busy++;
          const worker = this.workers[i]!;
          worker.once("message", (rays: Done) => {
            this.counts[i] = rays;
            busy--;
            idle.add(i);
            try {
              finished(task);
              if (this.broken === undefined) feed();
            } catch (error) {
              this.fail(error);
            }
          });
          worker.postMessage(task);
        }
        if (busy === 0) resolve();
      };
      feed();
    });
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }
}

/** The picture as light, before exposure and tone. */
export async function renderLinear(
  scene: RenderScene,
  options: RenderOptions = {},
): Promise<LinearImage> {
  const started = performance.now();
  const { signal, onProgress, seconds } = options;
  signal?.throwIfAborted();
  const width = integer("width", options.width ?? 1280, 1, 8192);
  const height = integer("height", options.height ?? 800, 1, 8192);
  if (width * height > 4_200_000)
    throw new RangeError("width x height is over 4.2 megapixels: it would not fit in memory");
  const spp = integer("spp", options.spp ?? 64, 1, 65536);
  if (seconds !== undefined && !(seconds > 0)) throw new RangeError("seconds must be over 0");
  const most = Math.max(1, availableParallelism() - 2);
  const count = Math.min(most, integer("workers", options.workers ?? most, 1, 256));
  checkScene(scene);

  const packed = packScene(scene);
  const base: TraceSettings = {
    width,
    height,
    spp,
    seed: integer("seed", options.seed ?? 1, 0, 0x7fffffff),
    maxBounces: integer("max_bounces", options.max_bounces ?? 5, 1, 100),
    clamp: Infinity,
  };
  const settings = options.clamp === false ? base : { ...base, clamp: CLAMP / probe(packed, base) };
  const film = shared.f32(width * height * FILM_STRIDE);
  const build_ms = performance.now() - started;

  const crew = new Crew(count, { scene: packed, settings, film });
  const cancel = (): void => crew.fail(signal!.reason);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const tiles: (readonly [number, number, number, number])[] = [];
    for (let y = 0; y < height; y += TILE)
      for (let x = 0; x < width; x += TILE)
        tiles.push([x, y, Math.min(width, x + TILE), Math.min(height, y + TILE)]);
    const taken = new Int32Array(tiles.length);
    const busy = new Uint8Array(tiles.length);
    const deadline =
      seconds === undefined
        ? Infinity
        : started +
          seconds * 1000 -
          Math.min(seconds * 300, (FINISH.ms_per_megapixel * width * height) / 1e6);
    let cursor = 0;
    let round = 0;
    let samples = 0;
    let late = false;
    const goal = (r: number): number => Math.min(spp, r === 0 ? 1 : r * CHUNK);
    const pixels = (t: number): number => {
      const [x0, y0, x1, y1] = tiles[t]!;
      return (x1 - x0) * (y1 - y0);
    };
    await crew.run(
      () => {
        // The first round, one sample everywhere, is always finished: no holes in the photo.
        late ||= round > 0 && performance.now() > deadline;
        if (late) return undefined;
        if (cursor === tiles.length) {
          if (goal(round) === spp) return undefined;
          round++;
          cursor = 0;
        }
        // A tile belongs to one worker at a time, so its sums always add up in the same order.
        if (busy[cursor]) return undefined;
        const tile = cursor++;
        busy[tile] = 1;
        return { kind: "trace", tile, box: tiles[tile]!, s0: taken[tile]!, s1: goal(round) };
      },
      (task) => {
        if (task.kind !== "trace") return;
        busy[task.tile] = 0;
        taken[task.tile] = task.s1;
        samples += (task.s1 - task.s0) * pixels(task.tile);
        const elapsed_ms = performance.now() - started;
        const done = Math.max(
          samples / (spp * width * height),
          deadline === Infinity ? 0 : Math.min(1, elapsed_ms / (deadline - started)),
        );
        onProgress?.({ done: done * 0.97, elapsed_ms });
      },
    );
    const traced = performance.now();

    const { fov_deg, position } = scene.camera;
    const footprint = (2 * Math.tan((fov_deg * Math.PI) / 360)) / height;
    const job = denoiseJob(film, width, height, footprint, position, options.denoise !== false);
    for (let stage = 0; stage < STAGES; stage++) {
      let y = 0;
      await crew.run(
        () => {
          if (y >= height) return undefined;
          const y0 = y;
          y = Math.min(height, y + 16);
          return { kind: "denoise", job, stage, y0, y1: y };
        },
        () => undefined,
      );
    }
    signal?.throwIfAborted();
    const exposure = autoExposure(job.linear, surfaces(film)) * 2 ** (options.exposure_ev ?? 0);
    const now = performance.now();
    return {
      width,
      height,
      linear: job.linear,
      exposure,
      stats: {
        spp: samples / (width * height),
        paths: samples,
        rays: crew.rays,
        triangles: scene.triangles.material.length,
        workers: count,
        build_ms,
        trace_ms: traced - started - build_ms,
        denoise_ms: now - traced,
        total_ms: now - started,
        exposure,
        stopped_by_time: late,
      },
    };
  } finally {
    signal?.removeEventListener("abort", cancel);
    await crew.close();
  }
}

/** Draft photo of a scene. Only this machine's processor, nothing to install. */
export async function renderStill(
  scene: RenderScene,
  options: RenderOptions = {},
): Promise<StillImage> {
  const started = performance.now();
  const { width, height, linear, exposure, stats } = await renderLinear(scene, options);
  const rgba = toneMap(linear, exposure);
  const total_ms = performance.now() - started;
  options.onProgress?.({ done: 1, elapsed_ms: total_ms });
  return { width, height, rgba, stats: { ...stats, total_ms } };
}
