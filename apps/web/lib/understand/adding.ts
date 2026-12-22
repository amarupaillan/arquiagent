import type { NewPiece } from "../library/add.ts";
import { plain as words } from "../library/kinds.ts";
import type { InterpretInput } from "./interpret.ts";
import { standingIn } from "./new-wall.ts";
import { mentioned, piecesOf } from "./pieces.ts";
import { readPhrase, wonders } from "./phrase.ts";
import { plain, readingsMm, tokenize } from "./quantities.ts";
import type { ModelAdd } from "./reply.ts";
import { wallsOf } from "./rooms.ts";
import { type Dimension, typicalSize } from "./sizes.ts";
import { isOnSide } from "./which.ts";

/**
 * Comprueba contra la frase lo que el modelo chico quiere agregar: que lo haya pedido, que la pieza
 * y las medidas sean las que dijo, y que el lugar no sea inventado.
 */
export type Adding = { ok: true; pieces: NewPiece[] } | { ok: false; problems: string[] };

const ASKS =
  /^(?:un|una|otr[oa]|dos|tres|cuatro)\b|\b(?:pon|agreg|coloc|met[ae]|anad|sum[ae]|quier|quisier|necesit|dibuj|falt|instal|deja|haz|hag|incorpor|trae|traig|vaya|va[ns]?\b)/;
const AT_WALL = /\b(?:muro|pared|murall|tabique|fondo|esquina|rincon)/;
const BY_PIECE =
  /\b(?:lad(?:o|ito)\b|junto|derech|izquierd|entre|sobre|encima|arriba|abajo|debajo|frente|cerca|despues|antes|pegad|siguiente|continuacion)/;
const IN_MIDDLE = /\b(?:medio|centro|central|mitad|isla)/;
const WALL_SIDE =
  /\b(?:muro|pared|muralla|tabique)(?: de| del| la| el){0,2} (derech|izquierd|arriba|abajo|fondo)/g;
const SIDES = {
  derech: ["right", "de la derecha"],
  izquierd: ["left", "de la izquierda"],
  arriba: ["up", "de arriba"],
  fondo: ["up", "del fondo"],
  abajo: ["down", "de abajo"],
} as const;
/** Con esto dijo cuál de dos iguales. */
const WHICH =
  /\b(?:derech|izquierd|arriba|abajo|fondo|primer|segund|ultim|grande|chic|principal|otr[oa])/;
/** Lavaplatos, lavamanos, lavavasos: uno o varios se dicen igual. */
const SAME_IN_PLURAL = /^lava/;
const NUMBERS: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  otro: 1,
  otra: 1,
  par: 2,
  dos: 2,
  tres: 3,
  cuatro: 4,
  "1": 1,
  "2": 2,
  "3": 3,
  "4": 4,
};
/** "Freidoras" y "freidora" son la misma palabra. */
const STEM = 4;
const MIN_WORD = 4;

export function checkAdds(adds: readonly ModelAdd[], input: InterpretInput): Adding {
  // Lo que contesta a una pregunta completa lo que había pedido antes.
  const all = [input.asked, input.said].filter(Boolean).join(" . ");
  const text = plain(all);
  const { refused, clauses } = readPhrase(input.said, piecesOf(input.doc));
  if ((refused && clauses.length === 0) || !ASKS.test(text)) {
    return no("No pidió agregar nada: deja add vacío.");
  }
  if (!input.asked && wonders(input.said)) return no("Está preguntando, no pidiendo.");

  const heard = words(all).split(" ");
  const quantities = tokenize(all).flatMap((token) => (token.kind === "quantity" ? [token] : []));
  const problems: string[] = [];
  const pieces = adds.map((add): NewPiece => {
    const { what, kind, width, depth, height } = add;
    const strange = words(what)
      .split(" ")
      .filter((word) => word.length >= MIN_WORD)
      .filter((word) => !heard.some((other) => other.startsWith(word.slice(0, STEM))));
    if (strange.length > 0) {
      problems.push(`what tiene que llevar las palabras que usó él: no dijo "${strange[0]}".`);
    }
    for (const [dimension, mm] of Object.entries({ width, depth, height })) {
      if (mm === undefined) continue;
      const usual = typicalSize("equipment", dimension as Dimension);
      const read = quantities
        .map((quantity) => readingsMm(quantity))
        .filter((readings) => readings.includes(mm))
        .map((readings) => {
          const common = readings.filter((one) => !usual || (one >= usual.min && one <= usual.max));
          return common.length > 0 ? common : readings;
        });
      if (read.length === 0) {
        problems.push(`No dijo una medida de ${mm} mm: pon solo las que dijo.`);
      } else if (!read.some(([first, ...more]) => first === mm && more.length === 0)) {
        const [first = []] = read;
        problems.push(
          `Esa medida puede ser ${first.join(" o ")} mm: deja add vacío y pregúntale cuál.`,
        );
      }
    }
    const room = add.space_id === undefined ? undefined : input.doc.spaces[add.space_id];
    const space =
      room && ` ${heard.join(" ")} `.includes(` ${words(room.name)} `) ? room.id : undefined;
    if (space !== undefined && twinRoom(space, text, input)) {
      problems.push(`Hay más de un recinto "${room?.name}": deja add vacío y pregúntale cuál.`);
    }
    return { what, kind, width, depth, height, place: placeOf(add.place, text, input), space };
  });
  if (pieces.some(({ place }) => place.kind === "here") && !input.hit) {
    problems.push('Usaste "here", pero no hay ningún lugar marcado: usa unsaid.');
  }
  problems.push(...wrongCount(adds, heard, Boolean(input.asked)));
  for (const { place, space_id } of adds) {
    problems.push(...wrongPlace(place, all, text, adds, input));
    if (place.kind === "wall" && space_id !== undefined) {
      const walls = wallsOf(input.doc, space_id, input.view).map(({ id }) => id);
      if (walls.length > 0 && !walls.includes(place.wall_id)) {
        problems.push(
          `"${place.wall_id}" no es de ese recinto: los suyos son ${walls.join(", ")}.`,
        );
      }
    }
    if (place.kind === "wall" && !input.doc.walls[place.wall_id]) {
      problems.push(`No hay ningún muro "${place.wall_id}".`);
    }
    if ((place.kind === "beside" || place.kind === "over") && !input.doc.equipment[place.id]) {
      problems.push(`No hay ningún equipo "${place.id}".`);
    }
  }
  return problems.length > 0
    ? { ok: false, problems: [...new Set(problems)] }
    : { ok: true, pieces };
}

