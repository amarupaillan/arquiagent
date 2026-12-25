import { loadSkills } from "./knowledge.ts";
import { plain } from "./quantities.ts";

/**
 * Las líneas de `leer-plano-glosario` que explican algo de lo escrito. Entero no cabe en un pedido y
 * casi todo sobra: se busca palabra por palabra, sin preguntarle a la IA.
 */
const MAX = 12;

export async function glossaryFor(written: readonly string[], root?: string): Promise<string[]> {
  const [text = ""] = await loadSkills(["leer-plano-glosario"], root);
  const exact = written.map((one) => ` ${bare(one)} `);
  const lower = exact.map(plain);
  return entries(text)
    .filter(({ terms }) =>
      terms.some((term) => {
        // Una sigla exige mayúsculas: "ac" dentro de una frase no es agua caliente.
        const acronym = term === term.toUpperCase();
        const sought = ` ${acronym ? term : plain(term)} `;
        return (acronym ? exact : lower).some((one) => ` ${one.trim()} `.includes(sought));
      }),
    )
    .slice(0, MAX)
    .map(({ line }) => line);
}

function entries(text: string): Array<{ terms: string[]; line: string }> {
  return [...text.matchAll(/^\| (?!Escrito |---)(.+?) \| (.+?) \|$/gm)].map(
    ([, terms = "", meaning = ""]) => ({
      terms: terms.split(",").map(bare),
      line: `${terms}: ${meaning}`,
    }),
  );
}

/** "N.P.T. +0.15" y "NPT" se buscan igual: sin puntos entre letras ni otros signos. */
const bare = (text: string): string =>
  text
    .replace(/(?<=(?<!\p{L})\p{L})\.(?=\p{L}(?!\p{L})|\s|$)/gu, "")
    .replace(/[^\p{L}\d/]+/gu, " ")
    .trim();
