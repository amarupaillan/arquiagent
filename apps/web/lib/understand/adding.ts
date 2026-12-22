import type { NewPiece } from "../library/add.ts";
import { plain as words } from "../library/kinds.ts";
import type { InterpretInput } from "./interpret.ts";
import { piecesOf } from "./pieces.ts";
import { readPhrase, wonders } from "./phrase.ts";
import { plain, readingsMm, tokenize } from "./quantities.ts";
import { wallsOf } from "./rooms.ts";
import type { ModelAdd } from "./reply.ts";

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
  const sizes = tokenize(all).flatMap((token) =>
    token.kind === "quantity" ? readingsMm(token) : [],
  );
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
    for (const mm of [width, depth, height]) {
      if (mm !== undefined && !sizes.includes(mm)) {
        problems.push(`No dijo una medida de ${mm} mm: pon solo las que dijo.`);
      }
    }
    const room = add.space_id === undefined ? undefined : input.doc.spaces[add.space_id];
    const space =
      room && ` ${heard.join(" ")} `.includes(` ${words(room.name)} `) ? room.id : undefined;
    return { what, kind, width, depth, height, place: placeOf(add.place, text, input), space };
  });
  if (pieces.some(({ place }) => place.kind === "here") && !input.hit) {
    problems.push('Usaste "here", pero no hay ningún lugar marcado: usa unsaid.');
  }
  for (const { place, space_id } of adds) {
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
function placeOf(
  place: ModelAdd["place"],
  text: string,
  { selected }: InterpretInput,
): NewPiece["place"] {
  switch (place.kind) {
    case "wall":
      return AT_WALL.test(text) || selected.some(({ id }) => id === place.wall_id)
        ? place
        : { kind: "unsaid" };
    case "beside":
      return BY_PIECE.test(text)
        ? { kind: "beside", id: place.id, side: place.side ?? null }
        : { kind: "unsaid" };
    case "over":
      return BY_PIECE.test(text) ? place : { kind: "unsaid" };
    default:
      return place;
  }
}
