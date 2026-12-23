import type { Command, PlanDoc, View } from "@arquiagent/plan-contract";
import {
  type FinishOp,
  finishName,
  normalFinish,
  planOps,
  rankMaterials,
  spacesOf,
} from "@arquiagent/scene-core";

import { tellsPast } from "../phrase.ts";
import { humanMm } from "../labels.ts";
import { mentioned, type Piece, piecesOf } from "../pieces.ts";
import { plain } from "../quantities.ts";
import type { Resolver, Selected } from "../types.ts";
import { closest } from "./closest.ts";
import type { Way } from "./types.ts";

/**
 * Lo más parecido que se puede ofrecer SIN IA: porque no hay, porque se llegó al tope del día o porque
 * no contestó nada útil. No adivina: cada opción dice exactamente qué hace y no pasa nada hasta que
 * se toca. Siempre devuelve algo que tocar.
 */
export interface NearInput {
  said: string;
  doc: PlanDoc;
  view: View;
  selected: readonly Selected[];
  /** Recinto donde está parado o que tiene elegido. */
  space?: string | undefined;
  /** La maqueta está a la vista: ahí se ven las terminaciones. */
  inScene: boolean;
  /** Se entendió, pero el cálculo dijo que no: por qué, y qué se había intentado. */
  why?: string | undefined;
  tried?: readonly Command[] | undefined;
}

const MAX = 4;
/** Un gusto no es una orden: se ofrecen terminaciones que ya tenemos, sin decir que son "las correctas". */
const MOODS: ReadonlyArray<{
  words: RegExp;
  text: string;
  tries: ReadonlyArray<readonly [Slot, string]>;
}> = [
  {
    words: /\b(?:acoged\w*|calid\w*|caluros\w*|hogare\w*|rustic\w*|natural\w*)/,
    text: "Para que se vea más cálido, puedo cambiar uno de estos:",
    tries: [
      ["walls", "pintura_blanco_invierno"],
      ["floor", "porcelanato_beige_60x60"],
      ["floor", "gres_rojo_20x20"],
    ],
  },
  {
    words: /\b(?:luminos\w*|clarit\w*|clar[oa]s?|limpi\w*|ampli\w*|fresc\w*)/,
    text: "Para que se vea más claro, puedo cambiar uno de estos:",
    tries: [
      ["walls", "pintura_blanca"],
      ["walls", "ceramica_blanca_30x60"],
      ["floor", "terrazo_blanco"],
    ],
  },
  {
    words:
      /\b(?:modern\w*|elegant\w*|sobri\w*|industrial\w*|serio|seria|mas oscur\w*|minimalist\w*)/,
    text: "Para ese estilo, puedo cambiar uno de estos:",
    tries: [
      ["walls", "pintura_gris_grafito"],
      ["walls", "ceramica_gris_30x60"],
      ["floor", "hormigon_afinado"],
    ],
  },
];
/** Lo que nunca hace una frase (AGENTS.md): se dice, y se ofrece revisar. */
const OUTWARD = /\b(?:aprueb|aprob|public|envi[ae]|mand[ae]|cotiz|compr[ae])\w*/;
type Slot = "walls" | "floor" | "ceiling";
const WHERE: Record<Slot, string> = { walls: "los muros", floor: "el piso", ceiling: "el cielo" };
const FLOORS = [
  "porcelanato_gris_60x60",
  "porcelanato_beige_60x60",
  "epoxico_gris",
  "gres_rojo_20x20",
];
const WALLS = [
  "ceramica_blanca_20x20",
  "ceramica_blanca_30x60",
  "ceramica_gris_30x60",
  "pintura_blanca",
];

