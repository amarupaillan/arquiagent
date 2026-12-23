import type { Command } from "@arquiagent/plan-contract";
import type { SceneOp } from "@arquiagent/scene-core";

/**
 * Una salida que se toca. Lleva UNA de estas cosas: una orden del plano (queda en azul, por aceptar),
 * terminaciones, una pieza que marcar, una frase que las reglas ya entienden, un lugar donde ir, o
 * la pregunta siguiente.
 */
export interface Way {
  label: string;
  command?: Command;
  ops?: readonly SceneOp[];
  pick?: string;
  say?: string;
  go?: "maqueta" | "render";
  show?: "everything" | "pieces";
  next?: { text: string; options: Way[] };
}

/** Lo que contesta el paso que busca cómo resolver. Una pregunta trae siempre algo que tocar. */
export type Solved =
  | {
      kind: "do";
      commands: Command[];
      ops: SceneOp[];
      said: string;
      /** En qué se diferencia de lo que pidió. Va siempre a la vista. */
      differs: string | null;
    }
  | { kind: "ask"; text: string; options: Way[] };

/** Lo que se dijo antes, lo más nuevo al final. */
export interface Turn {
  said: string;
  answer: string;
}
