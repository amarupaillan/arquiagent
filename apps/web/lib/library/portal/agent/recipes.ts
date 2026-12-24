import { publicUrl, siteOf } from "../../sites.ts";
import { brandOfSite, type Supplier } from "../../suppliers.ts";
import type { AccountView } from "../vault.ts";

/** Cómo se entra a un portal y por dónde se empieza a mirar. Es código, no algo que decida un modelo. */
export interface Recipe {
  /** Marca de lo que hay ahí. Con ella el producto queda como de marca. */
  brand: string;
  /** Página donde se ingresa. */
  login: string;
  /** Únicos orígenes donde se puede escribir la clave. */
  origins: readonly string[];
  /** Páginas desde donde se busca, ya con la sesión abierta. */
  start: readonly string[];
}

/**
 * Otras páginas donde cada empresa tiene sus archivos. La de Rational es pública y nadie ha entrado todavía
 * con una cuenta (docs/partes/libreria-cuentas.md).
 */
const ALSO: Readonly<Record<string, readonly string[]>> = {
  "rational-online.com": ["https://toolbox.rational-online.com/"],
};

/** La clave se escribe solo en el origen de la página que indicó la persona. null: falta esa página. */
export function recipeOf(
  { site, name }: Supplier,
  { login, catalog }: Pick<AccountView, "login" | "catalog">,
): Recipe | null {
  const page = login === null ? null : publicUrl(login);
  if (!page) return null;
  return {
    brand: brandOfSite(site) ?? name,
    login: page.href,
    origins: [page.origin],
    start: [...(catalog ? [catalog] : []), page.href, ...(ALSO[site] ?? [])],
  };
}

/**
 * Qué direcciones se pueden abrir. Las pruebas usan otro, porque su portal de mentira vive en este mismo
 * computador, que la app nunca abre.
 */
export interface Reach {
  /** null: no se abre. */
  open(raw: string, base?: string): URL | null;
}
/** El sitio de la empresa y la página de ingreso, que puede estar en otro. */
export const reachOf = (site: string, login: string | null): Reach => {
  const entry = login === null ? null : publicUrl(login)?.origin;
  return {
    open: (raw, base) => {
      const url = publicUrl(raw, base);
      return url && (siteOf(url) === site || url.origin === entry) ? url : null;
    },
  };
};
