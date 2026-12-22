import type { Command } from "@arquiagent/plan-contract";

type Direction = Extract<Command, { verb: "move_by" }>["direction"];

export type Shortcut =
  | { kind: "nudge"; direction: Direction; mm: number }
  | { kind: "delete" }
  | { kind: "accept" }
  | { kind: "undo" }
  | { kind: "escape" };

export interface KeyPress {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export interface KeyContext {
  /** Está escribiendo en una casilla: las teclas son para el texto. */
  typing: boolean;
  /** El foco está en un botón o un enlace: Enter y las flechas son suyos. */
  onControl: boolean;
  selected: boolean;
  pending: boolean;
}

const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};
export const STEP_MM = 10;
export const BIG_STEP_MM = 100;

/** Qué hace una tecla sobre el plano. null: no es para el plano. */
export function shortcutOf(press: KeyPress, context: KeyContext): Shortcut | null {
  if (press.key === "Escape") return { kind: "escape" };
  if (context.typing || press.altKey) return null;
  if (press.metaKey || press.ctrlKey) {
    return press.key.toLowerCase() === "z" && !press.shiftKey ? { kind: "undo" } : null;
  }
  if (press.key === "Enter") {
    return context.pending && !context.onControl ? { kind: "accept" } : null;
  }
  if (!context.selected) return null;
  const direction = ARROWS[press.key];
  if (direction) return { kind: "nudge", direction, mm: press.shiftKey ? BIG_STEP_MM : STEP_MM };
  return press.key === "Delete" || press.key === "Backspace" ? { kind: "delete" } : null;
}
