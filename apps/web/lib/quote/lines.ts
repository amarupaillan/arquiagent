import { type Element, type Equipment, LIMITS } from "@arquiagent/ops-schema";
import {
  classifyEquipment,
  type Doc,
  type EquipmentKind,
  isDoubtfulFurniture,
  isLeftOut,
  plain,
} from "@arquiagent/plan-core";
import {
  equipmentSolids,
  finishName,
  resolveFinish,
  sceneOf,
  shortHash,
} from "@arquiagent/scene-core";

import { metres } from "../../components/plan/format";
import { IVA } from "./money";

/** `buy`: equipo que se compra. `make`: pieza que se fabrica. */
export type Group = "buy" | "make";

export interface LibraryPrice {
  amount: number;
  currency: string;
  /** "estimado", "oferta" o "confirmado". */
  kind: string | null;
}

/** Lo que la librería sabe de un producto. */
export interface CatalogEntry {
  name: string;
  brand: string | null;
  model: string | null;
  /** Medidas de la ficha: su precio es el de ese tamaño. null: no se saben. */
  dims: { w: number; d: number; h: number } | null;
  price: LibraryPrice | null;
}
export type Catalog = ReadonlyMap<string, CatalogEntry>;

/** Lo que una persona puso en una línea de este plano. */
export interface SavedLine {
  price: number | null;
  /** null: el grupo que le toca por lo que es. */
  group: Group | null;
}
export type SavedLines = ReadonlyMap<string, SavedLine>;

/** Una pieza del plano, como se cotiza. */
export interface Item {
  id: string;
  /**
   * Qué es, para juntar iguales y recordar su precio: el producto o el nombre, con sus medidas. No
   * lleva la posición, así moverla no cambia nada; y al cambiar de medida o de material deja de tener
   * el precio.
   */
  key: string;
  name: string;
  detail: string;
  catalogId: string | null;
  /** Ancho, fondo y, si se sabe, alto. */
  size: readonly number[];
  group: Group;
  /** Ya está en el local o se retira: no se cotiza. */
  stays: "existing" | "demolish" | null;
  /** Sus medidas son supuestas: nadie las confirmó. */
  assumed: boolean;
  /** Dónde está, solo para saber si se movió. */
  place: string;
}

const MADE: ReadonlySet<EquipmentKind> = new Set<EquipmentKind>([
  "counter",
  "sink",
  "hood",
  "wall_shelf",
  "shelving",
]);

const ELEMENTS = { counter: "Mesón de obra", duct: "Ducto", plinth: "Zócalo" } as const;

/** Lo que se compra o se fabrica en un plano. Pilares y vigas son obra, no van en la lista. */
export function itemsOf(doc: Doc): Item[] {
  const scene = sceneOf(doc);
  return [
    ...Object.values(doc.equipment)
      // Las sillas y las plantas del comedor no son equipos de la cocina. Lo que solo parece un
      // mueble sigue en la lista hasta que alguien lo confirme: puede ser un mesón.
      .filter((piece) => !isLeftOut(doc, piece))
      .map((piece) =>
        // Un producto de la librería se compra como viene: su color en la maqueta no cambia su precio.
        equipmentItem(
          doc,
          piece,
          piece.catalog_id === undefined ? chosenMaterials(scene, piece) : [],
        ),
      ),
    ...Object.values(doc.elements).flatMap(elementItem),
  ];
}

/** Lo que cabe en `quote_line.line_key`. Con muchos materiales, el final va resumido. */
const KEY_LENGTH = 400;
const keyOf = (parts: ReadonlyArray<string | number>): string => {
  const key = parts.join("|");
  return key.length <= KEY_LENGTH ? key : `${key.slice(0, KEY_LENGTH - 17)}|${shortHash(key)}`;
};

const FACES = ["top", "left", "right", "start", "end", "side", "bottom"] as const;

/**
 * Los materiales elegidos que se ven en la pieza, con el nombre de Propiedades. Se pueden elegir como
 * terminación o parte por parte: manda el que se ve en la maqueta. Lo que nadie eligió no aparece.
 */
function chosenMaterials(scene: ReturnType<typeof sceneOf>, piece: Equipment): string[] {
  const names = equipmentSolids(piece).solids.flatMap((solid) =>
    FACES.flatMap((face) => {
      const { finish, material, assumed } = resolveFinish(scene, solid, face);
      if (assumed) return [];
      return [finish === undefined ? material.name : finishName(finish)];
    }),
  );
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, "es"));
}

const staysOf = (state: Equipment["state"]): Item["stays"] =>
  state === "existing" || state === "demolish" ? state : null;

function equipmentItem(doc: Doc, piece: Equipment, materials: readonly string[]): Item {
  const { id, label, footprint, height, build } = piece;
  const catalogId = piece.catalog_id ?? null;
  const size = [footprint.w, footprint.d, ...(height === undefined ? [] : [height])];
  const parts = [
    build?.stand === "wall" ? "sin patas, desde el muro" : null,
    build?.stand === "base" ? "cerrado hasta el piso" : null,
    build?.shelf === undefined ? null : build.shelf ? "con repisa" : "sin repisa",
    build?.splashback === undefined ? null : build.splashback ? "con respaldo" : "sin respaldo",
    materials.length > 0 ? `en ${materials.join(" y ")}` : null,
    isDoubtfulFurniture(doc, id) ? "por confirmar: puede ser un mueble" : null,
  ].filter((part) => part !== null);
  const assumed = (["footprint", "height"] as const).some(
    (field) => doc.facts[`${id}.${field}`]?.sure === "assumed",
  );
  return {
    id,
    key: keyOf([
      ...(catalogId ? ["producto", catalogId] : ["pieza", plain(label)]),
      ...size,
      ...parts,
    ]),
    name: sentence(label),
    detail: [sizeText(size), ...parts].join(" · "),
    catalogId,
    size,
    group: catalogId === null && MADE.has(classifyEquipment(piece)) ? "make" : "buy",
    stays: staysOf(piece.state),
    assumed,
    place: JSON.stringify([piece.position.x, piece.position.y, piece.rotation, piece.base_z ?? 0]),
  };
}

