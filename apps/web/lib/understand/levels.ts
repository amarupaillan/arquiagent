import type { Command, Direction } from "@arquiagent/plan-contract";
import { interiorRooms, pointInPolygon } from "@arquiagent/plan-core";

import { textOf } from "./new-wall.ts";
import { tellsPast, wonders } from "./phrase.ts";
import { nameTokens, onScreen, type Point } from "./pieces.ts";
import { type Quantity, readingsMm, toMm } from "./quantities.ts";
import type { WorksInput, WorksOrder } from "./services.ts";

/**
 * El piso a distintas alturas, sin IA: "ese sector está 15 cm más arriba", "pon una rampa que suba 20
 * a la derecha", "dale 2 % de caída hacia la canaleta". Se sacan de la frase las partes que se
 * entienden; si sobra una palabra, no contesta.
 */
type SetFloor = Extract<Command, { verb: "set_floor" }>;
type Place = SetFloor["at"];
type Change = SetFloor["to"];

const FLOOR = "(?:piso|suelo|sector|zona|parte|area|nivel|desnivel)";
const ABOUT = new RegExp(`\\b(?:${FLOOR}|rampa|gradas?|escalon(?:es)?|peldanos?)\\b`);
const UP =
  /\b(?:mas (?:arriba|alt[oa])|suba|sube|subir|subel[oa]|levant[a-z]*|elev[a-z]*|alz[a-z]*)\b/;
const DOWN = /\b(?:mas (?:abajo|baj[oa])|baj(?:a|e|ar|al[oa]|en)|hund[a-z]*)\b/;
/** "Súbela", "bájalo", "déjalos": habla de algo que ya está dicho o elegido. */
const CLITIC = /\b(?:sub|baj|levant|alz|elev|dej|pon|hund)[a-z]*l[oa]s?\b/;
/** Palabras que solo pueden ser del piso; "esa parte" también puede ser de lo elegido. */
const FLOOR_ONLY =
  /\b(?:piso|suelo|sector|nivel|desnivel|rampa|gradas?|escalon(?:es)?|peldanos?|canaleta)\b/;
const EVEN =
  /\b(?:parej[oa]|al (?:mismo )?nivel(?: (?:del|que el) resto)?|sin (?:desnivel|rampa|gradas|caida))\b/;
const SIDE = "(derech[ao]|izquierd[ao]|(?:de )?arriba|(?:de )?abajo|(?:del )?fondo)";
const TOWARD = new RegExp(`\\bhacia (?:el |la )?${SIDE}\\b`);
const MOVES =
  /\b(?:sub(?:a|e|ir|el[oa])|baj(?:a|e|ar|al[oa]|en)|levant[a-z]*|elev[a-z]*|alz[a-z]*|hund[a-z]*)\b/;
const REST =
  /\b(?:que|respecto (?:de|a)|con respecto a) ?(?:el|l|lo)? ?(?:resto|demas)(?: del piso)?\b/;
const HERE = /\b(?:aca|aqui|ahi|alli|est[ae]|es[ae])\b/;
const REFUSES = /\b(?:no|ni|nunca|tampoco)\b/;
const FILLER = new RegExp(
  "\\b(?:oye|mira|ya|ahora|tambien|por favor|porfa|quiero|necesito|que|haz|hac|hag[ao]|pon|pong[ao]|ponle|" +
    "agreg[a-z]*|coloc[a-z]*|dej[a-z]*|dale|dar|esta|va|vaya|queda|quede|quedar|tiene|tenga|con|hay|" +
    `${FLOOR}|un|una|el|la|los|las|lo|de|del|a|al|en|todo|toda|y|por)\\b`,
  "g",
);

const SIDES: ReadonlyArray<[RegExp, Direction]> = [
  [/derech/, "right"],
  [/izquierd/, "left"],
  [/arriba|fondo/, "up"],
  [/abajo/, "down"],
];
const sideOf = (words: string | undefined): Direction | undefined =>
  words === undefined ? undefined : SIDES.find(([word]) => word.test(words))?.[1];

