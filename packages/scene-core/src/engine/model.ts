import type { PlanDoc } from "@arquiagent/plan-contract";
import { planSolids } from "../solids.ts";
import type { Phase } from "../types.ts";
import { type BuildOptions, type BuiltModel, buildModelFromSolids } from "./build.ts";

export interface BuildModelOptions extends BuildOptions {
  /** Which view of the plan. The design, unless told otherwise. */
  readonly phase?: Phase;
}

/** A plan to a checked 3D file. */
export function buildModel(plan: PlanDoc, options: BuildModelOptions): Promise<BuiltModel> {
  const { solids, warnings } = planSolids(plan, { phase: options.phase ?? "design" });
  return buildModelFromSolids(solids, options, warnings);
}
