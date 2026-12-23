import { tmpdir } from "node:os";
import type { Solid } from "@arquiagent/scene-core";
import {
  EngineError,
  labelGlb,
  measure,
  type Part,
  readParts,
  runSculta,
  ScriptRejected,
  survey,
  toSculta,
  verifyParts,
} from "@arquiagent/scene-core/engine";
import type { Equipment, Resolved } from "./resolve.ts";
import { type Room, type RoomBox, toLocal } from "./room.ts";
import { drawMark, drawTemplate, drawVolume, shellSolids } from "./solids.ts";
import { list, writeSpecial } from "./special.ts";

/** How far a special piece may go outside its box, mm. */
export const SPECIAL_SLACK_MM = 20;
/** …and how much of each side it has to fill. */
const SPECIAL_FILL = 0.5;
/** Its script is short: if it takes longer than this, something is wrong with it. */
const SPECIAL_TIMEOUT_MS = 15_000;
/** All the special pieces of a room together get this share of the time of the whole room. */
const SPECIAL_SHARE = 1 / 3;
const TIMEOUT_MS = 60_000;
const SPECIAL_TRIANGLES = 50_000;
/** First line of every script. */
const UNITS = 'units("mm")\n';

export interface Engine {
  readonly bin?: string;
  readonly timeoutMs?: number;
}

/** What goes in or out together: one wall, one piece of equipment. */
interface Group {
  readonly id: string;
  solids: readonly Solid[];
  /** Expression already in its place in the room. `solids` is then the box that stands for it. */
  special?: string;
  /** What it becomes if the engine cannot make it. null: nothing simpler is left. */
  plain: readonly Solid[] | null;
}

export interface Build {
  readonly glb: Uint8Array;
  readonly preview: Uint8Array | null;
  /** Pieces that could not be made as asked and are now plain, with the reason. */
  readonly simplified: ReadonlyMap<string, string>;
}

/**
 * Builds the whole room and checks every piece that comes back. A piece that fails becomes its box;
 * a wall that fails loses its openings, but it is there.
 */
