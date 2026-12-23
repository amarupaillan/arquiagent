import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { boundsOf } from "../component/shape.ts";
import type { Shape, Solid, SolidWarning, Vec2 } from "../types.ts";
import { EngineError, ScriptRejected, UnsupportedSolid, show } from "./errors.ts";
import { labelGlb, parseGlb, readParts } from "./glb.ts";
import { locateSculta, runSculta } from "./run.ts";
import { type ScultaScript, toSculta } from "./sculta.ts";
import { type SolidReport, verifyParts } from "./verify.ts";

export const FORMATS = ["glb", "png", "obj", "stl", "step", "usdz"] as const;
export type Format = (typeof FORMATS)[number];

/** Asked for by the contract, but Sculta 0.4.6 does not write them. */
const NOT_GIVEN: readonly Format[] = ["usdz"];

export interface BuildOptions {
  readonly outDir: string;
  /** `glb` is always made. By default, that and the preview. */
  readonly formats?: readonly Format[];
  readonly bin?: string;
  /** For each run of the engine. */
  readonly timeoutMs?: number;
}

export interface ModelReport {
  readonly engine: string;
  readonly elapsed_ms: number;
  readonly solids: readonly SolidReport[];
  /** Pieces drawn as a plain box because the engine could not make them as asked. */
  readonly fallbacks: readonly { readonly id: string; readonly reason: string }[];
  /** Formats that were asked for and the engine does not have. */
  readonly unavailable: readonly Format[];
  readonly files: readonly string[];
  /** What the plan left unsaid, when the model comes from a plan. */
  readonly warnings: readonly SolidWarning[];
}

export interface BuiltModel {
  readonly glbPath: string;
  readonly previewPath: string | null;
  readonly report: ModelReport;
}

/** Runs allowed to find which pieces are at fault. A real kitchen has none or a couple. */
const MAX_RUNS = 200;

export async function buildModelFromSolids(
  solids: readonly Solid[],
  options: BuildOptions,
  warnings: readonly SolidWarning[] = [],
): Promise<BuiltModel> {
  const start = performance.now();
  if (solids.length === 0) throw new EngineError("El plano no tiene nada que construir en 3D.");
  const bin = options.bin ?? locateSculta();
  const run = async (script: string, out: string) =>
    (
      await runSculta(script, {
        bin,
        out,
        ...(options.timeoutMs && { timeoutMs: options.timeoutMs }),
      })
    ).out;

  const { glb, made, script, fallbacks } = await makeGlb(solids, (s) => run(s, "scene.glb"));
  const labelled = labelGlb(glb, script.names, made);
  const reports = verifyParts(made, readParts(labelled));

  const wanted = new Set<Format>(options.formats ?? ["glb", "png"]);
  const extra = [...wanted].filter((f) => f !== "glb" && !NOT_GIVEN.includes(f));
  const files = new Map<string, Uint8Array>([["model.glb", labelled]]);
  const triangles = reports.reduce((sum, r) => sum + r.triangles, 0);
  const others = await Promise.all(
    extra.map(async (format): Promise<[string, Uint8Array]> => {
      if (format === "png") return ["preview.png", await run(withoutCeilings(made), "preview.png")];
      const bytes = await run(script.script, `scene.${format}`);
      return [`model.${format}`, checkExport(format, bytes, script, triangles)];
    }),
  );
  for (const [name, bytes] of others) files.set(name, bytes);

  // Only now, with everything checked, does anything reach the folder.
  await mkdir(options.outDir, { recursive: true });
  for (const [name, bytes] of files) {
    const path = join(options.outDir, name);
    await writeFile(`${path}.tmp`, bytes);
    await rename(`${path}.tmp`, path);
  }
  return {
    glbPath: join(options.outDir, "model.glb"),
    previewPath: files.has("preview.png") ? join(options.outDir, "preview.png") : null,
    report: {
      engine: engineOf(glb),
      elapsed_ms: Math.round(performance.now() - start),
      solids: reports,
      fallbacks,
      unavailable: [...wanted].filter((f) => NOT_GIVEN.includes(f)),
      files: [...files.keys()],
      warnings,
    },
  };
}

type Evaluate = (script: string) => Promise<Uint8Array>;

