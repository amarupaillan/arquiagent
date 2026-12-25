import type { Component, EquipmentBuild } from "@arquiagent/ops-schema";
import type { ModelBounds } from "@arquiagent/scene-core";

import type { FoundPrice } from "./price.ts";

export const FAMILIES = ["equipment", "furniture", "lighting", "decoration"] as const;
export type Family = (typeof FAMILIES)[number];
export type Mount = "floor" | "counter" | "wall" | "ceiling";

/** Milímetros. */
export interface Dims {
  w: number;
  d: number;
  h: number;
}

/**
 * De dónde salió un producto, y por eso si se puede cambiar. `certified`: del sitio de un fabricante,
 * con su marca; bloqueado. `file`: un archivo 3D sin marca. `own`: lo hizo una persona. `ai`: lo generó
 * la IA. `base`: pieza genérica de muestra. Ver docs/partes/libreria-etiquetas.md.
 */
export const TAGS = ["certified", "file", "own", "ai", "base"] as const;
export type ProductTag = (typeof TAGS)[number];

/**
 * Si se puede cambiar. `original`: equipo de una marca, no se modifica. `unsure`: no se sabe si lo es, y
 * mientras tanto tampoco. Lo demás es propio o libre, y se edita. Lo decide `standingOf`.
 */
export const STANDINGS = ["original", "unsure", "own", "ai", "free", "base"] as const;
export type Standing = (typeof STANDINGS)[number];

/** Un producto de la librería, como lo ve la pantalla. */
export interface Product {
  /** Id de la base, o `base:<tipo>` si es una pieza genérica. */
  id: string;
  tag: ProductTag;
  name: string;
  brand: string | null;
  model: string | null;
  family: Family;
  category: string;
  /** null: falta. Hay que preguntarla antes de ponerlo en el plano. */
  dims: Dims | null;
  /** Las medidas se tomaron de su archivo 3D: nadie las escribió ni las leyó en una ficha. */
  dimsFromModel?: boolean;
  mount: Mount | null;
  /** Dirección de la foto dentro de la app. */
  photo: string | null;
  model3d: ProductModel | null;
  /** Sitio del que salió, para mostrarlo y abrirlo. */
  source: { site: string; url: string } | null;
  license: string | null;
  licenseUrl: string | null;
  attribution: string | null;
  /** Una persona revisó sus datos. */
  confirmed: boolean;
  /** Pieza de muestra con medidas supuestas: no es un producto de verdad. */
  generic: boolean;
  /** Lo que dice su ficha además de las medidas: conexiones, consumo, peso. */
  facts?: readonly ProductFact[] | undefined;
  /** Partes de un componente propio que se apartan de lo normal. */
  component?: Component | undefined;
  /** Patas, repisa y respaldo de un componente propio. */
  build?: EquipmentBuild | undefined;
}

export interface ProductFact {
  /** `power`, `gas`, `drain`…; `weight`; `none` si `spec` es algo que no lleva; `note`, un aviso;
   * `photo`, la página donde se ve. */
  type: string;
  spec: string;
}

export interface ProductModel {
  /** Dirección del archivo dentro de la app. */
  url: string;
  /** "glb", "dwg", "zip", "rfa"… */
  format: string;
  /** Se puede mostrar en la maqueta. Si no, se dibuja la forma genérica con las medidas reales. */
  ready: boolean;
  bounds: ModelBounds | null;
  /** Al convertirlo se perdieron partes: se ve, pero incompleto. */
  partial?: boolean;
  /** Lo que publicó el fabricante, cuando lo que se muestra es una conversión. */
  original?: { url: string; format: string } | null;
}

export interface FoundFile {
  url: string;
  format: string;
}

/** Algo que encontró el buscador. No está en la librería hasta que una persona lo guarda. */
export interface Candidate {
  origin: "web" | "polyhaven";
  url: string;
  site: string;
  title: string;
  brand: string | null;
  model: string | null;
  family: Family;
  category: string;
  mount: Mount | null;
  /**
   * `read`: se leyó la página. `found`: el sitio está permitido y falta abrirla. `blocked`: el sitio
   * todavía no está permitido (D20) y falta que la persona lo permita. `failed`: no se pudo leer.
   */
  state: "read" | "found" | "blocked" | "failed";
  dims: Dims | null;
  /** Frase de la página de la que salieron las medidas. */
  dimsSource: string | null;
  /** La página da medidas distintas: hay que preguntar cuál es. */
  dimsUnclear: boolean;
  /** Lo que la página dice que cuesta. Falta en las búsquedas guardadas antes de leer precios. */
  price?: FoundPrice | null | undefined;
  /** Dirección pública de la foto. */
  photo: string | null;
  /** El mejor archivo 3D publicado, si hay. */
  file: FoundFile | null;
  /** Si el archivo sirve para la maqueta sin convertirlo. */
  ready: boolean;
  license: string;
  licenseUrl: string | null;
  attribution: string | null;
  /** Producto de la librería, si ya se guardó. */
  saved: string | null;
}
