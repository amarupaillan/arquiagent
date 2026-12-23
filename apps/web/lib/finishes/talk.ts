import type { Op } from "@arquiagent/ops-schema";
import type { Command, Hit, PlanDoc, View } from "@arquiagent/plan-contract";
import {
  type OrderTalk,
  type Picked,
  pickedAt,
  sceneOf,
  spacesOf,
  wallSpaces,
} from "@arquiagent/scene-core";

import { standingIn } from "../understand/new-wall.ts";

/** Algo que se dijo y lo que se contestó, para entender lo que viene después. */
export interface Turn {
  said: string;
  answer: string;
  /** Lo que se le ofreció para tocar. */
  options?: string[] | undefined;
}

export interface Around {
  plan: PlanDoc;
  view: View;
  /** Lo que se tocó. Sin eso, la única pieza elegida. */
  hit?: Hit | undefined;
  selected: readonly string[];
  /** Dónde quedó la última terminación de la conversación. */
  last: readonly string[];
}

/** Lo que necesitan las reglas para leer una frase sobre terminaciones. */
export function talkOf({ plan, view, hit, selected, last }: Around): OrderTalk {
  const picked = pickedAt(plan, hit) ?? pickedPiece(plan, selected);
  const faces = wallSpaces(plan);
  // Desde afuera se ven todos los recintos: pintar uno solo parece que no pasó nada.
  const inside = standingIn(plan, view) ? insideOf(plan, view) : undefined;
  return {
    plan,
    scene: sceneOf(plan),
    ...(picked ? { picked } : {}),
    space: inside ?? "*",
    facesOf: (id) => [...faces].filter(([, seen]) => seen.includes(id)).map(([key]) => key),
    last,
  };
}

function insideOf(plan: PlanDoc, view: View): string | undefined {
  if (view.kind !== "scene") return undefined;
  const { x, y } = view.camera.position;
  return spacesOf(plan).find(({ inside }) => within({ x, y }, inside))?.id;
}
const within = (p: { x: number; y: number }, polygon: readonly { x: number; y: number }[]) =>
  polygon.reduce((odd, a, i) => {
    const b = polygon[(i + 1) % polygon.length] ?? a;
    const crosses = a.y > p.y !== b.y > p.y;
    return crosses && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
  }, false);

const TYPES = [
  ["walls", "wall"],
  ["equipment", "equipment"],
  ["elements", "element"],
  ["openings", "opening"],
  ["soffits", "soffit"],
  ["ceilings", "ceiling"],
  ["spaces", "floor"],
] as const;

/** Elegida en el plano o en una lista: se sabe cuál es, y no qué cara se tocó. */
function pickedPiece(plan: PlanDoc, selected: readonly string[]): Picked | undefined {
  const [id, another] = selected;
  if (id === undefined || another !== undefined) return undefined;
  const found = TYPES.find(([key]) => Object.hasOwn(plan[key], id));
  if (!found) return undefined;
  const entity_type = found[1];
  return { entity_id: id, entity_type, spaces: entity_type === "floor" ? [id] : [] };
}

interface Told {
  said: string;
  reply: {
    understood: string;
    outcome: string;
    details: { order?: { commands: readonly Command[] } | undefined };
  } | null;
}

const opsOf = (message: Told): Op[] =>
  (message.reply?.details.order?.commands ?? []).flatMap((command) =>
    command.verb === "raw" ? command.ops : [],
  );

/**
 * A qué le ponen terminación estos cambios. Una zona nueva recibe su nombre al aplicarse: se la
 * encuentra en `plan`, el que ya la tiene, por su contorno.
 */
export function finishPlaces(ops: readonly Op[], plan: Pick<PlanDoc, "zones">): string[] {
  const outline = (polygon: ReadonlyArray<{ x: number; y: number }>): string =>
    polygon.map(({ x, y }) => `${x},${y}`).join(" ");
  const zoneOf = (op: Extract<Op, { op: "zone.add" }>): string[] => {
    const shape = outline(op.polygon);
    const found = Object.entries(plan.zones ?? {}).findLast(
      ([, z]) => outline(z.polygon) === shape,
    );
    return found ? [found[0]] : [];
  };
  const places = ops.flatMap((op) =>
    op.op === "finish.set" ? [op.target] : op.op === "zone.add" ? zoneOf(op) : [],
  );
  return [...new Set(places)];
}

/** Dónde quedó la última terminación que se puso, si es lo último que cambió. */
export function lastFinish(messages: readonly Told[], plan: Pick<PlanDoc, "zones">): string[] {
  const last = messages.findLast((item) => item.reply !== null);
  if (!last || last.reply?.outcome === "undone") return [];
  return finishPlaces(opsOf(last), plan);
}

const MOST_TURNS = 6;
/** La conversación reciente: lo guardado y lo que solo se contestó en la pantalla, en orden. */
export function turnsOf(
  messages: ReadonlyArray<Told & { id: string }>,
  asides: ReadonlyArray<{
    after: string | null;
    said: string;
    answer: string;
    options?: ReadonlyArray<{ label: string }>;
  }>,
): Turn[] {
  const aside = (item: (typeof asides)[number]): Turn => ({
    said: item.said,
    answer: item.answer,
    ...(item.options?.length ? { options: item.options.map(({ label }) => label) } : {}),
  });
  const loose = asides.filter(({ after }) => !messages.some(({ id }) => id === after)).map(aside);
  const told = messages.flatMap((message) => [
    { said: message.said, answer: message.reply?.understood ?? "" },
    ...asides.filter(({ after }) => after === message.id).map(aside),
  ]);
  return [...loose, ...told].slice(-MOST_TURNS).map(({ said, answer, ...more }) => ({
    said: said.slice(0, 300),
    answer: answer.slice(0, 400),
    ...more,
  }));
}

