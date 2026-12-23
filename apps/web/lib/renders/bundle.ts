import { spawn } from "node:child_process";
import { join, resolve } from "node:path";

import type { Doc } from "@arquiagent/plan-core";
import type { ModelBounds, SceneDoc } from "@arquiagent/scene-core";

import type { PhotoFacts } from "../photos/types.ts";

export interface BundleOrder {
  plan: Doc;
  scene: SceneDoc;
  camera: PhotoFacts["camera"];
  width: number;
  height: number;
  samples: number;
  /** Archivos 3D de los productos del plano, ya en el disco. */
  models: Array<{ id: string; path: string; bounds: ModelBounds }>;
}

const MAX_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 120_000;

/**
 * La escena lista para mandarse. Va en un proceso aparte: dibujar las cerámicas demora unos segundos,
 * y mientras tanto la app tiene que seguir contestando.
 */
export function sceneBundle(order: BundleOrder): Promise<Uint8Array> {
  const root = resolve(process.cwd(), "../..");
  return new Promise((done, fail) => {
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        join(root, "packages/scene-render/src/bundle-cli.ts"),
      ],
      {
        env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production" },
        stdio: ["pipe", "pipe", "pipe"],
        timeout: TIMEOUT_MS,
        killSignal: "SIGKILL",
      },
    );
    const chunks: Buffer[] = [];
    let size = 0;
    let complaint = "";
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BYTES) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      complaint = (complaint + chunk.toString("utf8")).slice(-300);
    });
    child.on("error", fail);
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      if (code === 0 && size > 0 && size <= MAX_BYTES) done(new Uint8Array(Buffer.concat(chunks)));
      else fail(new Error(`scene bundle: code ${code}. ${complaint.trim()}`));
    });
    child.stdin.end(
      JSON.stringify({ ...order, surfaces: resolve(process.cwd(), "public/estudio") }),
    );
  });
}