export function readLevels(input: WorksInput): WorksOrder | null {
  const { said, taught = null } = input;
  if (/[?¿]/.test(said) || tellsPast(said) || wonders(said)) return null;
  // "Por ciento" se leería como un cien.
  const { text, quantities } = textOf(said.replace(/\bpor ciento\b/gi, "%"));
  const falls = /\b(?:caida|pendiente|cae|caiga)\b/.test(text) && /\bcanaleta\b|%/.test(text);
  if (REFUSES.test(text) || !(ABOUT.test(text) || falls)) return null;

  // "Súbela 15 cm del piso" habla de una altura, y lo elegido no es el piso.
  const picked = input.selected.some(({ type }) => type !== "level" && type !== "space");
  if (/#\d+ del? (?:piso|suelo)\b/.test(text)) return null;
  if (picked && (CLITIC.test(text) || !FLOOR_ONLY.test(text)) && !falls) return null;

  let rest = ` ${text.replace(/[.,;!¡]/g, " ").replace(/\s+/g, " ")} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const found = pattern.exec(rest);
    if (found) rest = rest.replace(found[0], " ").replace(/\s+/g, " ");
    return found;
  };
  const quantity = (index: string | undefined): Quantity | undefined =>
    index === undefined ? undefined : quantities[Number(index)];

  take(REST);
  const toward = falls ? undefined : sideOf(take(TOWARD)?.[1]);
  let changes: Change[];
  let depths: number[] = [];
  const isRamp = /\brampa\b/.test(rest);
  const isSteps = /\b(?:gradas?|escalon(?:es)?|peldanos?)\b/.test(rest);
  if (falls) {
    const percent = quantity(take(/ (?:de |un )?#(\d+) %/)?.[1]);
    if (percent?.unit) return null;
    take(/ (?:hacia|a) (?:la )?canaleta\b/);
    take(/\b(?:caida|pendiente|cae|caiga)\b/);
    changes = [{ kind: "fall", ...(percent ? { percent: percent.value } : {}) }];
  } else if (take(EVEN)) {
    changes = [{ kind: "flat", mm: 0 }];
  } else {
    const deep = quantity(
      take(/ de #(\d+) de (?:largo|fondo)\b/)?.[1] ??
        take(/ (?:los (?:primeros |ultimos )?|una franja de )#(\d+)(?= )/)?.[1],
    );
    if (deep) {
      const mm = toMm(deep, { taught });
      if (mm === null) return null;
      depths = [mm];
    }
    const count = isSteps
      ? (quantity(take(/ #(\d+) (?:gradas|escalones|peldanos)\b/)?.[1])?.value ??
        (take(/ una? (?:grada|escalon|peldano)\b/) ? 1 : undefined))
      : undefined;
    if (count !== undefined && !Number.isInteger(count)) return null;
    take(/\b(?:rampa|gradas?|escalon(?:es)?|peldanos?)\b/);
    const each = take(/ de #(\d+) cada un[oa]\b/)?.[1];
    if (each !== undefined && count === undefined) return null;
    // "Sube 5" es desde donde está; "está 5 más arriba" y "súbelo a 5", desde el resto del piso.
    const absolute = /\bmas\b| a #\d/.test(rest) || !MOVES.test(rest);
    const [up, down] = [take(UP), take(DOWN)];
    // Una rampa o una grada sin más, sube; un piso, hay que decirlo.
    if ((up && down) || (!up && !down && !isRamp && !isSteps)) return null;
    const rise = quantity(each ?? take(/ (?:de |en |a )?#(\d+)(?: de alto)?(?= )/)?.[1]);
    if (!rise) return null;
    const known = toMm(rise, { taught });
    const heights = (known === null ? readingsMm(rise, { min: 10, max: 2000 }) : [known]).map(
      (mm) => mm * (down ? -1 : 1) * (each === undefined ? 1 : (count ?? 1)),
    );
    if (heights.length === 0) return null;
    const way = toward ? { toward } : {};
    changes = heights.map((mm): Change =>
      isRamp
        ? { kind: "ramp", mm, ...way }
        : isSteps
          ? { kind: "steps", mm, ...(count ? { count } : {}), ...way }
          : { kind: absolute ? "flat" : "shift", mm },
    );
    if (toward && !isRamp && !isSteps) return null;
  }

  const side = sideOf(
    take(
      new RegExp(
        ` (?:(?:a|en|de|al|por) )?(?:(?:el|la) )?(?:(?:lado|parte|mitad|zona|sector|franja|costado) )?(?:de )?(?:la |el )?${SIDE}(?= )`,
      ),
    )?.[1],
  );
  const here = take(HERE) !== null;
  rest = rest.replace(FILLER, " ").trim();
  if (/#/.test(rest)) return null;

  const level = input.selected.find((item) => item.type === "level");
  if (level && side === undefined && rest === "") {
    const at: Place = { kind: "level", id: level.id };
    return orderOf(
      changes.map((to) => ({ verb: "set_floor", at, to })),
      "¿Cuánto es?",
    );
  }
  const spots = spotsFor(rest, input);
  if (spots === null) return null;
  const floors = (
    sides: ReadonlyArray<Direction | undefined>,
    deep: readonly number[],
  ): SetFloor[] =>
    spots.flatMap((at) =>
      sides.flatMap((side) =>
        (deep.length > 0 && side ? deep : [undefined]).flatMap((depth) =>
          changes.map((to): SetFloor => ({
            verb: "set_floor",
            at: {
              kind: "room",
              at,
              ...(side ? { side } : {}),
              ...(depth === undefined ? {} : { depth }),
            },
            to,
          })),
        ),
      ),
    );
  if (spots.length > 1) return orderOf(floors([side], depths), "¿En cuál recinto?");
  if (changes.length > 1) return orderOf(floors([side], depths), "¿Cuánto es?");
  const [change] = changes;
  const strip = change?.kind === "ramp" || change?.kind === "steps";
  const even = change?.kind === "flat" && change.mm === 0;
  if (side === undefined && !even && change?.kind !== "fall" && (strip || here)) {
    const near = input.hit ? nearSides(input, input.hit.point) : [];
    return strip
      ? orderOf(
          floors(near.length > 0 ? near : ["left", "right", "up", "down"], depths),
          "¿En qué lado del recinto va?",
        )
      : orderOf(
          floors(near.length > 0 ? [undefined, ...near] : ["left", "right", "up", "down"], depths),
          "¿Qué parte del piso?",
        );
  }
  if (strip && depths.length === 0) {
    return orderOf(floors([side], stripDepths(change)), "¿Cuánto avanza?");
  }
  return orderOf(floors([side], depths), "¿Cuál?");
}

const orderOf = (commands: SetFloor[], text: string): WorksOrder | null =>
  commands.length === 0 || commands.length > 4
    ? null
    : commands.length === 1
      ? { kind: "clear", commands }
      : { kind: "ask", text, commands };

/** Largos que se ofrecen. Solo opciones: el largo no se decide por la persona. */
function stripDepths(change: Extract<Change, { kind: "ramp" | "steps" }>): number[] {
  if (change.kind === "ramp") return [1000, 1500, 2000];
  const count = change.count ?? Math.max(1, Math.round(Math.abs(change.mm) / 170));
  return [280 * count, 300 * count, 350 * count];
}

/** Un punto dentro de cada recinto del que puede estar hablando. null: nombra algo que no es un recinto. */
function spotsFor(name: string, { doc, selected, hit }: WorksInput): Point[] | null {
  if (name !== "") {
    const words = nameTokens(name);
    const spaces = Object.values(doc.spaces).filter((space) => {
      const own = nameTokens(space.name);
      return words.length > 0 && words.every((word) => own.includes(word));
    });
    return spaces.length === 0 || name.split(" ").length > words.length + 1
      ? null
      : spaces.map(({ anchor }) => ({ x: anchor.x, y: anchor.y }));
  }
  const space = selected.find((item) => item.type === "space");
  const anchor = space && doc.spaces[space.id]?.anchor;
  if (hit) return [{ x: hit.point.x, y: hit.point.y }];
  if (anchor) return [{ x: anchor.x, y: anchor.y }];
  const rooms = interiorRooms(doc);
  // Sin un recinto cerrado, quien resuelve explica qué falta.
  return rooms.length === 0 ? [{ x: 0, y: 0 }] : rooms.map(({ polygon }) => insideOf(polygon));
}

/** Un punto cualquiera de adentro, aunque el recinto sea una L. */
function insideOf(polygon: readonly Point[]): Point {
  const mean = (points: readonly Point[]): Point => ({
    x: Math.round(points.reduce((sum, p) => sum + p.x, 0) / points.length),
    y: Math.round(points.reduce((sum, p) => sum + p.y, 0) / points.length),
  });
  const corners = polygon.map((p, i) =>
    mean([p, polygon[(i + 1) % polygon.length] ?? p, polygon[(i + 2) % polygon.length] ?? p]),
  );
  return [mean(polygon), ...corners].find((p) => pointInPolygon(p, polygon)) ?? mean(polygon);
}

/** A lo ancho y a lo alto, el lado del recinto que queda más cerca de donde tocó. */
function nearSides({ doc, view }: WorksInput, point: Point): Direction[] {
  const room = interiorRooms(doc).find(({ polygon }) => pointInPolygon(point, polygon));
  if (!room) return [];
  const seen = (p: Point): Point => onScreen({ x: 0, y: 0 }, p, view);
  const at = seen(point);
  const [xs, ys] = [room.polygon.map((p) => seen(p).x), room.polygon.map((p) => seen(p).y)];
  return [
    at.x < (Math.min(...xs) + Math.max(...xs)) / 2 ? "left" : "right",
    at.y < (Math.min(...ys) + Math.max(...ys)) / 2 ? "up" : "down",
  ];
}