/** All pieces in one run. If the engine refuses, finds the ones at fault and simplifies only them. */
async function makeGlb(solids: readonly Solid[], evaluate: Evaluate) {
  const made = [...solids];
  const reasons = new Map<string, string>();
  const simplify = (index: number, reason: string): void => {
    const original = solids[index];
    const current = made[index];
    if (!original || !current) return;
    const options = simpler(original.shape).map((shape) => ({ ...original, shape }));
    const tried = options.findIndex(
      (o) => JSON.stringify(o.shape) === JSON.stringify(current.shape),
    );
    const next = options.slice(tried + 1).find(canBeWritten);
    if (!next) {
      throw new EngineError(
        `La pieza ${show(original.id)} no se pudo construir ni como caja simple. ${reason}`,
        [original.id],
      );
    }
    made[index] = next;
    if (!reasons.has(original.id)) reasons.set(original.id, reason);
  };
  for (const [i, solid] of solids.entries()) {
    try {
      toSculta([solid]);
    } catch (error) {
      if (!(error instanceof UnsupportedSolid)) throw error;
      simplify(i, error.message);
    }
  }

  let runs = 0;
  const refusal = async (indices: readonly number[]): Promise<ScriptRejected | null> => {
    if (++runs > MAX_RUNS)
      throw new EngineError("El motor 3D rechazó demasiadas piezas del plano.");
    try {
      await evaluate(toSculta(indices.flatMap((i) => made[i] ?? [])).script);
      return null;
    } catch (error) {
      if (error instanceof ScriptRejected) return error;
      throw error;
    }
  };
  const culprits = async (indices: readonly number[]): Promise<[number, string][]> => {
    const no = await refusal(indices);
    if (!no) return [];
    const [only] = indices;
    if (indices.length === 1 && only !== undefined) return [[only, no.message]];
    const half = Math.ceil(indices.length / 2);
    return [...(await culprits(indices.slice(0, half))), ...(await culprits(indices.slice(half)))];
  };

  for (;;) {
    const script = toSculta(made);
    try {
      const glb = await evaluate(script.script);
      const fallbacks = [...reasons].map(([id, reason]) => ({ id, reason }));
      return { glb, made, script, fallbacks };
    } catch (error) {
      if (!(error instanceof ScriptRejected)) throw error;
      const found = await culprits([...made.keys()]);
      if (found.length === 0) throw error;
      for (const [i, reason] of found) simplify(i, reason);
    }
  }
}

function canBeWritten(solid: Solid): boolean {
  try {
    toSculta([solid]);
    return true;
  } catch {
    return false;
  }
}

/** Plainer versions of a shape, closest first. The last one is the box around it. */
function simpler(shape: Shape): Shape[] {
  const flat = (footprint: readonly Vec2[], z0: number, z1: number): Shape => ({
    kind: "prism",
    footprint,
    edge_faces: footprint.map(() => "side"),
    z0,
    z1,
  });
  const around = (points: readonly Vec2[], z0: number, z1: number): Shape => {
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const box = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    return flat(box, z0, z1);
  };
  if (shape.kind === "group") {
    const { x, y, z } = boundsOf([shape]);
    return [
      around(
        [
          { x: x[0], y: y[0] },
          { x: x[1], y: y[1] },
        ],
        z[0],
        z[1],
      ),
    ];
  }
  if (shape.kind === "prism") {
    const under = Math.min(...(shape.bottom?.points.map((p) => p.h) ?? [shape.z0]));
    const z0 = Math.max(under, shape.z0);
    const top = Math.max(...(shape.top?.points.map((p) => p.h) ?? [shape.z1]));
    const z1 = Math.min(top, shape.z1);
    return [flat(shape.footprint, z0, z1), around(shape.footprint, z0, z1)];
  }
  if (shape.kind === "tube") {
    const r = Math.max(shape.r0, shape.r1);
    const ends = [shape.from, shape.to];
    const points = ends.flatMap((p) => [
      { x: p.x - r, y: p.y - r },
      { x: p.x + r, y: p.y + r },
    ]);
    const zs = ends.map((p) => p.z);
    return [around(points, Math.min(...zs) - r, Math.max(...zs) + r)];
  }
  const { section, from, to } = shape;
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
  const [s, z] = [section.map((p) => p.s), section.map((p) => p.z)];
  const [s0, s1] = [Math.min(...s), Math.max(...s)];
  const side = (p: Vec2, k: number) => ({ x: p.x - dy * k, y: p.y + dx * k });
  const footprint = [side(from, s0), side(to, s0), side(to, s1), side(from, s1)];
  const z0 = Math.min(from.z, to.z) + Math.min(...z);
  const z1 = Math.max(from.z, to.z) + Math.max(...z);
  return [flat(footprint, z0, z1), around(footprint, z0, z1)];
}

/** The preview looks from above: with the ceilings on, it would show nothing else. */
function withoutCeilings(solids: readonly Solid[]): string {
  const open = solids.filter((s) => s.entity_type !== "ceiling");
  return toSculta(open.length > 0 ? open : solids).script;
}

/** Same distrust as with the GLB: an export with only the last piece has been seen before. */
function checkExport(
  format: Format,
  bytes: Uint8Array,
  { names }: ScultaScript,
  triangles: number,
): Uint8Array {
  const incomplete = () =>
    new EngineError(`El archivo ${format.toUpperCase()} salió incompleto y no se guardó.`);
  if (format === "stl") {
    const count =
      bytes.byteLength < 84
        ? 0
        : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
    if (count !== triangles || bytes.byteLength !== 84 + count * 50) throw incomplete();
    return bytes;
  }
  const text = new TextDecoder().decode(bytes);
  if (format === "step") {
    if ((text.match(/MANIFOLD_SOLID_BREP\s*\(/g) ?? []).length < names.size) throw incomplete();
    return bytes;
  }
  const missing = new Set(names.keys());
  const renamed = text.replace(/^([og]) (p\d+)[ \t]*$/gm, (line, kind: string, part: string) => {
    const id = names.get(part);
    if (id === undefined) return line;
    missing.delete(part);
    // eslint-disable-next-line no-control-regex
    return `${kind} ${id.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, "_")}`;
  });
  if (missing.size > 0) throw incomplete();
  return new TextEncoder().encode(renamed);
}

function engineOf(glb: Uint8Array): string {
  const extras = parseGlb(glb).json.asset.extras as { sculta_version?: unknown } | undefined;
  return `sculta ${typeof extras?.sculta_version === "string" ? extras.sculta_version : "?"}`;
}
