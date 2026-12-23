import type { PlanDoc } from "@arquiagent/plan-contract";

import { partNames } from "../finishes.ts";
import type { Solid } from "../types.ts";
import { piecesNamed, THING } from "./named.ts";

interface PartWord {
  /** Groups of parts of a piece it means, by the names of its solids. */
  readonly parts: readonly string[];
  readonly said: string;
  readonly name: string;
  /** Also the name of a piece or an opening: only a part when it says of what. */
  readonly shared?: true;
}

/** What people call the parts of a piece. The names on the left are the ones of `equipment/`. */
const PARTS: readonly PartWord[] = [
  { parts: ["top"], said: "cubiertas?|encimeras?|mesadas?|tapas?", name: "la cubierta" },
  { parts: ["bowl"], said: "tazas?|cubetas?|pozas?|tinas?", name: "la taza" },
  { parts: ["splashback", "splash"], said: "respaldos?|salpicaderos?", name: "el respaldo" },
  { parts: ["leg"], said: "patas?", name: "las patas" },
  { parts: ["handle"], said: "tiradores?|manillas?|manijas?", name: "los tiradores" },
  { parts: ["faucet", "tap"], said: "grifos?|griferias?|llaves?", name: "la grifería" },
  { parts: ["knob"], said: "perillas?", name: "las perillas" },
  { parts: ["body"], said: "cuerpos?|carcasas?|gabinetes?", name: "el cuerpo" },
  { parts: ["plinth"], said: "zocalos?", name: "el zócalo", shared: true },
  { parts: ["shelf"], said: "repisas?|entrepanos?|bandejas?", name: "las repisas", shared: true },
  { parts: ["door"], said: "puertas?", name: "las puertas", shared: true },
  { parts: ["window"], said: "ventanas?|vidrios?", name: "el vidrio", shared: true },
];

export interface SaidPart {
  /** Groups of parts, as they end a target: "e2/top". */
  readonly parts: readonly string[];
  readonly name: string;
  /** The phrase with only the piece: "la cubierta del mesón de cobre" → "el mesón de cobre". */
  readonly rest: string;
}

/** The part of a piece that the phrase is about. "several": more than one, each on its own. */
export function readPart(
  plain: string,
  plan: PlanDoc | undefined,
  picked: string | undefined,
): SaidPart | "several" | undefined {
  const found = PARTS.flatMap((word) => {
    // Both come from PARTS, a fixed list in this file: nothing of what was said is in the pattern.
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    const of = new RegExp(
      `\\b(?:(?:el|la|los|las)\\s+)?(?:${word.said})\\s+(?:del\\s+|de\\s+(?:(?:el|la|los|las|este|esta|ese|esa)\\s+)?)(?=${THING.source})`,
    );
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
    const alone = new RegExp(`\\b(?:(?:el|la|los|las|su|sus)\\s+)?(?:${word.said})\\b`);
    if (of.test(plain)) return [{ word, rest: plain.replace(of, " el ") }];
    if (!alone.test(plain)) return [];
    if (word.shared) {
      // "Las puertas" with an oven touched are the ones of the oven, unless the plan has doors to name.
      const named = plan && piecesNamed(alone.exec(plain)?.[0] ?? "", plan);
      if (picked === undefined || !plan?.equipment[picked] || (named?.found.length ?? 0) > 0) {
        return [];
      }
    }
    return [{ word, rest: plain.replace(alone, " ") }];
  });
  const [first, ...others] = found;
  if (first === undefined) return undefined;
  if (others.length > 0) return "several";
  return { parts: first.word.parts, name: first.word.name, rest: first.rest };
}

/** The groups of parts that a piece really has, out of the ones that were said. */
export function partsIn(
  solids: readonly Solid[],
  piece: string,
  wanted: readonly string[],
): string[] {
  const has = new Set(
    solids.filter((solid) => solid.entity === piece).flatMap((solid) => partNames(solid.id)),
  );
  return wanted.filter((part) => has.has(`${piece}/${part}`));
}

/** "la cubierta" for "top" or "top_front". `undefined`: a part without a name for people. */
export const partSaid = (part: string): string | undefined =>
  PARTS.find((word) => word.parts.some((p) => part === p || part.startsWith(`${p}_`)))?.name;
