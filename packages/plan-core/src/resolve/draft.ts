import type { Op } from "@arquiagent/ops-schema";
import type { Command } from "@arquiagent/plan-contract";

import type { Doc } from "../doc.ts";
import type { Frame } from "./view.ts";

/** Lo que necesita cada orden para resolverse. */
export interface Ask {
  doc: Doc;
  frame: Frame;
}

/** Operaciones y lo que se dirá si pasan la revisión final. */
export interface Draft {
  ops: Op[];
  said: string;
}

export type CommandOf<V extends Command["verb"]> = Extract<Command, { verb: V }>;
