import type { SolidWarning } from "@arquiagent/scene-core";

/** Lo que se supuso no es un problema del plano: se cuenta aparte y va al final. */
const ASSUMED = new Set<SolidWarning["code"]>(["CEILING_ASSUMED", "HEIGHT_ASSUMED"]);

export interface Warned {
  text: string;
  /** La pieza que se elige al tocar el aviso. */
  id: string | null;
  assumed: boolean;
}

/** Los avisos de la maqueta como los lee el arquitecto: sin identificadores y sin repetir. */
export function readWarnings(warnings: readonly SolidWarning[]): Warned[] {
  const seen = new Set<string>();
  const all = warnings.map((warning) => ({
    text: withoutIds(warning.message, warning.entity_ids),
    id: warning.entity_ids[0] ?? null,
    assumed: ASSUMED.has(warning.code),
  }));
  return all
    .filter(({ text, id }) => {
      const key = `${text}|${id ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Number(a.assumed) - Number(b.assumed));
}

/** "Los muros w1 y w2 se cruzan" queda en "Los muros se cruzan": cuáles son se ve al tocar. */
function withoutIds(message: string, ids: readonly string[]): string {
  if (ids.length === 0) return message;
  const words = new Set(ids);
  return message
    .split(" ")
    .filter((word, index, all) => {
      if (words.has(word)) return false;
      return !(word === "y" && words.has(all[index - 1] ?? "") && words.has(all[index + 1] ?? ""));
    })
    .join(" ");
}