const bare = (said: string): string =>
  said
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Puras palabras de estar de acuerdo o de cortesía. */
const YES =
  /^(?:(?:si|ok|okey|oka|ya|dale|bueno|perfecto|listo|claro|eso|esa|ese|esta bien|asi|de acuerdo|por favor|gracias) ?)+$/;
/** Las que de verdad aceptan: "gracias" o "claro" solos no aprueban nada. */
const AGREES =
  /\b(?:si|ok|okey|oka|dale|bueno|perfecto|listo|eso|esa|ese|esta bien|asi|de acuerdo)\b/;
const NONE = /^(?:no|nop|ninguna?o?|ninguna de (?:esas|estas|las (?:dos|tres|cuatro))|no gracias)$/;
const NEGATED = /\b(?:no|ni|sin|tampoco|nunca)\b/;
/**
 * Dice que no ve el cambio, y nada más: "no se nota la junta, más ancha" es una orden, y "¿dónde está
 * la puerta?" es otra pregunta.
 */
const UNSEEN =
  /^(?:(?:pero|y|oiga|todavia|aun|ahora|(?:el|la|los|las) (?:cambios?|pisos?|muros?|pared|paredes|cielo|color|colores|zona|juntas?|palmetas?|ceramica|porcelanato|pintura|terminacion|material)) )*(?:no (?:(?:me|se|lo|la|le) )*(?:aparece|aparecio|ve|veo|sale|salio|cambio|cambia|paso|hizo|nota|muestra|funciono|resulto)|sigue igual|no (?:hay|hubo) cambios?|donde (?:esta|quedo))(?: (?:nada|todavia|aun|aqui|ahi|(?:el|la|los|las) (?:cambios?|pisos?|muros?|pared|paredes|cielo|color|colores|zona|juntas?|palmetas?|ceramica|porcelanato|pintura|terminacion|material)|en (?:la maqueta|el ipad|la pantalla|el piso|los muros)))*$/;
const ORDINALS: ReadonlyArray<readonly [RegExp, number]> = [
  [/^(?:la |el |lo )?(?:primer[ao]?|1|uno|una)$/, 0],
  [/^(?:la |el |lo )?(?:segund[ao]|2|dos)$/, 1],
  [/^(?:la |el |lo )?(?:tercer[ao]?|3|tres)$/, 2],
  [/^(?:la |el |lo )?(?:cuart[ao]|4|cuatro)$/, 3],
  [/^(?:la |el |lo )?ultim[ao]$/, -1],
];

/** Una respuesta corta, leída con lo que se acaba de preguntar o de hacer. */
export type Follow =
  /** Eligió una de las que se ofrecieron. */
  | { kind: "choose"; index: number }
  /** Dijo que sí, y había más de una para elegir. */
  | { kind: "which" }
  /** Dice que no ve el cambio. */
  | { kind: "unseen" }
  /** Dijo que sí a lo que está propuesto. */
  | { kind: "accept" }
  /** Fue solo amable, y lo propuesto sigue esperando. */
  | { kind: "waiting" }
  /** No quiere ninguna de las que se le ofrecieron. */
  | { kind: "none" }
  /** Dijo que sí y no había nada pendiente. */
  | { kind: "nothing" };

export function followUp(
  said: string,
  options: ReadonlyArray<{ label: string }>,
  pending: boolean,
): Follow | null {
  const text = bare(said);
  if (UNSEEN.test(text)) return { kind: "unseen" };
  if (options.length > 0) {
    if (NONE.test(text)) return { kind: "none" };
    // "Epóxico no" nombra una opción para descartarla.
    if (NEGATED.test(text)) return null;
    const nth = ORDINALS.find(([shape]) => shape.test(text))?.[1];
    if (nth !== undefined) {
      const index = nth < 0 ? options.length - 1 : nth;
      if (index < options.length) return { kind: "choose", index };
    }
    const words = text.split(" ").filter((word) => word.length > 2 || /\d/.test(word));
    const labels = options.map(({ label }) => bare(label).split(" "));
    const fits = labels.flatMap((label, index) =>
      words.length > 0 && words.every((word) => label.some((w) => sameWord(w, word)))
        ? [index]
        : [],
    );
    const [index, another] = fits;
    if (index !== undefined && another === undefined && !YES.test(text)) {
      return { kind: "choose", index };
    }
    if (YES.test(text)) {
      return options.length === 1 && AGREES.test(text)
        ? { kind: "choose", index: 0 }
        : { kind: "which" };
    }
    return null;
  }
  if (!YES.test(text)) return null;
  if (!pending) return { kind: "nothing" };
  return { kind: AGREES.test(text) ? "accept" : "waiting" };
}
const sameWord = (a: string, b: string): boolean => {
  const stem = (word: string): string => word.replace(/(?:as|os|a|o|s)$/, "");
  return a === b || stem(a) === stem(b);
};
