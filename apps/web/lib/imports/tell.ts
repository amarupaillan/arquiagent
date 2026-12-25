import type { ReplyDetails } from "../plans/state";
import type { ImportPiece, Reading } from "./contract";

/** Lo que se le cuenta a la persona de una lectura, en la vista previa y en la conversación. */

const KINDS: Record<ImportPiece["kind"], readonly [string, string]> = {
  wall: ["muro", "muros"],
  door: ["puerta", "puertas"],
  window: ["ventana", "ventanas"],
  pass: ["paso", "pasos"],
  equipment: ["equipo", "equipos"],
  column: ["pilar", "pilares"],
  furniture: ["mueble", "muebles"],
  plant: ["planta", "plantas"],
  room: ["nombre de recinto", "nombres de recinto"],
};
export const kindName = (kind: ImportPiece["kind"]): string => {
  const [one] = KINDS[kind];
  return one.charAt(0).toUpperCase() + one.slice(1);
};

/** "12 muros, 3 puertas y 8 equipos". */
export function countOf(pieces: readonly Pick<ImportPiece, "kind">[]): string {
  const parts = (Object.keys(KINDS) as Array<ImportPiece["kind"]>).flatMap((kind) => {
    const count = pieces.filter((piece) => piece.kind === kind).length;
    return count === 0 ? [] : [`${count} ${KINDS[kind][count === 1 ? 0 : 1]}`];
  });
  return parts.length < 2
    ? (parts[0] ?? "nada")
    : `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}`;
}

/** "Importé cocina.pdf, página 2, solo una parte". */
export function saidOf(fileName: string, reading: Reading, part: boolean): string {
  const page =
    reading.kind === "pdf" || reading.pages.length > 1 ? `, página ${reading.page + 1}` : "";
  return `Importé ${fileName}${page}${part ? ", solo una parte" : ""}`;
}

export const understoodOf = (reading: Reading, pieces: readonly ImportPiece[]): string =>
  `Leí el dibujo y encontré ${countOf(pieces)}. ${reading.scale?.text ?? ""}`.trim();

const comma = (mm: number): string =>
  new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(
    mm / 1000,
  );

/** Cotas escritas que no miden lo que dicen. Es lo primero que hay que mirar. */
export const wrongDims = (reading: Reading): string[] =>
  reading.dims.flatMap((dim) =>
    dim.ok ? [] : [`Una cota dice ${dim.text} y en el dibujo mide ${comma(dim.measured)} m.`],
  );

const LIST_MAX = 40;
const DIMS_MAX = 80;

/** Una lista larga se corta y lo dice: callarlo haría creer que no hay más. */
function capped(items: readonly string[]): string[] {
  const all = [...new Set(items)];
  if (all.length <= LIST_MAX) return all;
  return [...all.slice(0, LIST_MAX - 1), `Y ${all.length - LIST_MAX + 1} cosas más.`];
}

/** `open`: lo escrito que nadie contestó todavía. */
export function detailsOf(
  reading: Reading,
  doubts: readonly ImportPiece[],
  open: Reading["questions"] = reading.questions,
): ReplyDetails {
  const dims = reading.dims.filter((dim) => dim.mm > 0 && dim.text.trim() !== "");
  return {
    measurements: [...dims]
      .sort((a, b) => Number(a.ok) - Number(b.ok))
      .slice(0, DIMS_MAX)
      .map((dim) => ({
        text: dim.text.slice(0, 60),
        mm: dim.mm,
        what: "cota escrita en el dibujo",
        sure: true,
        fits: dim.ok,
        target: { kind: "other" as const },
        check: { status: dim.ok ? ("ok" as const) : ("mismatch" as const), actual: dim.measured },
      })),
    assumptions: capped(doubts.map(doubtText)),
    questions: [],
    warnings: capped([
      ...wrongDims(reading),
      ...reading.notes,
      ...open.map((question) => question.text),
    ]),
    lessons: [],
  };
}

/** "Equipo: no encontré su nombre." */
export function doubtText(piece: ImportPiece): string {
  const name = piece.name || kindName(piece.kind);
  const why = piece.why.trim() || "revíselo";
  return `${name}: ${why.replace(/\.$/, "")}.`;
}
