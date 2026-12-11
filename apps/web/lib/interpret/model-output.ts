import { Op } from "@arquiagent/ops-schema";
import { z } from "zod";

/**
 * Salida del modelo mini (PLAN.md A5, paso 4). Las operaciones usan el esquema
 * de `ops-schema`; cualquier cosa fuera de ese contrato se rechaza.
 */
export const ModelOutput = z.object({
  ops: z.array(Op).max(20),
  confidence: z.number().min(0).max(1),
  question: z
    .object({
      text: z.string().min(1).max(300),
      options: z
        .array(
          z.object({
            label: z.string().min(1).max(80),
            ops: z.array(Op).max(20),
          }),
        )
        .min(2)
        .max(4),
    })
    .optional(),
  reading: z.string().max(300).optional(),
});

export type ModelOutput = z.infer<typeof ModelOutput>;

export const TOOL_NAME = "propose_interpretation";

/** JSON Schema que se envía al proveedor como `input_schema` de la herramienta. */
export function modelOutputJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(ModelOutput, { io: "input", unrepresentable: "any" }) as Record<
    string,
    unknown
  >;
  delete schema.$schema;
  return schema;
}
