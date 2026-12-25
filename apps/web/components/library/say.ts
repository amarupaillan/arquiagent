import { classifyEquipment, componentWords } from "@arquiagent/plan-core";

import { plain } from "../../lib/library/kinds";
import type { Estimate, FoundPrice } from "../../lib/library/price";
import type { Quote } from "../../lib/library/quote";
import { standingOf } from "../../lib/library/tags";
import type {
  Candidate,
  Dims,
  Family,
  Product,
  ProductFact,
  Standing,
} from "../../lib/library/types";
import type { SearchResult } from "../../lib/library/store";
import type { Unsure } from "../../lib/library/supplier-store";

/** Palabras de la librería: qué se dice en cada caso, aparte del dibujo para poder probarlo. */

/** Aquí y no en un componente: también la usan las páginas del servidor. */
export const productPath = (id: string): string => `/libreria/${encodeURIComponent(id)}`;

export const FAMILY_NAMES: Record<Family, string> = {
  equipment: "Equipos",
  furniture: "Muebles",
  lighting: "Iluminación",
  decoration: "Decoración",
};

export const MOUNT_NAMES = {
  floor: "En el piso",
  counter: "Sobre un mesón",
  wall: "En el muro",
  ceiling: "Colgado del cielo",
} as const;

const cm = (mm: number): string => String(Math.round(mm) / 10).replace(".", ",");

/** Ancho × fondo × alto, en centímetros. */
export const dimsText = (dims: Dims | null): string =>
  dims ? `${cm(dims.w)} × ${cm(dims.d)} × ${cm(dims.h)} cm` : "Sin medidas";

/** Marca y modelo, o quién la hizo. */
export const makerOf = ({
  generic,
  tag,
  brand,
  model,
  source,
}: Pick<Product, "generic" | "tag" | "brand" | "model" | "source">): string =>
  generic
    ? "Genérica"
    : tag === "own"
      ? "Hecho aquí"
      : tag === "ai"
        ? "Hecho por la IA"
        : [brand, model].filter(Boolean).join(" ") || (source?.site ?? "Sin marca");

export type Tone = "plain" | "good" | "doubt" | "bad" | "blue";
export interface TagText {
  tone: Tone;
  text: string;
  /** No se modifica: va con un candado. */
  locked?: true;
}

/** Para filtrar por lo que se puede editar. */
export const STANDING_NAMES: Record<Standing, string> = {
  original: "Originales de marca · no se editan",
  unsure: "Por confirmar · no se editan",
  own: "Propios · se editan",
  ai: "Hechos por la IA · se editan",
  free: "Modelos libres · se editan",
  base: "Genéricos · se editan",
};

/** Qué es un producto, y si se puede cambiar. Lo que lleva candado no se modifica. */
export function originTag(product: Pick<Product, "tag" | "brand" | "name" | "source">): TagText {
  switch (standingOf(product)) {
    case "original":
      return {
        // Verde: la ficha es del propio fabricante.
        tone: product.tag === "certified" ? "good" : "plain",
        text: ["Original", product.brand].filter(Boolean).join(" "),
        locked: true,
      };
    case "unsure":
      return { tone: "doubt", text: "Origen por confirmar", locked: true };
    case "own":
      return { tone: "blue", text: "Propio, editable" };
    case "ai":
      return { tone: "blue", text: "Hecho por la IA, editable" };
    case "free":
      return { tone: "plain", text: "Modelo libre" };
    case "base":
      return { tone: "plain", text: "Genérico, editable" };
  }
}

/** Las partes de un componente propio que se apartan de lo normal, en palabras. */
export function partsOf({
  name,
  category,
  build,
  component,
}: Pick<Product, "name" | "category" | "build" | "component">): string[] {
  return [
    ...(build?.stand === "wall" ? ["Sin patas, en voladizo desde el muro"] : []),
    ...(build?.stand === "base" ? ["Sin patas, cerrado hasta el piso"] : []),
    ...(build?.shelf === false ? ["Sin repisa abajo"] : []),
    ...(build?.splashback ? ["Con respaldo"] : []),
    ...componentWords(component, classifyEquipment({ label: name, category })),
  ];
}

