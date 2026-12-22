import {
  Ceiling,
  Dimension,
  Element,
  Equipment,
  Id,
  LIMITS,
  Note,
  Opening,
  Soffit,
  Space,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";
import { z } from "zod";

/** Versión del contrato. Sube con cada cambio de forma (ver COORDINACION.md). */
export const PLAN_VERSION = 2 as const;

/** De dónde salió un dato y cuánto se le puede creer. */
export const Fact = z.strictObject({
  source: z.enum(["sketch", "survey", "pen", "voice", "typed", "catalog", "import", "default"]),
  /** `verified`: medido o confirmado. `read`: leído. `assumed`: supuesto; se muestra con ≈. */
  sure: z.enum(["verified", "read", "assumed"]),
  /** Error típico en mm: 2 con láser, 5 con huincha. */
  error_mm: z.number().finite().min(0).max(1000).optional(),
  /** Mensaje, trazo, ficha o levantamiento del que viene. */
  ref: z.string().min(1).max(200).optional(),
});

/** `<id>.<campo>` de una entidad, o `level.<campo>`. */
export const FactKey = z
  .string()
  .max(140)
  .regex(/^[^.\s]+\.[a-z_]+(\.[a-z_]+)*$/, "se espera <id>.<campo>");

export const Level = z.strictObject({
  /** Altura general del cielo, para lo que no cubre ningún `Ceiling`. Sin dato es una pregunta pendiente. */
  ceiling_h: z
    .number()
    .finite()
    .min(LIMITS.ceilingHeightMm.min)
    .max(LIMITS.ceilingHeightMm.max)
    .optional(),
});

const collection = <T extends z.ZodType<{ id: string }>>(entity: T) =>
  z.record(Id, entity).superRefine((items, ctx) => {
    for (const [key, item] of Object.entries(items)) {
      if ((item as { id: string }).id !== key) {
        ctx.addIssue({ code: "custom", path: [key, "id"], message: "el id no calza con su clave" });
      }
    }
  });

/**
 * El plano, versión 2: la única fuente de verdad del 2D y del 3D. Milímetros y grados; x hacia la
 * derecha, y hacia ABAJO, z hacia arriba desde el piso terminado. Los ids no cambian nunca: una
 * pieza que se mueve, crece o cambia de muro conserva el suyo, y uno borrado no se reutiliza.
 */
export const PlanDoc = z.strictObject({
  version: z.literal(PLAN_VERSION),
  level: Level,
  walls: collection(Wall),
  openings: collection(Opening),
  spaces: collection(Space),
  ceilings: collection(Ceiling),
  soffits: collection(Soffit),
  equipment: collection(Equipment),
  elements: collection(Element),
  dimensions: collection(Dimension),
  notes: collection(Note),
  underlays: collection(Underlay),
  facts: z.record(FactKey, Fact),
  /** Último número usado por prefijo, para no reutilizar ids. */
  seq: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

export type Fact = z.infer<typeof Fact>;
export type Level = z.infer<typeof Level>;
export type PlanDoc = z.infer<typeof PlanDoc>;

export const emptyPlan = (): PlanDoc => ({
  version: PLAN_VERSION,
  level: {},
  walls: {},
  openings: {},
  spaces: {},
  ceilings: {},
  soffits: {},
  equipment: {},
  elements: {},
  dimensions: {},
  notes: {},
  underlays: {},
  facts: {},
});

export type ReadPlan =
  | { ok: true; plan: PlanDoc; upgraded: boolean }
  /** No se entiende: hay que avisar y no dejar editar. Nunca mostrarlo como un plano vacío. */
  | { ok: false; reason: "newer" | "invalid"; detail: string };

/**
 * Lee un plano guardado, de la versión 1 (sin `version`) o la 2. La subida de versión solo agrega
 * colecciones vacías: no inventa alturas ni recintos.
 */
export function readPlan(raw: unknown): ReadPlan {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "invalid", detail: "no es un objeto" };
  }
  const version = (raw as { version?: unknown }).version;
  if (typeof version === "number" && version > PLAN_VERSION) {
    return { ok: false, reason: "newer", detail: `versión ${version}` };
  }
  const upgraded = version === undefined;
  const parsed = PlanDoc.safeParse(upgraded ? { ...emptyPlan(), ...raw } : raw);
  if (parsed.success) return { ok: true, plan: parsed.data, upgraded };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    reason: "invalid",
    detail: `${issue?.path.join(".") ?? ""}: ${issue?.message ?? "forma inválida"}`,
  };
}