export function nearest(input: NearInput, resolve: Resolver): { text: string; options: Way[] } {
  const { doc, why, inScene } = input;
  const text = plain(input.said);
  const space = input.space ?? spacesOf(doc)[0]?.id;
  const finish = (slot: Slot, key: string): Way[] => {
    if (space === undefined || !inScene) return [];
    const finish = normalFinish({ material: key });
    const ops: FinishOp[] = [{ op: "finish.set", target: `${space}:${slot}`, finish }];
    const command: Command = { verb: "raw", ops: planOps(doc, ops) };
    return [{ label: `${finishName(finish)} en ${WHERE[slot]}`, command }];
  };

  if (OUTWARD.test(text)) {
    return {
      text: "Aprobar, publicar, enviar y cotizar lo hace usted, no yo. ¿Qué quiere ver antes?",
      options: [{ label: "Ver el render", go: "render" }, PIECES],
    };
  }

  const mood = MOODS.find(({ words }) => words.test(text));
  const looks = mood?.tries.flatMap(([slot, key]) => finish(slot, key)) ?? [];
  if (mood && looks.length > 0 && !why) return { text: mood.text, options: looks };

  const pieces = piecesOf(doc);
  const chosen = pieces.filter((piece) => input.selected.some(({ id }) => id === piece.id));
  const named = mentioned(pieces, input.said).filter((piece) => piece.type !== "space");
  const about = (named.length > 0 ? named : chosen).slice(0, MAX);
  const picks = about.map(({ id, name }): Way => ({ label: `Marcar: ${name}`, pick: id }));
  if (why) {
    return { text: why, options: [...picks, PIECES].slice(0, MAX) };
  }

  // Un material a medio nombrar: "algo como granito".
  const ranked = rankMaterials(text).filter(({ score }) => score >= 3);
  const slots: Slot[] = /\b(?:pisos?|suelo)\b/.test(text)
    ? ["floor"]
    : /\b(?:cielos?|techo)\b/.test(text)
      ? ["ceiling"]
      : ["walls", "floor"];
  const materials = ranked
    .slice(0, slots.length === 1 ? 3 : 2)
    .flatMap(({ key }) => slots.flatMap((slot) => finish(slot, key)));
  if (materials.length > 0 && about.length === 0 && !tellsPast(input.said)) {
    return { text: "Eso exacto no lo tengo. Lo más parecido:", options: materials.slice(0, MAX) };
  }

  const [only, another] = about;
  if (only && !another) {
    return {
      text: `Todavía no sé hacer eso con «${only.name}». ¿Qué quiere hacer?`,
      options: [
        ...actions(only, input, resolve),
        { label: "Marcarla para moverla o cambiarla", pick: only.id },
      ].slice(0, MAX),
    };
  }
  if (another) {
    return { text: "Eso todavía no lo sé hacer de una vez. ¿De cuál pieza habla?", options: picks };
  }
  return { text: "¿Qué quiere cambiar?", options: topics(finish, inScene) };
}

/** Lo que cabe, si lo que pidió no cabía. null: no hay nada parecido que ofrecer. */
export function closestWay(
  { doc, view, why, tried = [] }: NearInput,
  resolve: Resolver,
): { text: string; options: Way[] } | null {
  const [command, another] = tried;
  // De varias órdenes juntas no se ofrece una sola: quedaría a medias.
  if (!command || another) return null;
  const found = closest(command, doc, view, resolve);
  if (!found) return null;
  const text = [why, found.differs].filter(Boolean).join(" ");
  return { text, options: [{ label: found.label, command: found.command }] };
}

/** Lo que se le puede hacer con un toque. Solo lo que el cálculo dice que cabe. */
function actions({ id }: Piece, { doc, view }: NearInput, resolve: Resolver): Way[] {
  const options = SIDES.flatMap(([direction, label]): Way[] => {
    const command: Command = { verb: "move_by", id, direction, mm: NUDGE };
    return resolve(doc, command, view).kind === "ops" ? [{ label, command }] : [];
  });
  if (options.length === 0) return [];
  const text = `¿Hacia dónde la corro? Son ${humanMm(NUDGE)}.`;
  return [{ label: "Correrla un poco", next: { text, options } }];
}
const NUDGE = 100;
const SIDES = [
  ["left", "A la izquierda"],
  ["right", "A la derecha"],
  ["up", "Hacia arriba"],
  ["down", "Hacia abajo"],
] as const;
const PIECES: Way = { label: "Ver la lista de piezas", show: "pieces" };

/** Cuando no hay ninguna pista, se parte por el tema. Cada uno lleva a algo concreto. */
function topics(finish: (slot: Slot, key: string) => Way[], inScene: boolean): Way[] {
  const floors = FLOORS.flatMap((key) => finish("floor", key));
  const walls = WALLS.flatMap((key) => finish("walls", key));
  return [
    ...(floors.length > 0
      ? [{ label: "El piso", next: { text: "¿Con qué dejo el piso?", options: floors } }]
      : []),
    ...(walls.length > 0
      ? [{ label: "Los muros", next: { text: "¿Con qué dejo los muros?", options: walls } }]
      : []),
    PIECES,
    ...(inScene
      ? []
      : [{ label: "Los colores y materiales, en la maqueta", go: "maqueta" as const }]),
    { label: "Ver el render", go: "render" },
  ];
}
