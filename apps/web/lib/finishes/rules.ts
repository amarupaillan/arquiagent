import type { Hit } from "@arquiagent/plan-contract";
import { type FinishAnswer, finishOrder, type OrderTalk } from "@arquiagent/scene-core";

import { plain } from "../library/kinds.ts";
import { type Around, talkOf } from "./talk.ts";
import { zoneOrder } from "./zones.ts";

/** Lo que se entiende al tiro y sin costo. undefined: no habla de terminaciones. */
export const readByRules = (
  said: string,
  talk: OrderTalk,
  hit?: Hit | undefined,
): FinishAnswer | undefined =>
  // Las reglas pintan todas las repisas o ninguna: cuál es "la de arriba" lo resuelve la IA.
  ONE_PART.test(plain(said))
    ? { kind: "partial", left: [said] }
    : (zoneOrder(said, talk, hit?.point) ?? finishOrder(said, talk));

/** "La repisa de abajo", "el segundo nivel", "la bandeja 3": una sola de varias iguales. */
const PART = "(?:repisa|nivel|bandeja|estante|entrepano|taza|cubeta|cajon)";
const ONE_PART = new RegExp(
  `\\b(?:primer[ao]?|segund[ao]|tercer[ao]?|cuart[ao]|quint[ao]|ultim[ao])\\s+${PART}\\b|` +
    `\\b${PART}\\s+(?:\\d|(?:de(?:l| la)?\\s+|mas\\s+)*(?:arriba|abajo|al medio|medio|izquierda|derecha|superior|inferior)\\b)`,
);

/**
 * Con varias piezas elegidas, "en acero inoxidable" es para todas. Si a una no le calza, no se hace a
 * medias: la frase completa la lee la IA.
 */
export function readForAll(said: string, around: Around): FinishAnswer | undefined {
  const { plan, hit, selected } = around;
  // Un muro tiene dos caras: de cuál se habla hay que tocarlo.
  if (hit || selected.length < 2 || selected.some((id) => Object.hasOwn(plan.walls, id))) {
    return readByRules(said, talkOf(around), hit);
  }
  const answers = selected.map((id) => readByRules(said, talkOf({ ...around, selected: [id] })));
  if (answers.every((answer) => answer === undefined)) return undefined;
  const ops = new Map<string, Extract<FinishAnswer, { kind: "ops" }>["ops"][number]>();
  const words = new Set<string>();
  for (const answer of answers) {
    if (answer?.kind !== "ops") {
      return { kind: "partial", left: answer?.kind === "partial" ? answer.left : [said] };
    }
    for (const op of answer.ops) ops.set(JSON.stringify(op), op);
    words.add(answer.said);
  }
  return { kind: "ops", ops: [...ops.values()], said: [...words].join(" ") };
}

const listed = (words: readonly string[]): string =>
  words.map((word) => `«${word}»`).join(words.length === 2 ? " y " : ", ");

/** Lo que se contesta cuando quedó algo sin entender y no hay quién lo lea mejor. */
export const leftText = (left: readonly string[], best: boolean): string =>
  best
    ? `No sé qué hacer con ${listed(left)}. ¿Pongo lo que sí entendí?`
    : "No le entendí bien. Dígame el material, el color o el tamaño, y dónde va. Por ejemplo: «piso de porcelanato gris claro 20 × 20».";
