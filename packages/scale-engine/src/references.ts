import { type Point3, ScaleReference } from "@arquiagent/scan-contract";
import { ScaleError } from "./errors.ts";

/**
 * How many standard deviations two numbers may be apart and still count as the same one.
 * With 3, two honest measures raise a false alarm about 3 times in 1,000. With 2 it would be 1 in
 * 20, and the person would learn to ignore the question.
 */
export const MAX_SIGMAS = 3;

/** Past this, three standard deviations include a length of zero: it measures nothing. */
export const MAX_REL_ERROR = 1 / MAX_SIGMAS;

/** In scan units. Closer than this, two points are the same one; the contract uses the same number. */
export const SAME_POINT = 1e-6;

/** One reference, seen as a scale. */
export interface Weighed {
  reference: ScaleReference;
  mm_per_unit: number;
  /** Real size and scan together, one standard deviation, as a fraction. */
  rel_error: number;
  /** What each side puts in. */
  rel_real: number;
  rel_scan: number;
}

const distance = (a: Point3, b: Point3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** Between the same two points, from either end: they share the error of marking them. */
export function sameEnds(one: Weighed, other: Weighed): boolean {
  const near = (p: Point3, q: Point3) => distance(p, q) <= SAME_POINT;
  const [{ a, b }, { a: c, b: d }] = [one.reference, other.reference];
  return (near(a, c) && near(b, d)) || (near(a, d) && near(b, c));
}

export function weigh(reference: ScaleReference): Weighed {
  const { a, b, real_mm, real_error_mm, scan_error } = reference;
  const scanned = distance(a, b);
  const rel_real = real_error_mm / real_mm;
  const rel_scan = scan_error / scanned;
  return {
    reference,
    mm_per_unit: real_mm / scanned,
    rel_error: Math.hypot(rel_real, rel_scan),
    rel_real,
    rel_scan,
  };
}

/** The most certain first. The id breaks ties, so the order they arrive in changes nothing. */
export const byCertainty = (a: Weighed, b: Weighed): number =>
  a.rel_error - b.rel_error || (a.reference.id < b.reference.id ? -1 : 1);

/** Checks every reference, also the ones not in use, and returns copies. */
export function readReferences(references: readonly ScaleReference[]): ScaleReference[] {
  const seen = new Set<string>();
  return references.map((raw) => {
    const read = ScaleReference.safeParse(raw);
    if (!read.success) {
      const same = raw?.a && raw.b && distance(raw.a, raw.b) <= SAME_POINT;
      throw new ScaleError(
        same ? "ZERO_DISTANCE" : "INVALID_REFERENCE",
        read.error.issues.map(({ path, message }) => `${path.join(".")} ${message}`).join("; "),
        typeof raw?.id === "string" ? [raw.id] : [],
      );
    }
    const { id } = read.data;
    if (seen.has(id)) throw new ScaleError("REPEATED_ID", id, [id]);
    seen.add(id);
    return read.data;
  });
}
