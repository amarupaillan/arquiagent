import type {
  Ceiling,
  CeilingPatch,
  Element,
  ElementPatch,
  Fact,
  Op,
  Space,
  SpacePatch,
} from "@arquiagent/ops-schema";
import {
  Ceiling as CeilingSchema,
  Element as ElementSchema,
  Space as SpaceSchema,
} from "@arquiagent/ops-schema";

import {
  type Doc,
  ENTITY_COLLECTIONS,
  hasId,
  holdsId,
  removeEntity,
  sortedIds,
  takeId,
} from "./doc.ts";
import { fail } from "./errors.ts";
import { EPS, signedArea } from "./geometry.ts";
import { type Ctx, omitUndefined, parseEntity, patched } from "./shared.ts";

/** Campos de una operación de creación, con el id ya decidido y sin el nombre de la operación. */
function fieldsOf(op: { op: string; id?: string | undefined }, id: string): object {
  const { op: _op, ...fields } = op;
  void _op;
  return omitUndefined({ ...fields, id });
}

function requireIn<T>(record: Record<string, T>, id: string, what: string): T {
  const item = hasId(record, id) ? record[id] : undefined;
  if (item === undefined) throw fail("NOT_FOUND", `No existe ${what} "${id}".`);
  return item;
}

// ---------- Recintos ----------

export function spaceAdd({ doc }: Ctx, op: Extract<Op, { op: "space.add" }>): void {
  const id = op.id ?? takeId(doc, "r", doc.spaces);
  if (hasId(doc.spaces, id)) throw fail("ID_EXISTS", `Ya existe un recinto con id "${id}".`);
  doc.spaces[id] = parseEntity<Space>(SpaceSchema, fieldsOf(op, id), "recinto");
}

export function spaceSet({ doc }: Ctx, id: string, patch: SpacePatch): void {
  const current = requireIn(doc.spaces, id, "el recinto");
  doc.spaces[id] = parseEntity<Space>(SpaceSchema, patched(current, patch), "recinto");
}

/** Borra el nombre del recinto, no sus muros. Se va su cielo; una zona dibujada aparte se queda. */
export function spaceDelete({ doc }: Ctx, id: string): void {
  requireIn(doc.spaces, id, "el recinto");
  for (const ceilingId of sortedIds(doc.ceilings)) {
    const ceiling = doc.ceilings[ceilingId] as Ceiling;
    if (ceiling.space_id !== id) continue;
    if (ceiling.polygon === undefined) removeEntity(doc, "ceilings", ceilingId);
    else delete ceiling.space_id;
  }
  removeEntity(doc, "spaces", id);
}

// ---------- Cielos ----------

function checkCeiling(doc: Doc, ceiling: Ceiling): Ceiling {
  if (ceiling.space_id !== undefined) requireIn(doc.spaces, ceiling.space_id, "el recinto");
  if (ceiling.polygon !== undefined && Math.abs(signedArea(ceiling.polygon)) < 1) {
    throw fail(
      "INVALID_ENTITY",
      "La zona del cielo tiene área cero: sus vértices están alineados.",
    );
  }
  if (ceiling.shape.kind === "profile") {
    const { points } = ceiling.shape;
    if ((points.at(-1)?.u ?? 0) - (points[0]?.u ?? 0) < EPS) {
      throw fail("INVALID_ENTITY", "El corte del cielo no avanza: todos sus puntos están juntos.");
    }
  }
  return ceiling;
}

export function ceilingAdd({ doc }: Ctx, op: Extract<Op, { op: "ceiling.add" }>): void {
  const id = op.id ?? takeId(doc, "c", doc.ceilings);
  if (hasId(doc.ceilings, id)) throw fail("ID_EXISTS", `Ya existe un cielo con id "${id}".`);
  const ceiling = parseEntity<Ceiling>(CeilingSchema, fieldsOf(op, id), "cielo");
  doc.ceilings[id] = checkCeiling(doc, ceiling);
}

export function ceilingSet({ doc }: Ctx, id: string, patch: CeilingPatch): void {
  const current = requireIn(doc.ceilings, id, "el cielo");
  const next = parseEntity<Ceiling>(CeilingSchema, patched(current, patch), "cielo");
  doc.ceilings[id] = checkCeiling(doc, next);
}

export function ceilingDelete({ doc }: Ctx, id: string): void {
  requireIn(doc.ceilings, id, "el cielo");
  removeEntity(doc, "ceilings", id);
}

// ---------- Elementos ----------

function checkElement(element: Element): Element {
  const [first, ...rest] = element.path;
  const z = (p: Element["path"][number]): number => p.z ?? element.base_z;
  const moves = rest.some(
    (p) => first && Math.hypot(p.x - first.x, p.y - first.y, z(p) - z(first)) > EPS,
  );
  if (rest.length > 0 && !moves) {
    throw fail("ZERO_LENGTH", "El recorrido tiene largo cero: todos sus puntos son el mismo.");
  }
  return element;
}

export function elementAdd({ doc }: Ctx, op: Extract<Op, { op: "element.add" }>): void {
  const id = op.id ?? takeId(doc, "k", doc.elements);
  if (hasId(doc.elements, id)) throw fail("ID_EXISTS", `Ya existe un elemento con id "${id}".`);
  doc.elements[id] = checkElement(
    parseEntity<Element>(ElementSchema, fieldsOf(op, id), "elemento"),
  );
}

export function elementSet({ doc }: Ctx, id: string, patch: ElementPatch): void {
  const current = requireIn(doc.elements, id, "el elemento");
  doc.elements[id] = checkElement(
    parseEntity<Element>(ElementSchema, patched(current, patch), "elemento"),
  );
}

export function elementDelete({ doc }: Ctx, id: string): void {
  requireIn(doc.elements, id, "el elemento");
  removeEntity(doc, "elements", id);
}

// ---------- Origen de los datos ----------

/** ¿Existe la entidad de la que habla un dato? `level` siempre existe. */
export function factTargetExists(doc: Doc, key: string): boolean {
  const id = key.slice(0, key.indexOf("."));
  return id === "level" || ENTITY_COLLECTIONS.some((name) => holdsId(doc, name, id));
}

export function factSet({ doc }: Ctx, key: string, fact: Fact | null): void {
  if (fact === null) {
    delete doc.facts[key];
    return;
  }
  if (!factTargetExists(doc, key)) {
    throw fail("NOT_FOUND", `El dato "${key}" habla de una pieza que no existe.`);
  }
  doc.facts[key] = omitUndefined(fact);
}
