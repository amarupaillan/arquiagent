import type { Command, Correction } from "@arquiagent/plan-contract";

import { type Quantity, tokenize } from "../understand/quantities.ts";
import { unitLesson } from "../understand/taught.ts";
import { commandOf } from "./similar.ts";
import { contentWords } from "./words.ts";

export interface LessonSuggestion {
  /** Una frase que se entiende sola. Se guarda solo si él la confirma. */
  text: string;
  correction_ids: string[];
}

const NEEDED = 3;

/**
 * Propone recordar algo cuando tres correcciones distintas dicen lo mismo: el mismo tipo de error y
 * la misma palabra (o la misma unidad) corregida hacia el mismo lado. No guarda nada: la app se lo
 * muestra y él decide.
 */
export function suggestLesson(
  corrections: readonly Correction[],
  known: readonly string[] = [],
): LessonSuggestion | null {
  const groups = new Map<string, { text: string; ids: Set<string> }>();
  for (const correction of corrections) {
    for (const text of lessonsIn(correction)) {
      const key = `${correction.org_id}|${correction.wrong}|${text}`;
      const group = groups.get(key) ?? { text, ids: new Set() };
      group.ids.add(correction.id);
      groups.set(key, group);
    }
  }
  const best = [...groups.values()]
    .filter((group) => group.ids.size >= NEEDED && !known.includes(group.text))
    .sort((a, b) => b.ids.size - a.ids.size || a.text.localeCompare(b.text))[0];
  return best ? { text: best.text, correction_ids: [...best.ids] } : null;
}

/** Lo que una corrección podría enseñar: una frase por cada palabra propia que tenga. */
function lessonsIn(correction: Correction): string[] {
  if (correction.outcome !== "corrected" || !correction.wrong) return [];
  const said = correction.asked.transcript;
  const understood = commandOf(correction.agent.command);
  const right = commandOf(correction.final?.command);
  if (!said || !understood || !right) return [];

  if (correction.wrong === "unit") {
    const unit = bareUnit(said, right);
    return unit ? [unitLesson(unit)] : [];
  }
  if (correction.wrong !== "vocabulary" && correction.wrong !== "direction") return [];
  const meaning = meaningOf(understood, right);
  if (!meaning) return [];
  return ownWords(said).map((word) => `Cuando dice «${word}», quiere decir ${meaning}.`);
}

/** Palabras que ya se entienden: enseñarlas no sirve, y culparlas de un error confunde. */
const COMMON = new Set(
  [
    "corre mueve pon deja haz sube baja gira rota borra elimina quita saca pega tira cambia",
    "derecha izquierda arriba abajo lado esquina centro",
    "muro muralla pared puerta ventana paso campana mesón cocina horno refrigerador lavafondos",
    "cenefa cielo equipo ancho alto fondo largo espesor grados",
  ].flatMap((line) => [...contentWords(line).keys()]),
);

const ownWords = (said: string): string[] =>
  [...contentWords(said)].filter(([stem]) => !COMMON.has(stem)).map(([, w]) => w);

const DIRECTION = { left: "la izquierda", right: "la derecha", up: "arriba", down: "abajo" };
const VERB: Readonly<Record<Command["verb"], string>> = {
  move_by: "correr la pieza",
  move_to: "mover la pieza",
  snap_to: "dejar la pieza pegada",
  set_edge: "cambiar el canto",
  align: "alinear la pieza",
  rotate: "girar la pieza",
  resize: "cambiar una medida",
  distribute: "repartir las piezas",
  delete: "borrar la pieza",
  set_state: "cambiar el estado de la pieza",
  set_part: "sacar o poner una parte",
  set_component: "cambiar cómo está hecha la pieza",
  replace: "cambiar el equipo por otro",
  set_ceiling: "cambiar la altura del cielo",
  add_wall: "agregar un muro",
  add_service: "poner un punto de una instalación",
  link_service: "conectar un punto a un equipo",
  set_need: "anotar lo que necesita un equipo",
  set_floor: "cambiar la altura del piso",
  raw: "",
};
const DIMENSION = {
  width: "el ancho",
  depth: "el fondo",
  height: "el alto",
  thickness: "el espesor",
  length: "el largo",
  drop: "cuánto baja la cenefa",
  sill: "el antepecho",
  head: "la altura del dintel",
};
const EDGE = { square: "canto recto", chamfer: "canto cortado a 45", round: "canto redondeado" };
const STATE = { existing: "que ya existe", new: "que es nueva", demolish: "que se bota" };

/** Qué cambió entre lo entendido y lo correcto, sin id de ningún plano. null: nada que se enseñe. */
function meaningOf(understood: Command, right: Command): string | null {
  if (right.verb === "move_by") {
    return understood.verb === "move_by" && understood.direction === right.direction
      ? null
      : `hacia ${DIRECTION[right.direction]}`;
  }
  if (right.verb === "resize") {
    return understood.verb === "resize" && understood.dimension === right.dimension
      ? null
      : DIMENSION[right.dimension];
  }
  if (right.verb === "set_edge") {
    return understood.verb === "set_edge" && understood.edge === right.edge
      ? null
      : EDGE[right.edge];
  }
  if (right.verb === "set_state") {
    return understood.verb === "set_state" && understood.state === right.state
      ? null
      : STATE[right.state];
  }
  return understood.verb === right.verb || right.verb === "raw" ? null : VERB[right.verb];
}

/** Unidad en que estaba el único número de la frase, si lo dijo sin unidad. */
function bareUnit(said: string, right: Command): Parameters<typeof unitLesson>[0] | null {
  const quantities = tokenize(said).filter((token): token is Quantity => token.kind === "quantity");
  const only = quantities[0];
  if (quantities.length !== 1 || !only || only.unit !== null || !("mm" in right)) return null;
  const { mm } = right;
  if (mm === undefined || only.value === 0) return null;
  const factor = Math.round((mm / only.value) * 1000) / 1000;
  return factor === 1
    ? "milímetros"
    : factor === 10
      ? "centímetros"
      : factor === 1000
        ? "metros"
        : null;
}
