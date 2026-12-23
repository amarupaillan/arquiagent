import { Id } from "@arquiagent/ops-schema";
import { TargetKey } from "@arquiagent/scene-core";
import { z } from "zod";

import { ModelCommand } from "../reply.ts";

/**
 * Lo que contesta la IA cuando hay que buscar cómo resolver. No existe ninguna forma de pedir desde
 * aquí un render, publicar, aprobar ni mandar algo: lo que no está en el esquema no se puede hacer.
 */
const FinishStep = z.strictObject({
  kind: z.literal("finish"),
  target: TargetKey,
  material: Id,
  up_to_mm: z.number().finite().min(100).max(10_000).optional(),
});
const Step = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("plan"), command: ModelCommand }),
  FinishStep,
  z.strictObject({ kind: z.literal("clear"), target: TargetKey }),
]);
export type Step = z.infer<typeof Step>;

const Option = z.discriminatedUnion("kind", [
  ...Step.options,
  /** Una frase que la app ya entiende, como si él la dijera. */
  z.strictObject({ kind: z.literal("say"), say: z.string().trim().min(2).max(100) }),
]);

export const SolveReply = z.strictObject({
  steps: z.array(Step).max(6),
  question: z
    .strictObject({
      text: z.string().trim().min(1).max(240),
      options: z.array(Option).min(1).max(4),
    })
    .nullable(),
  /** En qué se diferencia de lo que pidió. null: es exactamente lo que pidió. */
  differs: z.string().trim().min(1).max(240).nullable(),
  confidence: z.number().min(0).max(1),
});
export type SolveReply = z.infer<typeof SolveReply>;

/** Un solo objeto: el adaptador guarda su validador compilado. */
export const SOLVE_JSON_SCHEMA: Record<string, unknown> = (() => {
  const copy: Record<string, unknown> = {
    ...z.toJSONSchema(SolveReply, { target: "draft-2020-12", unrepresentable: "any" }),
  };
  delete copy.$schema;
  return copy;
})();
