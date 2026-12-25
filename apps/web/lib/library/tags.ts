import { brandIn } from "./brands.ts";
import type { Product, ProductTag, Standing } from "./types.ts";

/** Con esto parte la fuente (`source_key`) de un componente propio; después va su huella. */
export const OWN_KEY = "own:";
const WEB_KEY = "web:";

export interface Origin {
  source_key?: string | null;
  source_url: string | null;
  brand: string | null;
  /** Lo que dice la base. Sin la migración, no viene. */
  tag?: string | null;
}

const hostOf = (url: string | null): string | null =>
  /^https?:\/\/([^/?#]+)/i.exec(url ?? "")?.[1]?.toLowerCase() ?? null;

/**
 * La etiqueta de un producto guardado, por su origen. Es la misma regla de la base
 * (`private.catalog_tag`): si cambia una, cambia la otra.
 */
export function tagFor({ source_key = null, source_url, brand, tag }: Origin): ProductTag {
  if (source_key?.startsWith(OWN_KEY)) return tag === "ai" ? "ai" : "own";
  if (!source_key?.startsWith(WEB_KEY) || (brand ?? "").trim() === "") return "file";
  const site = hostOf(source_url);
  return site !== null && site === hostOf(source_key.slice(WEB_KEY.length)) ? "certified" : "file";
}

type Known = Pick<Product, "tag" | "brand" | "name"> & Partial<Pick<Product, "source">>;

/** De aquí salen formas de uso libre (CC0), sin marca. */
const FREE_SITE = "polyhaven.com";

/**
 * Si se puede cambiar. Con marca es un original, haya salido su ficha del fabricante o de un
 * distribuidor. Un archivo que no dice de quién es, o algo "propio" que nombra una marca, queda por
 * confirmar y bloqueado: es más fácil soltarlo después que descubrir que se dibujó un equipo que no existe.
 */
export function standingOf({ tag, brand, name, source }: Known): Standing {
  if (tag === "base") return "base";
  if (tag === "certified" || (tag === "file" && (brand ?? "").trim() !== "")) return "original";
  if (tag === "file") return source?.site === FREE_SITE ? "free" : "unsure";
  return brandIn(name) === null ? tag : "unsure";
}

/** No se le cambia nada, ni en la librería ni en el plano. */
export function isFixed(product: Known): boolean {
  const standing = standingOf(product);
  return standing === "original" || standing === "unsure";
}

/** Lo hizo una persona o la IA: se puede cambiar por partes y sigue siendo un dato por confirmar. */
export const isOwn = (product: Known): boolean =>
  (product.tag === "own" || product.tag === "ai") && !isFixed(product);

/** Sus medidas no se cambian en la librería. En lo bloqueado, solo se completan si faltan. */
export const fixedDims = (product: Known & Pick<Product, "dims">): boolean =>
  product.tag === "own" || product.tag === "ai" || (isFixed(product) && product.dims !== null);
