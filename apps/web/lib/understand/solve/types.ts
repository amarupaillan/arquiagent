import type { Command } from "@arquiagent/plan-contract";

/**
 * Una salida que se toca. Lleva UNA de estas cosas: una orden del plano, que también puede poner
 * terminaciones (queda en azul, por aceptar), una pieza que marcar, una frase que las reglas ya entienden, un lugar donde ir, o
 * la pregunta siguiente.
 */
export interface Way {
  label: string;
  command?: Command;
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
      said: string;
      /** En qué se diferencia de lo que pidió. Va siempre a la vista. */
      differs: string | null;
    }
  | { kind: "ask"; text: string; options: Way[] };
