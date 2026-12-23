import type { Point } from "../geometry.ts";
import type { Side } from "./pieces.ts";
import type { RuleId } from "./rules.ts";

export interface NormIssue {
  rule: RuleId;
  /** Piezas a las que se refiere. Las dos primeras son las del punto más crítico. */
  ids: string[];
  /** Dónde está el problema, en mm. */
  at: Point;
  /** Lo que mide hoy. Sin dato en lo que falta. */
  mm?: number;
  /** Lado del dibujo por donde falla una campana. */
  side?: Side;
  /** El frente quedó pegado a un muro: seguramente está girado al revés. */
  backwards?: boolean;
  /** Además son dos máquinas, y no llegan a lo que pide `between_machines`. */
  machines?: boolean;
}
