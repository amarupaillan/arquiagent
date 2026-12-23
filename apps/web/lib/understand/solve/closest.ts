import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";

import { humanMm, labelOf } from "../labels.ts";
import type { Resolver } from "../types.ts";

/** Una orden que sí se puede, y en qué se diferencia de la que pidió. */
export interface Closest {
  command: Command;
  label: string;
  differs: string;
}

/** Se busca de a centímetros: con menos, nadie lo mide en obra. */
const STEP = 10;

/**
 * Lo más parecido que sí cabe, sin IA: si correr 50 no se puede, cuánto sí. Prueba con el mismo
 * cálculo que después aplica la orden, así que lo que se ofrece siempre se puede hacer.
 */
export function closest(
  command: Command,
  doc: PlanDoc,
  view: View,
  resolve: Resolver,
): Closest | null {
  const works = (one: Command): boolean => {
    const got = resolve(doc, one, view);
    return got.kind === "ops" && got.ops.length > 0;
  };
  const found = (one: Command, differs: string): Closest => ({
    command: one,
    label: labelOf(one, doc, view),
    differs,
  });
  if (command.verb === "move_by" && command.mm > STEP) {
    const mm = most(command.mm, (value) => works({ ...command, mm: value }));
    if (mm === null) return null;
    return found(
      { ...command, mm },
      `Pidió ${humanMm(command.mm)}; lo más que cabe es ${humanMm(mm)}.`,
    );
  }
  if (command.verb === "resize") {
    const { mm: wanted } = command;
    // Si pidió más de lo que cabe se baja, y si pidió menos de lo que se puede se sube.
    const smaller = most(wanted, (value) => works({ ...command, mm: value }));
    const mm = smaller ?? least(wanted, (value) => works({ ...command, mm: value }));
    if (mm === null) return null;
    return found(
      { ...command, mm },
      `Pidió ${humanMm(wanted)}; lo más cerca que se puede es ${humanMm(mm)}.`,
    );
  }
  if (command.verb === "snap_to" && (command.angle !== undefined || command.gap !== undefined)) {
    const plainOne: Command = { verb: "snap_to", id: command.id, target: command.target };
    if (!works(plainOne)) return null;
    const lost = command.gap
      ? "queda pegado, sin la distancia que pidió"
      : "queda derecho, sin girar";
    return found(plainOne, `Así sí se puede, pero ${lost}.`);
  }
  return null;
}

const MAX_TRIES = 500;
/** El valor más grande, menor que `from`, que sí sirve. */
function most(from: number, works: (mm: number) => boolean): number | null {
  const step = Math.max(STEP, Math.ceil(from / MAX_TRIES / STEP) * STEP);
  for (let mm = Math.floor((from - 1) / step) * step; mm > 0; mm -= step) if (works(mm)) return mm;
  return null;
}
/** El más chico, mayor que `from`. No más del triple: más lejos ya no se parece. */
function least(from: number, works: (mm: number) => boolean): number | null {
  const step = Math.max(STEP, Math.ceil((from * 2) / MAX_TRIES / STEP) * STEP);
  for (let mm = Math.ceil((from + 1) / step) * step; mm <= from * 3; mm += step) {
    if (works(mm)) return mm;
  }
  return null;
}
