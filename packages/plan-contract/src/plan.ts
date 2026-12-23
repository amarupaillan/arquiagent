import {
  Ceiling,
  Dimension,
  Element,
  Equipment,
  Fact,
  FactKey,
  FloorLevel,
  Finish,
  FloorZone,
  Id,
  LIMITS,
  Luminaire,
  Note,
  Opening,
  ServicePoint,
  Soffit,
  Space,
  TargetKey,
  Underlay,
  Wall,
} from "@arquiagent/ops-schema";
import { z } from "zod";

// Viven en ops-schema porque `fact.set` los usa; el contrato del plano los sigue publicando.
export { Fact, FactKey };

/** Versión del contrato. Sube con cada cambio de forma (ver COORDINACION.md). */
export const PLAN_VERSION = 2 as const;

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
  /** Puntos de agua, desagüe, gas, electricidad y extracción. Solo está si hay alguno. */
  services: collection(ServicePoint).optional(),
  /** Zonas del piso a otra altura. Solo está si hay alguna. */
  floor_levels: collection(FloorLevel).optional(),
  facts: z.record(FactKey, Fact),
  /** Terminaciones elegidas. Falta si no hay ninguna: un plano sin ellas lo abre cualquier versión. */
  finishes: z.record(TargetKey, Finish).optional(),
  /** Zonas del piso con otra terminación. */
  zones: collection(FloorZone).optional(),
  /** Luces puestas por la persona. Falta si no hay ninguna: un plano sin ellas lo abre cualquier versión. */
  lights: collection(Luminaire).optional(),
  /** Último número usado por prefijo, para no reutilizar ids. */
  seq: z.record(z.string(), z.number().int().nonnegative()).optional(),
});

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

/** Todo plano de la versión 1 las trae, aunque estén vacías. */
const V1_PARTS = [
  "walls",
  "openings",
  "soffits",
  "equipment",
  "dimensions",
  "notes",
  "underlays",
] as const;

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
  const missing = upgraded ? V1_PARTS.find((part) => !Object.hasOwn(raw, part)) : undefined;
  if (missing) return { ok: false, reason: "invalid", detail: `falta ${missing}` };
  const parsed = PlanDoc.safeParse(upgraded ? { ...emptyPlan(), ...raw } : raw);
  if (parsed.success) return { ok: true, plan: parsed.data, upgraded };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    reason: "invalid",
    detail: `${issue?.path.join(".") ?? ""}: ${issue?.message ?? "forma inválida"}`,
  };
}
