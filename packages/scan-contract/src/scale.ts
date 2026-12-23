import { z } from "zod";
import { Point3 } from "./geometry.ts";

/** Where a known size comes from, from the most to the least reliable. */
export const REFERENCE_KINDS = [
  /** The person measured it now. */
  "laser",
  "tape",
  /** The phone's depth sensor. Optional, later. */
  "lidar",
  /** The person already knew it: "el mesón mide 2,40". */
  "known",
  /** Label read, model confirmed and the maker's sheet found. */
  "spec_sheet",
  /** Printed sheet with a marker on the floor. */
  "marker_sheet",
  /** A usual size (a door, a generic oven). Provisional, never mixed with the ones above. */
  "typical",
  /** Only confirms: it never gives the scale. */
  "ceiling",
] as const;
export const ReferenceKind = z.enum(REFERENCE_KINDS);
export type ReferenceKind = z.infer<typeof ReferenceKind>;

const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);

/** Two points of the scan whose real distance somebody knows. */
export const ScaleReference = z
  .strictObject({
    id: Id,
    kind: ReferenceKind,
    /** How the app names it when it speaks: "el horno", "el mesón". */
    label: z.string().trim().min(1).max(80),
    /** Wall, opening or box of the geometry that it belongs to. */
    target: Id.optional(),
    a: Point3,
    b: Point3,
    real_mm: z.number().finite().min(10).max(100_000),
    /** One standard deviation of the real size. */
    real_error_mm: z.number().finite().positive().max(1_000),
    /** One standard deviation of the scanned distance between `a` and `b`, in scan units. */
    scan_error: z.number().finite().positive().max(1e3),
    /** A maker's sheet needs its source (CONTEXT.md, rule 2). */
    source: z.strictObject({ url: z.url().max(500).optional(), photo: Id.optional() }).optional(),
    /** proposed: the app suggests it. active: in use. rejected: the person said no. */
    status: z.enum(["proposed", "active", "rejected"]),
  })
  .refine(
    ({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > 1e-6,
    "los dos puntos son el mismo",
  )
  .refine(
    ({ kind, source }) => kind !== "spec_sheet" || source?.url !== undefined,
    "una ficha necesita su fuente",
  );
export type ScaleReference = z.infer<typeof ScaleReference>;