function elementItem(piece: Element): Item[] {
  if (piece.type === "column" || piece.type === "beam") return [];
  const { section, path } = piece;
  const side =
    section.kind === "round"
      ? `diámetro ${metres(section.diameter)} m`
      : sizeText([section.w, section.d]);
  const length = Math.round(lengthOf(piece));
  const measure =
    path.length > 1
      ? `${metres(length)} m de largo`
      : piece.height === undefined
        ? null
        : `${metres(piece.height)} m de alto`;
  const name = piece.label ?? ELEMENTS[piece.type];
  const detail = [side, measure].filter((part) => part !== null).join(" · ");
  return [
    {
      id: piece.id,
      key: ["obra", piece.type, plain(name), detail].join("|"),
      name: sentence(name),
      detail,
      catalogId: null,
      size: [],
      group: "make",
      stays: staysOf(piece.state),
      assumed: false,
      place: JSON.stringify([path, piece.base_z]),
    },
  ];
}

function lengthOf({ path, base_z }: Element): number {
  let length = 0;
  path.forEach((point, i) => {
    const before = path[i - 1];
    if (!before) return;
    const rise = (point.z ?? base_z) - (before.z ?? base_z);
    length += Math.hypot(point.x - before.x, point.y - before.y, rise);
  });
  return length;
}

const sizeText = (sides: readonly number[]): string => `${sides.map(metres).join(" × ")} m`;
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export interface QuoteLine {
  key: string;
  group: Group;
  quantity: number;
  name: string;
  /** Marca y modelo. Vacío si la pieza no viene de la librería. */
  maker: string;
  detail: string;
  /** Precio neto de una unidad. null: sin precio. */
  unit: number | null;
  /** Lo puso una persona en este plano. */
  manual: number | null;
  library: LibraryPrice | null;
  /** La pieza no mide lo que dice la ficha: el precio de la librería es de otro tamaño. */
  resized: boolean;
  total: number | null;
  assumed: boolean;
}

export interface QuoteGroup {
  group: Group;
  lines: QuoteLine[];
  subtotal: number;
  missing: number;
}

export interface Quote {
  groups: QuoteGroup[];
  /** Lo que ya está o se retira: se nombra, no se suma. */
  staying: Item[];
  net: number;
  iva: number;
  total: number;
  /** Líneas sin precio. Con una sola, el total es parcial. */
  missing: number;
}

/** Al poner un producto muy chico en el plano se dibuja con el mínimo: no cuenta como otra medida. */
export function resizedFrom(
  product: Pick<CatalogEntry, "dims"> | undefined,
  { size }: Pick<Item, "size">,
): boolean {
  if (!product?.dims) return false;
  const { min } = LIMITS.equipmentSideMm;
  const { w, d, h } = product.dims;
  const sheet = [Math.max(w, min), Math.max(d, min), h];
  return size.some((side, i) => Math.abs(side - (sheet[i] ?? side)) > 1);
}

/**
 * Precio neto de una unidad. Manda lo que puso la persona; si no, el de la librería, si está en pesos
 * y la pieza mide lo que dice la ficha.
 */
export function unitPrice(item: Item, catalog: Catalog, saved: SavedLines): number | null {
  const manual = saved.get(item.key)?.price ?? null;
  if (manual !== null) return manual;
  const product = catalog.get(item.catalogId ?? "");
  const price = resizedFrom(product, item) ? null : product?.price;
  return price?.currency === "CLP" ? Math.round(price.amount) : null;
}

export const groupOf = (item: Item, saved: SavedLines): Group =>
  saved.get(item.key)?.group ?? item.group;

export function quoteOf(items: readonly Item[], catalog: Catalog, saved: SavedLines): Quote {
  const lines = new Map<string, QuoteLine>();
  for (const item of items) {
    if (item.stays !== null) continue;
    const line = lines.get(item.key);
    const quantity = (line?.quantity ?? 0) + 1;
    const unit = unitPrice(item, catalog, saved);
    const product = catalog.get(item.catalogId ?? "");
    lines.set(item.key, {
      key: item.key,
      group: groupOf(item, saved),
      quantity,
      name: product?.name ?? item.name,
      maker: [product?.brand, product?.model].filter(Boolean).join(" "),
      detail: item.detail,
      unit,
      manual: saved.get(item.key)?.price ?? null,
      library: product?.price ?? null,
      resized: resizedFrom(product, item),
      total: unit === null ? null : unit * quantity,
      assumed: item.assumed || (line?.assumed ?? false),
    });
  }
  const sorted = [...lines.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "es") || a.key.localeCompare(b.key),
  );
  const groups = (["buy", "make"] as const).map((group): QuoteGroup => {
    const own = sorted.filter((line) => line.group === group);
    return {
      group,
      lines: own,
      subtotal: own.reduce((sum, line) => sum + (line.total ?? 0), 0),
      missing: own.filter((line) => line.total === null).length,
    };
  });
  const net = groups.reduce((sum, { subtotal }) => sum + subtotal, 0);
  const iva = Math.round(net * IVA);
  return {
    groups,
    staying: items.filter((item) => item.stays !== null),
    net,
    iva,
    total: net + iva,
    missing: groups.reduce((sum, { missing }) => sum + missing, 0),
  };
}
