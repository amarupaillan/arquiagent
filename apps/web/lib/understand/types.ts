import type { Command, CommandOption, PlanDoc, Resolved, View } from "@arquiagent/plan-contract";
import type { Op } from "@arquiagent/ops-schema";

/** Tipos de pieza que se pueden tocar en el plano. */
export type PieceType =
  | "wall"
  | "opening"
  | "soffit"
  | "equipment"
  | "element"
  | "ceiling"
  | "space"
  | "note"
  | "service"
  | "level";

export interface Selected {
  id: string;
  type: PieceType;
  label?: string;
}

/** `resolveCommand` de plan-core. Se inyecta: aquí no se calcula geometría. */
export type Resolver = (doc: PlanDoc, command: Command, view: View) => Resolved;

/** Aplica operaciones sobre una copia. null: no se pueden aplicar. */
export type Applier = (doc: PlanDoc, ops: Op[]) => PlanDoc | null;

export type { Command, CommandOption, PlanDoc, Resolved, View };