const no = (problem: string): Adding => ({ ok: false, problems: [problem] });

/** Un lugar que no dijo se pregunta: así no queda donde se le ocurrió a la IA. */
function placeOf(place: ModelAdd["place"], text: string, input: InterpretInput): NewPiece["place"] {
  switch (place.kind) {
    case "wall":
      return AT_WALL.test(text) || chose(input, place.wall_id) ? place : { kind: "unsaid" };
    case "middle":
      return IN_MIDDLE.test(text) ? place : { kind: "unsaid" };
    case "beside":
    case "over":
      if (!BY_PIECE.test(text) || twinPiece(place.id, text, input)) return { kind: "unsaid" };
      return place.kind === "over"
        ? place
        : { kind: "beside", id: place.id, side: place.side ?? null };
    default:
      return place;
  }
}

const chose = ({ selected }: InterpretInput, id: string): boolean =>
  selected.some((item) => item.id === id);

/** Otro recinto se llama igual y no dijo ni tiene elegido cuál. */
function twinRoom(id: string, text: string, input: InterpretInput): boolean {
  const { doc, view } = input;
  if (chose(input, id) || standingIn(doc, view)?.space === id || WHICH.test(text)) return false;
  const name = words(doc.spaces[id]?.name ?? "");
  return Object.values(doc.spaces).some((other) => other.id !== id && words(other.name) === name);
}

function twinPiece(id: string, text: string, input: InterpretInput): boolean {
  const { doc } = input;
  if (chose(input, id) || WHICH.test(text)) return false;
  const name = words(doc.equipment[id]?.label ?? "");
  return Object.values(doc.equipment).some(
    (other) => other.id !== id && words(other.label) === name,
  );
}

/** El muro o la pieza que eligió el modelo no es lo que nombró la frase. */
function wrongPlace(
  place: ModelAdd["place"],
  all: string,
  text: string,
  adds: readonly ModelAdd[],
  input: InterpretInput,
): string[] {
  const { doc, view } = input;
  if (place.kind === "wall") {
    const wall = piecesOf(doc).find(({ id }) => id === place.wall_id);
    const said = [...text.matchAll(WALL_SIDE)].map(([, side]) => SIDES[side as keyof typeof SIDES]);
    if (!wall || said.length === 0 || chose(input, place.wall_id)) return [];
    const seen = Object.keys(doc.spaces).flatMap((space) =>
      wallsOf(doc, space, view).flatMap(({ id, side }) => (id === wall.id ? [side] : [])),
    );
    const right = said.some(([side]) => seen.includes(side) || isOnSide(wall, side, { doc, view }));
    return right ? [] : [`"${wall.id}" no es el muro ${said[0]?.[1]}: revisa cuál es.`];
  }
  if (place.kind !== "beside" && place.kind !== "over") return [];
  if (chose(input, place.id)) return [];
  // Lo que se agrega también puede estar ya en el plano: ese nombre no dice al lado de qué.
  const fresh = adds.map(({ what }) => what).join(" ");
  const equipment = piecesOf(doc).filter(({ type }) => type === "equipment");
  const named = mentioned(equipment, all).filter((piece) => mentioned([piece], fresh).length === 0);
  if (named.length === 0 || named.some(({ id }) => id === place.id)) return [];
  return [`No nombró "${place.id}", sino ${named.map(({ id }) => `"${id}"`).join(" o ")}.`];
}

/** "Un mesón" es uno; "dos freidoras", dos; "unas sillas" no dice cuántas. */
function wrongCount(
  adds: readonly ModelAdd[],
  heard: readonly string[],
  answering: boolean,
): string[] {
  const groups = new Map<string, number>();
  for (const { what } of adds) groups.set(words(what), (groups.get(words(what)) ?? 0) + 1);
  return [...groups].flatMap(([what, count]) => {
    const stem = what.split(" ")[0]?.slice(0, STEM) ?? "";
    const numbers: number[] = [];
    let many = false;
    heard.forEach((word, at) => {
      if (stem === "" || !word.startsWith(stem)) return;
      const [far = "", near = ""] = [heard[at - 2] ?? "", heard[at - 1] ?? ""];
      const number = NUMBERS[near] ?? (near === "de" ? NUMBERS[far] : undefined);
      if (number !== undefined) numbers.push(number);
      else if (word.endsWith("s") && !SAME_IN_PLURAL.test(word)) many = true;
    });
    const said = numbers.reduce((sum, number) => sum + number, 0);
    // La pregunta que contesta puede repetir "una freidora": sigue siendo la misma.
    if (count === said || (answering && count === Math.max(...numbers))) return [];
    if (said > 0) return [`Pidió ${said} "${what}", no ${count}.`];
    if (count === 1 && !many) return [];
    return [`No dijo cuántas "${what}" quiere: deja add vacío y pregúntale.`];
  });
}