/** En qué está un producto. Lo supuesto siempre se dice (regla 2 de CONTEXT). */
export function tagsOf(
  product: Pick<Product, "generic" | "confirmed" | "dims" | "model3d">,
): TagText[] {
  const tags: TagText[] = [
    product.generic
      ? { tone: "plain", text: "Medidas supuestas" }
      : product.confirmed
        ? { tone: "good", text: "Confirmado" }
        : { tone: "doubt", text: "Por confirmar" },
  ];
  if (product.dims === null) tags.push({ tone: "bad", text: "Sin medidas" });
  if (product.model3d?.ready) tags.push({ tone: "blue", text: "Con 3D" });
  return tags;
}

const FACT_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["power", "Electricidad"],
  ["gas", "Gas"],
  ["water_cold", "Agua fría"],
  ["water_hot", "Agua caliente"],
  ["drain", "Desagüe"],
  ["exhaust", "Extracción"],
  ["weight", "Peso"],
];
/** Conexiones, consumo y peso. Lo que la ficha no dice va como "Sin dato". */
export const factLines = (facts: readonly ProductFact[]): Array<[string, string]> =>
  FACT_NAMES.map(([type, name]) => {
    const said = facts.filter((fact) => fact.type === type).map(({ spec }) => spec);
    const without = facts.some((fact) => fact.type === "none" && fact.spec === type);
    return [name, said.join(" · ") || (without ? "No lleva" : "Sin dato")];
  });

/** Con qué permiso se usa la foto o el 3D. */
export function licenseText(license: string | null): string | null {
  if (license === null) return null;
  if (license === "manufacturer") return "Del fabricante, permiso por confirmar";
  return /^cc0/i.test(license) ? "CC0, uso libre" : license;
}

const SIGNS = { CLP: "$", USD: "US$ ", EUR: "€ " } as const;
export const moneyText = (amount: number, currency: FoundPrice["currency"]): string =>
  `${SIGNS[currency]}${String(Math.round(amount)).replace(/\B(?=(\d{3})+$)/g, ".")}`;

const VAT = { included: "con IVA", excluded: "más IVA", unknown: "no dice si trae IVA" } as const;
/** Un precio, como lo publica su página. */
export const priceText = ({ amount, currency, vat }: FoundPrice): string =>
  currency === "CLP"
    ? `${moneyText(amount, currency)}, ${VAT[vat]}`
    : `${moneyText(amount, currency)}, precio de afuera`;

/** El precio aproximado y en qué se basa. */
export function estimateText({ basis, currency, tax, low, typical, high, offers }: Estimate): {
  amount: string;
  range: string | null;
  note: string;
} {
  const from = offers.length === 1 ? "Lo publica un solo sitio." : `Según ${offers.length} sitios.`;
  const what =
    basis === "model"
      ? "Es el precio de este mismo modelo."
      : "Son equipos parecidos, no este mismo: sirve solo para hacerse una idea.";
  const vat =
    currency !== "CLP"
      ? "No incluye traerlo a Chile ni impuestos."
      : tax === "net"
        ? "Es sin IVA."
        : "Las páginas no dicen si trae IVA.";
  return {
    amount: `Cerca de ${moneyText(typical, currency)}${currency === "CLP" && tax === "net" ? " + IVA" : ""}`,
    range: low === high ? null : `Entre ${moneyText(low, currency)} y ${moneyText(high, currency)}`,
    note: `${what} ${from} ${vat}`,
  };
}

/** Por qué no hay precio. */
export function noPriceText(state: Quote["state"]): string {
  switch (state) {
    case "not_connected":
      return "No puedo buscar precios sin la clave de internet.";
    case "limit":
      return "Se usó el tope de búsquedas de hoy: mañana puedo buscar su precio.";
    case "failed":
      return "No pude buscar su precio. Pruebe otra vez en un rato.";
    default:
      return "No encontré un precio publicado que sirva. Pídalo al proveedor.";
  }
}

/** Cómo le fue a la búsqueda en cada empresa. */
export function supplierLines(result: Pick<SearchResult, "suppliers" | "query">): TagText[] {
  return result.suppliers.map(({ name, state, found }) => {
    switch (state) {
      case "ok":
        return { tone: "good", text: `${name}: ${found} ${found === 1 ? "opción" : "opciones"}` };
      case "nothing":
        return { tone: "plain", text: `${name} no tiene «${result.query}» en su sitio` };
      case "limit":
        return { tone: "doubt", text: `Faltó mirar ${name}: se usó el tope de hoy` };
      case "failed":
        return { tone: "doubt", text: `${name} no contestó` };
    }
  });
}

