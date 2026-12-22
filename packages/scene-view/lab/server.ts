/**
 * Laboratory of the 3D side: the viewer with the sample plans, only on this computer. It is not the
 * app: it has no login, no database and no real plans.
 *
 *   node packages/scene-view/lab/server.ts        http://127.0.0.1:3471
 *
 * There is no build step: Node takes the types out of each file as the browser asks for it.
 */
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { readPlan } from "@arquiagent/plan-contract";
import { type Phase, SceneDoc } from "@arquiagent/scene-core";
import { buildModel, EngineError } from "@arquiagent/scene-core/engine";
import { encodePng, renderStill } from "@arquiagent/scene-render";
import { planPhoto, type PlanPhotoOptions } from "@arquiagent/scene-render/plan";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "../../..");
const PORT = Number(process.env["PORT"] ?? 3471);

/** What each bare import of the browser is. Everything else is refused. */
const ROOTS: Readonly<Record<string, string>> = {
  "/pkg/": join(REPO, "packages"),
  "/zod/": await realpath(join(REPO, "packages/scene-core/node_modules/zod")),
  "/three/": join(REPO, "spikes/s4-sculta/viewer/node_modules/three/build"),
  "/lab/": HERE,
  "/apps/web/lib/understand/": join(REPO, "apps/web/lib/understand"),
};
const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".ts": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
};

const send = (
  res: ServerResponse,
  status: number,
  type: string,
  body: string | Uint8Array,
): void => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
};
const json = (res: ServerResponse, status: number, body: unknown): void =>
  send(res, status, "application/json; charset=utf-8", JSON.stringify(body));

async function file(path: string, res: ServerResponse): Promise<void> {
  const entry = Object.entries(ROOTS).find(([prefix]) => path.startsWith(prefix));
  const type = TYPES[extname(path)];
  if (entry === undefined || type === undefined) return json(res, 404, { error: "No existe." });
  const [prefix, root] = entry;
  const full = join(root, normalize(`/${path.slice(prefix.length)}`));
  if (!full.startsWith(root + sep)) return json(res, 404, { error: "No existe." });
  if (extname(full) === ".ts") {
    return send(res, 200, type, stripTypeScriptTypes(await readFile(full, "utf8")));
  }
  await stat(full);
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  createReadStream(full).pipe(res);
}

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > 5_000_000) throw new Error("Es demasiado grande.");
    parts.push(part as Buffer);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

/** The plan as a file for other programs, made and checked by Sculta. */
async function model(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const read = readPlan(((await body(req)) as { plan?: unknown }).plan);
  if (!read.ok) return json(res, 400, { error: `El plano no es válido (${read.detail}).` });
  const out = await mkdtemp(join(tmpdir(), "maqueta-"));
  try {
    const { glbPath } = await buildModel(read.plan, { outDir: out, formats: ["glb"] });
    send(res, 200, "model/gltf-binary", await readFile(glbPath));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

let photographing = false;

/** A draft photo of what the viewer shows, made by this computer's processor. */
async function photo(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const asked = (await body(req)) as {
    plan?: unknown;
    scene?: unknown;
    phase?: Phase;
    camera: PlanPhotoOptions["camera"];
    seconds?: number;
  };
  const read = readPlan(asked.plan);
  if (!read.ok) return json(res, 400, { error: `El plano no es válido (${read.detail}).` });
  const scene = SceneDoc.safeParse(asked.scene);
  if (!scene.success) return json(res, 400, { error: "Las terminaciones no se entienden." });
  // Each one takes all the processor: two at a time would only make both late.
  if (photographing) return json(res, 409, { error: "Ya se está sacando una foto." });
  photographing = true;
  const stop = new AbortController();
  res.once("close", () => stop.abort());
  try {
    const { rgba, width, height } = await renderStill(
      planPhoto(read.plan, scene.data, { camera: asked.camera, phase: asked.phase ?? "design" }),
      {
        width: 1280,
        height: 800,
        seconds: Math.min(120, Math.max(5, asked.seconds ?? 45)),
        exposure_ev: 0.7,
        signal: stop.signal,
      },
    );
    send(res, 200, "image/png", encodePng(width, height, rgba));
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    photographing = false;
  }
}

/** An address that cannot be read is one that does not exist. */
function pathOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url, "http://lab").pathname);
  } catch {
    return "/no-existe";
  }
}

const server = createServer((req, res) => {
  const mine = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "");
  const answer = async (): Promise<void> => {
    const path = pathOf(req.url ?? "/");
    if (!mine) return json(res, 403, { error: "Solo en este computador." });
    if (req.method === "POST" && path === "/api/model") return model(req, res);
    if (req.method === "POST" && path === "/api/photo") return photo(req, res);
    if (req.method !== "GET") return json(res, 405, { error: "No se puede." });
    return file(path === "/" ? "/lab/index.html" : path, res);
  };
  answer().catch((error: unknown) => {
    if (error instanceof EngineError) return json(res, 422, { error: error.message });
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return json(res, 404, { error: "No existe." });
    console.error(error);
    json(res, 500, { error: "Algo falló en el laboratorio." });
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`Laboratorio 3D: http://127.0.0.1:${PORT}`));
