import {
  Command,
  type Direction,
  Direction as DirectionSchema,
  type Hit,
} from "@arquiagent/plan-contract";
import { Id, Rotation } from "@arquiagent/ops-schema";
import { EQUIPMENT_KINDS } from "@arquiagent/plan-core";
import { z } from "zod";

/**
 * Lo que responde el modelo chico. Es el contrato `Command` con tres recortes, para que no pueda
 * equivocarse donde ya sabemos que se equivoca:
 * - sin `raw`: si no calza en un verbo, lo ve el lector grande;
 * - sin `how`: girada o en diagonal sale de las palabras, no de una suposición;
 * - sin coordenadas: "acá" es `here`, y el punto lo pone el código.
 */
const mm = z.number().finite().min(0).max(100_000);

const ModelTarget = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("wall"), wall_id: Id }),
  z.strictObject({
    kind: z.literal("corner"),
    wall_a: Id.optional(),
    wall_b: Id.optional(),
    where: z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]).optional(),
  }),
  z.strictObject({ kind: z.literal("piece"), id: Id }),
  z.strictObject({ kind: z.literal("here") }),
]);

export const ModelCommand = z.discriminatedUnion("verb", [
  z.strictObject({ verb: z.literal("move_by"), id: Id, direction: DirectionSchema, mm }),
  z.strictObject({
    verb: z.literal("snap_to"),
    id: Id,
    target: ModelTarget,
    gap: mm.optional(),
    angle: Rotation.optional(),
  }),
  z.strictObject({
    verb: z.literal("set_edge"),
    id: Id,
    edge: z.enum(["square", "chamfer", "round"]),
    mm: mm.optional(),
  }),
  z.strictObject({
    verb: z.literal("align"),
    id: Id,
    with_id: Id,
    axis: z.enum(["center", "x", "y"]).optional(),
  }),
  z.strictObject({ verb: z.literal("rotate"), id: Id, by_deg: Rotation }),
  z.strictObject({
    verb: z.literal("resize"),
    id: Id,
    dimension: z.enum(["width", "depth", "height", "thickness", "length", "drop", "sill", "head"]),
    mm,
    keep: DirectionSchema.optional(),
  }),
  z.strictObject({
    verb: z.literal("distribute"),
    ids: z.array(Id).min(2).max(50),
    along: Id.optional(),
  }),
  z.strictObject({ verb: z.literal("delete"), id: Id }),
  z.strictObject({
    verb: z.literal("set_state"),
    id: Id,
    state: z.enum(["existing", "new", "demolish"]),
  }),
  z.strictObject({
    verb: z.literal("set_part"),
    id: Id,
    part: z.enum(["legs", "shelf", "splashback"]),
    on: z.boolean(),
    hold: z.enum(["wall", "base"]).optional(),
  }),
  z.strictObject({ verb: z.literal("replace"), id: Id, label: z.string().min(1).max(120) }),
  z.strictObject({
    verb: z.literal("set_ceiling"),
    space_id: Id.optional(),
    h: mm,
    to: z.strictObject({ h: mm, direction: DirectionSchema }).optional(),
  }),
  z.strictObject({
    verb: z.literal("add_wall"),
    at: z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("beside"), wall_id: Id, gap: mm }),
      z.strictObject({ kind: z.literal("middle"), space_id: Id.optional() }),
      z.strictObject({ kind: z.literal("here") }),
    ]),
    run: z.enum(["across", "away"]).optional(),
    length: mm.optional(),
    thickness: mm.optional(),
  }),
]);
export type ModelCommand = z.infer<typeof ModelCommand>;

