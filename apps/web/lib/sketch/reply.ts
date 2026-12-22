import { Op } from "@arquiagent/ops-schema";
import { z } from "zod";

/**
 * Lo que devuelve la IA al leer un croquis o una corrección. Solo propone: las operaciones las
 * valida y aplica `plan-core`, y cada medida se comprueba con cálculo (CONTEXT.md, reglas 1 y 3).
 */

const id = z.string().min(1).max(64);

export const MeasureTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("room_side"), wall_id: id }),
  z.object({ kind: z.literal("between_walls"), wall_a: id, wall_b: id }),
  z.object({ kind: z.literal("outside_walls"), wall_a: id, wall_b: id }),
  z.object({ kind: z.literal("wall_length"), wall_id: id }),
  z.object({ kind: z.literal("wall_thickness"), wall_id: id }),
  z.object({ kind: z.literal("opening_width"), opening_id: id }),
  z.object({ kind: z.literal("opening_from_wall"), opening_id: id, wall_id: id }),
  z.object({ kind: z.literal("openings_gap"), opening_a: id, opening_b: id }),
  // `equipment_id` también puede ser un pilar, un ducto o una cenefa.
  z.object({ kind: z.literal("equipment_size"), equipment_id: id }),
  z.object({ kind: z.literal("equipment_from_wall"), equipment_id: id, wall_id: id }),
  z.object({ kind: z.literal("moved"), id }),
  z.object({ kind: z.literal("other") }),
]);

export const MeasurementSchema = z.object({
  /** Tal como está escrito en el croquis. */
  text: z.string().min(1).max(60),
  /** Valor leído en milímetros; null si no se puede leer. */
  mm: z.number().finite().positive().max(1_000_000).nullable(),
  /** Qué mide, en palabras simples. */
  what: z.string().min(1).max(160),
  /** false: la letra deja dudas. */
  sure: z.boolean(),
  /** false: el número no calza con los demás y por eso se pregunta. */
  fits: z.boolean(),
  /** true: está tachado en el croquis; ya no vale. */
  crossed: z.boolean().optional(),
  target: MeasureTargetSchema,
});

export const QuestionSchema = z.object({
  text: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(80)).max(4),
});

export const SketchReplySchema = z.object({
  understood: z.string().min(1).max(900),
  ops: z.array(Op).max(250),
  measurements: z.array(MeasurementSchema).max(80),
  assumptions: z.array(z.string().min(1).max(200)).max(12),
  questions: z.array(QuestionSchema).max(4),
  lessons: z.array(z.string().min(1).max(240)).max(3),
});

export type Measurement = z.infer<typeof MeasurementSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type SketchReply = z.infer<typeof SketchReplySchema>;

/** JSON Schema de la respuesta. Un solo objeto: el adaptador guarda su validador compilado. */
export const SKETCH_REPLY_JSON_SCHEMA = withoutDialect(
  z.toJSONSchema(SketchReplySchema, { target: "draft-2020-12", unrepresentable: "any" }),
);

export function withoutDialect(schema: object): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...schema };
  delete copy.$schema;
  return copy;
}
