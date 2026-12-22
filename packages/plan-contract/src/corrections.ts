import { Id, Op } from "@arquiagent/ops-schema";
import { z } from "zod";

import { Command } from "./commands.ts";

/**
 * Registro de correcciones: qué pidió la persona, qué entendió el agente y cómo terminó. También se
 * anota lo que se aceptó sin tocar. Lo usan el plano y el 3D: `scene_ops` y `scene_command` los
 * define y valida `scene-core`.
 */
const SceneItem = z.record(z.string(), z.unknown());
const text = (max: number) => z.string().max(max);

export const Correction = z.strictObject({
  id: z.uuid(),
  org_id: z.uuid(),
  project_id: z.uuid(),
  user_id: z.uuid(),
  /** App de la que viene, para compartir la base con Levanta. */
  app: z.enum(["arquiagent", "levanta"]),
  at: z.iso.datetime({ offset: true }),
  surface: z.enum(["sketch", "plan", "section", "scene", "texture", "render"]),
  asked: z.strictObject({
    transcript: text(2000).optional(),
    stroke_ids: z.array(Id).max(200),
    selected: z
      .array(z.strictObject({ id: Id, type: text(40), label: text(120).optional() }))
      .max(50),
    /** Lo que se leyó de la letra o del símbolo dibujado. */
    pen_reading: text(500).optional(),
  }),
  context: z.strictObject({
    revision_id: z.uuid().nullable(),
    space_use: text(40).optional(),
    entity_types: z.array(text(40)).max(20),
  }),
  agent: z.strictObject({
    model: text(80),
    skills: z.array(text(80)).max(20),
    similar_ids: z.array(z.uuid()).max(10),
    understood: text(1000),
    command: z.union([Command, SceneItem]).optional(),
    ops: z.array(Op).max(250),
    scene_ops: z.array(SceneItem).max(250).optional(),
  }),
  cost: z
    .strictObject({
      input_tokens: z.number().int().nonnegative(),
      output_tokens: z.number().int().nonnegative(),
      ms: z.number().int().nonnegative(),
    })
    .optional(),
  outcome: z.enum(["pending", "accepted", "corrected", "undone", "answered", "abandoned"]),
  wrong: z
    .enum([
      "piece",
      "direction",
      "distance",
      "unit",
      "reading",
      "symbol",
      "vocabulary",
      "geometry",
      "asked_too_much",
      "should_have_asked",
    ])
    .optional(),
  final: z
    .strictObject({
      command: z.union([Command, SceneItem]).optional(),
      ops: z.array(Op).max(250),
      revision_id: z.uuid().nullable(),
    })
    .optional(),
});
export type Correction = z.infer<typeof Correction>;
