import { publicUrl, siteOf } from "../library/sites.ts";

/** Cómo se entra a un portal y por dónde se empieza a mirar. Es código, no algo que decida un modelo. */
export interface Recipe {
  /** Como en la lista de empresas: "rational-online.com". */
  site: string;
  name: string;
  /** Marca de todo lo que hay ahí. Con ella el producto queda como de marca y no se modifica. */
  brand: string;
  /** Página donde se ingresa. */
  login: string;
  /** Únicos orígenes donde se puede escribir la clave. */
  origins: readonly string[];
  /** Páginas desde donde se busca, ya con la sesión abierta. */
  start: readonly string[];
  /** Alguien ya entró con una cuenta de verdad y esta receta sirvió. */
  proven: boolean;
}

/**
 * Las direcciones de Rational son las públicas (docs/partes/libreria-cuentas.md). Nadie ha entrado
 * todavía con una cuenta: la primera visita puede decir que falta un origen o una página de partida.
 */
const RECIPES: readonly Recipe[] = [
  {
    site: "rational-online.com",
    name: "Rational",
    brand: "Rational",
    login: "https://portal.rational-online.com/",
    origins: ["https://portal.rational-online.com"],
    start: ["https://portal.rational-online.com/", "https://toolbox.rational-online.com/"],
    proven: false,
  },
];

export const allRecipes = (): readonly Recipe[] => RECIPES;
export const recipeFor = (site: string): Recipe | null =>
  RECIPES.find((item) => item.site === site) ?? null;

/**
 * Qué direcciones se pueden abrir. Las pruebas usan otro, porque su portal de mentira vive en este mismo
 * computador, que la app nunca abre.
 */
export interface Reach {
  /** null: no se abre. */
  open(raw: string, base?: string): URL | null;
}
export const reachOf = (site: string): Reach => ({
  open: (raw, base) => {
    const url = publicUrl(raw, base);
    return url && siteOf(url) === site ? url : null;
  },
});