/** Una pieza que todavía no está. Qué mide y dónde cabe lo calcula el código. */
const ModelAdd = z.strictObject({
  what: z.string().trim().min(1).max(80),
  kind: z.enum(EQUIPMENT_KINDS),
  width: mm.optional(),
  depth: mm.optional(),
  height: mm.optional(),
  place: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("wall"), wall_id: Id }),
    z.strictObject({
      kind: z.literal("beside"),
      id: Id,
      side: z.enum(["left", "right"]).optional(),
    }),
    z.strictObject({ kind: z.literal("over"), id: Id }),
    z.strictObject({ kind: z.literal("here") }),
    z.strictObject({ kind: z.literal("middle") }),
    z.strictObject({ kind: z.literal("unsaid") }),
  ]),
  space_id: Id.optional(),
});
export type ModelAdd = z.infer<typeof ModelAdd>;

export const ModelReply = z.strictObject({
  commands: z.array(ModelCommand).max(5),
  add: z.array(ModelAdd).max(4).optional(),
  question: z
    .strictObject({
      text: z.string().min(1).max(300),
      options: z
        .array(z.strictObject({ label: z.string().min(1).max(80), command: ModelCommand }))
        .max(4),
    })
    .nullable(),
  /** Por qué no se puede decir con estos verbos. */
  beyond: z.string().max(200).nullable(),
  confidence: z.number().min(0).max(1),
});
export type ModelReply = z.infer<typeof ModelReply>;

/** Un solo objeto: el adaptador guarda su validador compilado. */
export const REPLY_JSON_SCHEMA: Record<string, unknown> = (() => {
  const copy: Record<string, unknown> = {
    ...z.toJSONSchema(ModelReply, { target: "draft-2020-12", unrepresentable: "any" }),
  };
  delete copy.$schema;
  return copy;
})();

const DIAGONAL = /diagonal|cruzad|cruzando|atraves/;
const ROTATED = /\bgir|\brot/;

/** Pasa la respuesta al contrato. `said` ya viene sin tildes y en minúsculas. */
export function toCommand(
  model: ModelCommand,
  said: string,
  hit: Hit | undefined,
  /** Girarla es otra orden de la misma frase: no dice cómo queda aquí. */
  turnsApart = false,
): { ok: true; command: Command } | { ok: false; problem: string } {
  let raw: unknown = model;
  if (model.verb === "snap_to") {
    if (model.target.kind === "here" && !hit) {
      return {
        ok: false,
        problem: 'Usaste "here", pero no hay ningún lugar marcado: pregunta dónde.',
      };
    }
    const target =
      model.target.kind === "here" && hit
        ? { kind: "point", at: { x: hit.point.x, y: hit.point.y } }
        : model.target;
    const how = DIAGONAL.test(said)
      ? "diagonal"
      : !turnsApart && ROTATED.test(said)
        ? "rotated"
        : undefined;
    raw = { ...model, target, ...(how ? { how } : {}) };
  }
  if (model.verb === "set_part" && model.hold) raw = { ...model, hold: { kind: model.hold } };
  if (model.verb === "add_wall" && model.at.kind === "here") {
    if (!hit) {
      return {
        ok: false,
        problem: 'Usaste "here", pero no hay ningún lugar marcado: pregunta por dónde va el muro.',
      };
    }
    raw = { ...model, at: { kind: "point", at: { x: hit.point.x, y: hit.point.y } } };
  }
  // El lado que se queda quieto se respeta solo si nombró algún lado.
  if (model.verb === "resize" && model.keep && saidDirections(said).size === 0) {
    const rest: Record<string, unknown> = { ...model };
    delete rest.keep;
    raw = rest;
  }
  const parsed = Command.safeParse(raw);
  if (parsed.success) return { ok: true, command: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    problem: `${model.verb}: ${issue?.path.join(".") ?? ""} ${issue?.message ?? "no cumple la forma"}`,
  };
}

/** Direcciones que nombra una frase ya sin tildes. */
export function saidDirections(said: string): Set<Direction> {
  const found = new Set<Direction>();
  if (/\bderech/.test(said)) found.add("right");
  if (/\bizquierd/.test(said)) found.add("left");
  if (/\barriba\b|\bsub[aei]/.test(said)) found.add("up");
  if (/\babajo\b|\bbaj[aei]/.test(said)) found.add("down");
  return found;
}
