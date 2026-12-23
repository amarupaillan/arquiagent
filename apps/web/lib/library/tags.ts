import type { Product, ProductTag } from "./types.ts";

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

/** Sus medidas no se cambian en la librería. En uno de marca, solo se completan si faltan. */
export const fixedDims = ({ tag, dims }: Pick<Product, "tag" | "dims">): boolean =>
  tag === "own" || tag === "ai" || (tag === "certified" && dims !== null);
