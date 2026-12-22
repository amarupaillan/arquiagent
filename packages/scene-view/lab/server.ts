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
import { buildModel, EngineError } from "@arquiagent/scene-core/engine";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "../../..");
const PORT = Number(process.env["PORT"] ?? 3471);

/** What each bare import of the browser is. Everything else is refused. */
const ROOTS: Readonly<Record<string, string>> = {
  "/pkg/": join(REPO, "packages"),
  "/zod/": await realpath(join(REPO, "packages/scene-core/node_modules/zod")),
  "/three/": join(REPO, "spikes/s4-sculta/viewer/node_modules/three/build"),
  "/lab/": HERE,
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
  const full = normalize(join(root, path.slice(prefix.length)));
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

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://lab").pathname);
  const mine = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "");
  const answer = async (): Promise<void> => {
    if (!mine) return json(res, 403, { error: "Solo en este computador." });
    if (req.method === "POST" && path === "/api/model") return model(req, res);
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