export async function build(
  room: Room,
  resolved: Resolved,
  engine: Engine & { readonly preview: boolean; readonly k?: number },
): Promise<Build> {
  const k = engine.k ?? 1;
  const simplified = new Map<string, string>();
  const deadline = Date.now() + (engine.timeoutMs ?? TIMEOUT_MS) * SPECIAL_SHARE;
  const groups: Group[] = shellSolids(room).map((solid) => ({
    id: solid.id,
    solids: [solid],
    plain: withoutCuts(solid),
  }));
  for (const piece of resolved.equipment) {
    const plain = [drawVolume(piece.id, piece.box)];
    const group: Group = { id: `equipo/${piece.id}`, solids: drawTemplate(piece), plain };
    if (piece.special) {
      const { center, angle } = piece.box;
      const place = `rot${list([0, 0, angle])} | move${list([center.x, center.y, center.z])}`;
      const special = `${writeSpecial(piece.special, k)} | ${place}`;
      const reason = await tryAlone(special, piece, SPECIAL_SLACK_MM * k, engine, deadline);
      group.solids = plain;
      if (reason === null) group.special = special;
      else {
        group.plain = null;
        simplified.set(piece.id, reason);
      }
    }
    groups.push(group);
  }
  for (const mark of resolved.installations) {
    const solid = drawMark(room, mark);
    groups.push({ id: solid.id, solids: [solid], plain: null });
  }

  const simplify = (group: Group, reason: string): void => {
    if (group.plain === null) {
      throw new EngineError(`La pieza ${group.id} no se pudo construir ni como volumen simple.`, [
        group.id,
      ]);
    }
    group.solids = group.plain;
    group.plain = null;
    delete group.special;
    simplified.set(group.id.replace(/^equipo\//, ""), reason);
  };

  for (;;) {
    try {
      const glb = await run(groups, engine);
      const open = groups.filter((g) => g.solids[0]?.entity_type !== "ceiling");
      const preview = engine.preview
        ? (await runSculta(scriptOf(open).script, { ...limits(engine), out: "preview.png" })).out
        : null;
      return { glb, preview, simplified };
    } catch (error) {
      if (!(error instanceof EngineError)) throw error;
      const named = new Set(error.solids);
      let wrong = groups.filter((g) => g.solids.some((s) => named.has(s.id)));
      // The engine refuses a script without saying which piece it was: one by one, then.
      if (wrong.length === 0 && error instanceof ScriptRejected) {
        for (const group of groups) if (!(await works(group, engine))) wrong.push(group);
      }
      wrong = wrong.filter((g, i) => wrong.indexOf(g) === i);
      // It ran out of time, or broke, as a whole. The special pieces are what can weigh too much.
      if (wrong.length === 0) wrong = groups.filter((g) => g.special !== undefined);
      if (wrong.length === 0) throw error;
      for (const group of wrong) simplify(group, error.message);
    }
  }
}

/** Walls, floor and ceiling alone: says whether the scan can be built before paying for the AI. */
export async function checkShell(room: Room, engine: Engine): Promise<void> {
  const nothing: Resolved = { equipment: [], installations: [], openings: [], faults: [] };
  await build(room, nothing, { ...engine, preview: false });
}

const limits = ({ bin, timeoutMs }: Engine) => ({
  tempRoot: tmpdir(),
  ...(bin !== undefined && { bin }),
  ...(timeoutMs !== undefined && { timeoutMs }),
});

function withoutCuts(solid: Solid): Solid[] | null {
  if (solid.shape.kind !== "prism" || !solid.shape.cuts?.length) return null;
  return [{ ...solid, shape: { ...solid.shape, cuts: [] } }];
}

/**
 * Smallest first. Sculta 0.4.6 reuses the mesh of an earlier piece that looks like the new one, and
 * the error it allows grows with the bigger of the two: after a wall 4 m long, the thin side of a
 * sink comes back up to 0.5 mm wrong, a tenth of its thickness.
 */
function scriptOf(groups: readonly Group[]) {
  const usual = groups
    .flatMap((g) => (g.special === undefined ? g.solids : []))
    .sort((a, b) => sizeOf(a) - sizeOf(b));
  const drawn = toSculta(usual);
  // It goes through the pieces in the order of their names, where p10 comes before p2.
  const padded = (name: string) => `p${name.slice(1).padStart(6, "0")}`;
  const names = new Map([...drawn.names].map(([name, id]) => [padded(name), id]));
  const script = drawn.script.replace(/^p\d+(?= = )/gm, padded);
  const lines = groups.flatMap(({ special, solids: [box] }, i) => {
    if (special === undefined || !box) return [];
    const smaller = usual.filter((solid) => sizeOf(solid) < sizeOf(box)).length;
    const name = `${padded(`p${smaller}`)}s${i}`;
    names.set(name, box.id);
    return [`${name} = ${special}\n`];
  });
  return { script: script + lines.join(""), names, usual };
}

function sizeOf(solid: Solid): number {
  const { min, max } = measure(solid);
  return Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z);
}

async function run(groups: readonly Group[], engine: Engine): Promise<Uint8Array> {
  const { script, names, usual } = scriptOf(groups);
  const { out } = await runSculta(script, { ...limits(engine), out: "scene.glb" });
  const all = groups.flatMap((g) => g.solids);
  const glb = labelGlb(out, names, all);
  const special = new Set(
    groups.flatMap((g) => (g.special === undefined ? [] : g.solids)).map((s) => s.id),
  );
  const parts = readParts(glb);
  verifyParts(
    usual,
    parts.filter((p) => !special.has(p.name)),
  );
  // Special pieces were measured one by one before; here they only have to be there, and closed.
  for (const id of special) {
    const [part, ...more] = parts.filter((p) => p.name === id);
    if (!part || more.length > 0 || !survey(part).closed) {
      throw new EngineError(`La pieza ${id} no llegó bien.`, [id]);
    }
  }
  return glb;
}

async function works(group: Group, engine: Engine): Promise<boolean> {
  try {
    await run([group], engine);
    return true;
  } catch (error) {
    if (error instanceof EngineError) return false;
    throw error;
  }
}

/** null when it can be used, or what is wrong with it. */
async function tryAlone(
  special: string,
  { box }: Equipment,
  slack: number,
  engine: Engine,
  deadline: number,
): Promise<string | null> {
  const left = deadline - Date.now();
  if (left <= 0) return "se acabó el tiempo para las piezas especiales";
  try {
    const { out } = await runSculta(`${UNITS}s0 = ${special}\n`, {
      ...limits(engine),
      timeoutMs: Math.min(left, SPECIAL_TIMEOUT_MS),
      out: "piece.glb",
    });
    const [part, ...more] = readParts(out);
    if (!part || more.length > 0) return "no salió como una sola pieza";
    return compare(part, box, slack);
  } catch (error) {
    if (error instanceof EngineError) return error.message;
    throw error;
  }
}

/** A special piece against the box that was scanned. */
export function compare(part: Part, box: RoomBox, slack: number): string | null {
  if (part.indices.length / 3 > SPECIAL_TRIANGLES) return "tiene demasiado detalle";
  const { closed, volume } = survey(part);
  if (!closed || !(volume > 0)) return "no quedó cerrada";
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < part.positions.length; i += 3) {
    const [x = NaN, y = NaN, z = NaN] = part.positions.subarray(i, i + 3);
    const p = toLocal(box, { x, y: 0 - y, z });
    for (const [axis, value] of [p.x, p.y, p.z].entries()) {
      low[axis] = Math.min(low[axis] ?? value, value);
      high[axis] = Math.max(high[axis] ?? value, value);
    }
  }
  const sides = [
    { name: "ancho", from: -box.width / 2, size: box.width },
    { name: "fondo", from: -box.depth / 2, size: box.depth },
    { name: "alto", from: 0, size: box.height },
  ];
  for (const [axis, { name, from, size }] of sides.entries()) {
    const [a, b] = [low[axis] ?? NaN, high[axis] ?? NaN];
    const seen = `va de ${Math.round(a)} a ${Math.round(b)} y su bulto de ${Math.round(from)} a ${Math.round(from + size)} mm`;
    // Written so that a value that is not a number also counts as wrong.
    if (!(a >= from - slack && b <= from + size + slack)) return `se sale de su ${name}: ${seen}`;
    if (!(b - a >= size * SPECIAL_FILL)) return `no llena ni la mitad de su ${name}: ${seen}`;
  }
  return null;
}
