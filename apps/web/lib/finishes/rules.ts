import type { Hit } from "@arquiagent/plan-contract";
import { type FinishAnswer, finishOrder, type OrderTalk } from "@arquiagent/scene-core";

import { zoneOrder } from "./zones.ts";

/** Lo que se entiende al tiro y sin costo. undefined: no habla de terminaciones. */
export const readByRules = (
  said: string,
  talk: OrderTalk,
  hit?: Hit | undefined,
): FinishAnswer | undefined => zoneOrder(said, talk, hit?.point) ?? finishOrder(said, talk);

const listed = (words: readonly string[]): string =>
  words.map((word) => `«${word}»`).join(words.length === 2 ? " y " : ", ");

/** Lo que se contesta cuando quedó algo sin entender y no hay quién lo lea mejor. */
export const leftText = (left: readonly string[], best: boolean): string =>
  best
    ? `No sé qué hacer con ${listed(left)}. ¿Pongo lo que sí entendí?`
    : "No le entendí bien. Dígame el material, el color o el tamaño, y dónde va. Por ejemplo: «piso de porcelanato gris claro 20 × 20».";
