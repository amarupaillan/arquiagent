import type { Solid, Vec3 } from "../types.ts";
import { EngineError, show } from "./errors.ts";
import type { Part } from "./glb.ts";
import { type Measure, measure } from "./measure.ts";

export interface SolidReport {
  readonly id: string;
  readonly entity: string;
  /** mm³, as it came back and as it should be. */
  readonly volume: number;
  readonly expected_volume: number;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly triangles: number;
}

const TOLERANCE_MM = 1;
const VOLUME_TOLERANCE = 0.001;

/**
 * The engine has lost pieces without a word before, so nothing it gives is taken on trust. Throws
 * naming every piece that is missing, repeated, open, or not where or as big as it was asked for.
 */
export function verifyParts(solids: readonly Solid[], parts: readonly Part[]): SolidReport[] {
  const problems: { id: string; what: string }[] = [];
  const reports: SolidReport[] = [];
  const byName = new Map<string, Part[]>();
  for (const part of parts) byName.set(part.name, [...(byName.get(part.name) ?? []), part]);

  for (const solid of solids) {
    const [part, ...copies] = byName.get(solid.id) ?? [];
    byName.delete(solid.id);
    const problem = (what: string) => problems.push({ id: solid.id, what });
    if (!part) {
      problem("falta");
      continue;
    }
    if (copies.length > 0) problem("está repetida");
    const asked = measure(solid);
    const got = survey(part);
    if (!got.closed) problem("quedó abierta");
    const difference = Math.abs(got.volume - asked.volume);
    // The file keeps 24 bits per coordinate: far from the origin a thin piece loses some volume.
    const rounding = got.surface * got.reach * 2 ** -23;
    // Written so that a value that is not a number also counts as wrong.
    if (!(difference <= asked.volume * VOLUME_TOLERANCE + rounding)) problem("cambió de volumen");
    if (!near(got.min, asked.min) || !near(got.max, asked.max)) {
      problem("quedó con otro tamaño o en otro lugar");
    } else if (!near(got.centroid, asked.centroid)) {
      problem("quedó con otra forma, quizás espejada");
    }
    reports.push({
      id: solid.id,
      entity: solid.entity,
      volume: got.volume,
      expected_volume: asked.volume,
      min: got.min,
      max: got.max,
      triangles: part.indices.length / 3,
    });
  }
  for (const id of byName.keys()) problems.push({ id, what: "sobra" });

  if (problems.length > 0) {
    const list = problems.slice(0, 10).map((p) => `${show(p.id)} ${p.what}`);
    if (problems.length > 10) list.push(`y ${problems.length - 10} más`);
    throw new EngineError(`La maqueta no salió igual al plano: ${list.join("; ")}.`, [
      ...new Set(problems.map((p) => p.id)),
    ]);
  }
  return reports;
}

const near = (a: Vec3, b: Vec3): boolean =>
  Math.abs(a.x - b.x) <= TOLERANCE_MM &&
  Math.abs(a.y - b.y) <= TOLERANCE_MM &&
  Math.abs(a.z - b.z) <= TOLERANCE_MM;

export interface Survey extends Measure {
  readonly closed: boolean;
  readonly surface: number;
  readonly reach: number;
}

/** What a piece that came back really measures. */
export function survey({ positions, indices }: Part): Survey {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let reach = 0;
  for (const [i, v] of positions.entries()) {
    const k = i % 3;
    min[k] = Math.min(min[k] ?? v, v);
    max[k] = Math.max(max[k] ?? v, v);
    reach = Math.max(reach, Math.abs(v));
  }
  // Measured from the middle of the piece, not from the origin, which may be far away.
  const middle = min.map((v, k) => (v + (max[k] ?? v)) / 2);
  const corner = (i: number) =>
    [0, 1, 2].map((k) => (positions[(indices[i] ?? 0) * 3 + k] ?? NaN) - (middle[k] ?? 0));

  const welded = new Map<string, number>();
  const edges = new Map<string, number>();
  let volume = 0;
  let surface = 0;
  const moment = [0, 0, 0];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = [corner(i), corner(i + 1), corner(i + 2)] as const;
    const [[ax = 0, ay = 0, az = 0], [bx = 0, by = 0, bz = 0], [cx = 0, cy = 0, cz = 0]] = triangle;
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const v = (ax * nx + ay * ny + az * nz) / 6;
    volume += v;
    surface += Math.hypot(nx, ny, nz) / 2;
    for (const k of [0, 1, 2]) {
      const sum = triangle.reduce((t, p) => t + (p[k] ?? 0), 0);
      moment[k] = (moment[k] ?? 0) + (v * sum) / 4;
    }
    const ids = triangle.map((p) => {
      const key = p.join();
      const id = welded.get(key) ?? welded.size;
      welded.set(key, id);
      return id;
    });
    if (new Set(ids).size < 3) continue;
    for (const [k, from] of ids.entries()) {
      const to = ids[(k + 1) % 3] ?? 0;
      // Each side must be walked once each way: +1 one way, -1 the other.
      const key = from < to ? `${from},${to}` : `${to},${from}`;
      edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
    }
  }
  const vec = (v: readonly number[]): Vec3 => ({ x: v[0] ?? NaN, y: v[1] ?? NaN, z: v[2] ?? NaN });
  return {
    closed: edges.size > 0 && [...edges.values()].every((n) => n === 0),
    volume,
    surface,
    reach,
    centroid: vec(middle.map((m, k) => m + (moment[k] ?? 0) / volume)),
    min: vec(min),
    max: vec(max),
  };
}
