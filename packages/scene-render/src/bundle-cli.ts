import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { readPlan } from "@arquiagent/plan-contract";
import { SceneDoc } from "@arquiagent/scene-core";

import { type BundleCamera, packBundle, sceneBundle } from "./bundle.ts";

/** What the server asks through the standard input. */
interface Order {
  readonly plan: unknown;
  readonly scene: unknown;
  readonly camera: BundleCamera;
  readonly width: number;
  readonly height: number;
  readonly samples?: number;
  /** Folder with the photographs of the surfaces. */
  readonly surfaces: string;
  readonly models: readonly {
    readonly id: string;
    readonly path: string;
    readonly bounds: { min: [number, number, number]; max: [number, number, number] };
  }[];
}

/**
 * The scene of a realistic render, from a plan: an order in JSON comes in, the block to be sent goes
 * out. It is a program of its own so that drawing the tiles does not stop the server.
 */
async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const order = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Order;
  const read = readPlan(order.plan);
  if (!read.ok) throw new Error(`plan: ${read.reason}`);
  const models = new Map(
    await Promise.all(
      order.models.map(
        async ({ id, path, bounds }) =>
          [id, { url: id, bounds, file: await readFile(path) }] as const,
      ),
    ),
  );
  const bundle = await sceneBundle(read.plan, SceneDoc.parse(order.scene), {
    camera: order.camera,
    width: order.width,
    height: order.height,
    ...(order.samples === undefined ? {} : { samples: order.samples }),
    photograph: (file) => readFile(join(order.surfaces, basename(file))),
    models,
  });
  const block = packBundle(bundle);
  await new Promise<void>((done, fail) =>
    process.stdout.write(block, (error) => (error ? fail(error) : done())),
  );
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
