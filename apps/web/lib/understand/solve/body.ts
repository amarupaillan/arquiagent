import { Id } from "@arquiagent/ops-schema";
import { Command, Hit, View } from "@arquiagent/plan-contract";
import { Finish, TargetKey } from "@arquiagent/scene-core";
import { z } from "zod";

/** Lo que manda la pantalla en `POST /api/planos/[id]/resolver`. */
export const SolveBody = z.strictObject({
  said: z.string().trim().min(1).max(2000),
  selected: z.array(Id).max(50).default([]),
  view: View,
  hit: Hit.optional(),
  /** Lo que tenía en pantalla (ver `viewOf`). */
  seen: z.string().max(100),
  mode: z.enum(["plano", "maqueta", "render"]),
  /** Recinto donde está parado. */
  space: z.string().max(200).optional(),
  /** Las terminaciones viven en el equipo: el servidor no las tiene. */
  finishes: z
    .record(TargetKey, Finish)
    .refine((all) => Object.keys(all).length <= 500)
    .default({}),
  /** Lo que ya se habló, lo más nuevo al final. */
  turns: z
    .array(z.strictObject({ said: z.string().max(500), answer: z.string().max(500) }))
    .max(6)
    .default([]),
  /** Se entendió, pero no se pudo: por qué, y qué se intentó. */
  why: z.string().max(500).optional(),
  tried: z.array(Command).max(6).optional(),
});
export type SolveBody = z.infer<typeof SolveBody>;
