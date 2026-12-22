import { tokenize } from "../understand/quantities.ts";

const EMPTY = new Set(
  (
    "a al la el lo las los le un una unos unas de del en y o que por para pa con se me mi su es " +
    "esta este esto eso esa ese favor porfa ya aca aqui ahi alla mas"
  ).split(" "),
);

/** "córrela", "corre" y "córralo" son la misma palabra. */
function stem(word: string): string {
  const bare = word.length > 5 ? word.replace(/(?:[mst]e)?l[aeo]s?$/, "") : word;
  return bare.length > 3 ? bare.replace(/(?:es|as|os|[aeos])$/, "") : bare;
}

/** Palabras con contenido de una frase, comparables entre sí. Los números no cuentan. */
export function contentWords(said: string): Map<string, string> {
  const words = new Map<string, string>();
  for (const token of tokenize(said)) {
    if (token.kind === "word" && /^[a-z]+$/.test(token.text) && !EMPTY.has(token.text)) {
      words.set(stem(token.text), token.text);
    }
  }
  return words;
}

/** Parecido entre dos frases, de 0 a 1 (palabras en común sobre el total). */
export function likeness(a: string, b: string): number {
  const left = contentWords(a);
  const right = contentWords(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left.keys()) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared);
}
