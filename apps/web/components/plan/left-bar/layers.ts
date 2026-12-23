import type { Doc, Drawing } from "@arquiagent/plan-core";
import { isOverhead } from "@arquiagent/plan-core/labels";

import { changedIds } from "../../../lib/plans/state";
import type { Piece } from "../pieces";
import type { PlanExtras } from "../plan-view";

/**
 * Lo que se puede esconder del dibujo. Los muros y los vanos no: sin ellos no hay plano que mirar.
 * Esconder es solo de la pantalla: el plano, el PDF, el DXF y el render siguen completos.
 */
export const LAYERS = [
  { id: "dims", name: "Medidas" },
  { id: "names", name: "Nombres" },
  { id: "equipment", name: "Equipos" },
  { id: "overhead", name: "Campanas, cenefas y vigas" },
] as const;
export type Layer = (typeof LAYERS)[number]["id"];
export type Hidden = ReadonlySet<Layer>;
export const NONE: Hidden = new Set();

/** La maqueta no escribe medidas ni nombres: ahí solo cuentan las capas con piezas. */
export const IN_SCENE: ReadonlySet<Layer> = new Set(["equipment", "overhead"]);

export function toggled(hidden: Hidden, layer: Layer): Hidden {
  const next = new Set(hidden);
  if (!next.delete(layer)) next.add(layer);
  return next;
}

/** En qué capa va cada pieza que se puede esconder. */
export function layerOf(doc: Doc, id: string): Layer | null {
  const item = Object.hasOwn(doc.equipment, id) ? doc.equipment[id] : undefined;
  if (item) return isOverhead(item.label ?? "") ? "overhead" : "equipment";
  if (Object.hasOwn(doc.soffits, id)) return "overhead";
  const element = Object.hasOwn(doc.elements, id) ? doc.elements[id] : undefined;
  return element?.type === "beam" ? "overhead" : null;
}

/**
 * Piezas que no se dibujan. Lo de `keep` (lo elegido y lo propuesto) se ve siempre: nadie acepta un
 * cambio que tiene escondido.
 */
export function hiddenIds(doc: Doc, hidden: Hidden, keep: Iterable<string>): ReadonlySet<string> {
  const gone = new Set<string>();
  if (hidden.size === 0) return gone;
  for (const id of [
    ...Object.keys(doc.equipment),
    ...Object.keys(doc.soffits),
    ...Object.keys(doc.elements),
  ]) {
    const layer = layerOf(doc, id);
    if (layer && hidden.has(layer)) gone.add(id);
  }
  for (const id of keep) gone.delete(id);
  return gone;
}

const without = <T extends { id: string }>(items: readonly T[], gone: ReadonlySet<string>): T[] =>
  items.filter((item) => !gone.has(item.id));

export function layeredDrawing(
  drawing: Drawing,
  hidden: Hidden,
  gone: ReadonlySet<string>,
): Drawing {
  if (hidden.size === 0) return drawing;
  const equipment = without(drawing.equipment, gone);
  return {
    ...drawing,
    equipment: hidden.has("names") ? equipment.map((item) => ({ ...item, label: "" })) : equipment,
    soffits: without(drawing.soffits, gone),
    dims: hidden.has("dims") ? [] : drawing.dims,
    notes: hidden.has("names") ? [] : drawing.notes,
  };
}

export const layeredExtras = (
  extras: PlanExtras,
  hidden: Hidden,
  gone: ReadonlySet<string>,
): PlanExtras =>
  hidden.size === 0
    ? extras
    : {
        ...extras,
        elements: without(extras.elements, gone),
        rooms: hidden.has("names") ? [] : extras.rooms,
      };

export const layeredPieces = (pieces: readonly Piece[], gone: ReadonlySet<string>): Piece[] =>
  without(pieces, gone);

/** El plano sin esas piezas, para lo que lee el documento completo: la maqueta y el lápiz. */
export function layeredDoc<D extends Pick<Doc, "equipment" | "soffits" | "elements">>(
  doc: D,
  gone: ReadonlySet<string>,
): D {
  if (gone.size === 0) return doc;
  const left = <T>(items: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(items).filter(([id]) => !gone.has(id)));
  return {
    ...doc,
    equipment: left(doc.equipment),
    soffits: left(doc.soffits),
    elements: left(doc.elements),
  };
}

/** Todo lo que una propuesta agrega, cambia o saca. */
export const touchedIds = (before: Doc, after: Doc): string[] => [
  ...changedIds(before, after),
  ...changedIds(after, before),
];
