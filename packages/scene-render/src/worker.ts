import { parentPort, workerData } from "node:worker_threads";
import { denoiseStage } from "./denoise.ts";
import type { DenoiseJob } from "./denoise.ts";
import type { Packed } from "./pack.ts";
import { createTracer } from "./tracer.ts";
import type { TraceSettings } from "./tracer.ts";

export interface WorkerData {
  readonly scene: Packed;
  readonly settings: TraceSettings;
  readonly film: Float32Array;
}

export type Task =
  | {
      readonly kind: "trace";
      readonly tile: number;
      readonly box: readonly [number, number, number, number];
      readonly s0: number;
      readonly s1: number;
    }
  | {
      readonly kind: "denoise";
      readonly job: DenoiseJob;
      readonly stage: number;
      readonly y0: number;
      readonly y1: number;
    };

/** Rays traced so far by this worker. */
export type Done = number;

const { scene, settings, film } = workerData as WorkerData;
const tracer = createTracer(scene, settings);

parentPort!.on("message", (task: Task) => {
  if (task.kind === "trace") tracer.render(film, ...task.box, task.s0, task.s1);
  else denoiseStage(task.job, task.stage, task.y0, task.y1);
  parentPort!.postMessage(tracer.rays() satisfies Done);
});