export const NOT_CONNECTED = {
  title: "La búsqueda en internet no está conectada",
  text: "Falta la clave de Firecrawl, el servicio que lee las páginas. Quien administra la app la pone como FIRECRAWL_API_KEY en apps/web/.env.local y vuelve a encender la app.",
  meanwhile:
    "Mientras tanto puede usar lo que ya está en la librería, las piezas genéricas, y buscar muebles, lámparas y plantas en Poly Haven.",
};

/** Lo que hay que decir de la búsqueda en internet. null: resultó y no hay nada que avisar. */
export function internetNotice({
  internet,
  polyhaven,
  candidates,
}: Pick<SearchResult, "internet" | "polyhaven" | "candidates">): {
  title: string;
  text: string;
} | null {
  switch (internet) {
    case "not_connected":
      return { title: NOT_CONNECTED.title, text: NOT_CONNECTED.text };
    case "limit":
      return candidates.length > 0
        ? {
            title: "Se usó el tope de búsquedas de hoy",
            text: "Faltó mirar algunas páginas. Mañana se puede seguir.",
          }
        : {
            title: "Se acabaron las búsquedas de hoy",
            text: "Mañana se puede volver a buscar. Su librería sigue funcionando.",
          };
    case "failed":
      return {
        title: "No pude buscar en internet",
        text: "El buscador no contestó. Pruebe otra vez en un rato.",
      };
    case "ok":
      return polyhaven === "failed"
        ? {
            title: "Poly Haven no contestó",
            text: "Pueden faltar muebles, lámparas y plantas. Pruebe otra vez en un rato.",
          }
        : null;
  }
}

/** Qué dice la página de una opción sobre sus medidas. */
export function dimsNote(
  candidate: Pick<Candidate, "dims" | "dimsSource" | "dimsUnclear">,
): string {
  if (candidate.dimsUnclear) return "La página dice más de un tamaño: hay que elegir cuál es.";
  if (candidate.dims === null) return "La página no trae las medidas.";
  return candidate.dimsSource ? `Lo que dice la página: «${candidate.dimsSource}»` : "";
}

/** Por qué no hay sitios para elegir de una empresa que se nombró. */
export function unsureText({ name, why }: Pick<Unsure, "name" | "why">): string {
  switch (why) {
    case "not_connected":
      return `No puedo buscar el sitio de ${name} sin la clave de internet. Escriba su dirección.`;
    case "limit":
      return `Se usó el tope de búsquedas de hoy. Escriba la dirección de ${name}.`;
    case "failed":
      return `No pude buscar el sitio de ${name}. Escriba su dirección.`;
    default:
      return `No encontré el sitio de ${name}. Escriba su dirección.`;
  }
}

/** Lo que se pidió bajar y no llegó. */
export function missingText(missing: ReadonlyArray<"photo" | "model">): string | null {
  if (missing.length === 0) return null;
  const what = missing.map((item) => (item === "photo" ? "la foto" : "el archivo 3D")).join(" ni ");
  return `Quedó guardado, pero no pude bajar ${what}.`;
}

export type LibraryFilter = Family | "all" | "unconfirmed";
export type OriginFilter = Standing | "all";

/** Cuenta lo guardado y lo genérico, para el título. */
export function countText(products: ReadonlyArray<Pick<Product, "generic">>): string {
  const generic = products.filter((product) => product.generic).length;
  const own = products.length - generic;
  const saved =
    own === 0
      ? "Todavía no hay equipos guardados"
      : own === 1
        ? "1 equipo guardado"
        : `${own} equipos guardados`;
  return `${saved} y ${generic} piezas genéricas`;
}

export const inFilter = (product: Product, filter: LibraryFilter): boolean =>
  filter === "all" ||
  (filter === "unconfirmed" ? !product.generic && !product.confirmed : product.family === filter);

export const sameText = (a: string, b: string): boolean => plain(a) === plain(b);

/** La página donde se ve su foto, cuando no se guardó. Solo se enlaza si es una página segura. */
export function photoPage({ facts }: Product): { href: string; site: string } | null {
  const said = facts?.find(({ type }) => type === "photo")?.spec ?? "";
  if (!URL.canParse(said)) return null;
  const { protocol, href, hostname } = new URL(said);
  return protocol === "https:" ? { href, site: hostname.replace(/^www\./, "") } : null;
}
