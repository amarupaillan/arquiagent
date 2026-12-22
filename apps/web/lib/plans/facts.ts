import { type Drawing, planDrawing } from "@arquiagent/plan-core";

import { squareMetres } from "../../components/plan/format";
import { hasPlan } from "../sketch/prompt";
import type { PlanCard } from "./list";

export interface PlanFacts {
  drawing: Drawing | null;
  rooms: string[];
  /** Versión, superficie y recintos. Lo que el plano no tiene, no se nombra. */
  text: string[];
}

/** Lo que se cuenta de un plano en su tarjeta. */
export function factsOf(plan: PlanCard): PlanFacts {
  const drawing = plan.doc && hasPlan(plan.doc) ? planDrawing(plan.doc) : null;
  const rooms = drawing?.notes.map((note) => note.text).filter(Boolean) ?? [];
  const area = drawing?.rooms.reduce((sum, room) => sum + room.area_m2, 0) ?? 0;
  const text = [`Versión ${plan.version}`];
  if (area > 0) text.push(squareMetres(area));
  if (rooms.length > 0) text.push(sentenceCase(rooms.slice(0, 2).join(", ")));
  return { drawing, rooms, text };
}

const sentenceCase = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
