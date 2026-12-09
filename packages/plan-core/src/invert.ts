import type { Op, Ref } from "@arquiagent/ops-schema";

import { apply, type ApplyOptions } from "./apply.ts";
import { canonicalJson, type Doc, sortedIds } from "./doc.ts";
import type { Result } from "./errors.ts";

/**
 * Operaciones inversas de `ops` aplicadas sobre `before`.
 *
 * Decisión de diseño (ver README): en lugar de invertir cada operación por
 * separado, se calcula la diferencia entre `before` y `apply(before, ops)`
 * entidad por entidad y se emite la secuencia de A3 que la deshace:
 *
 * 1. Borrar lo que sobra o cambió (cotas, vanos, muros, equipos, cenefas, notas).
 * 2. Volver a crear lo que falta o cambió, con su mismo `id`, en orden de dependencias.
 *
 * Una entidad se conserva si es idéntica en ambos estados y todo lo que
 * referencia (vano → muro; cota → muros/vanos/equipos) también se conserva.
 * 3. Rebobina el contador de ids (`seq.set`) hasta el valor de `before`. Así deshacer
 *    y rehacer da el mismo id.
 *
 * Por eso `apply(apply(doc, ops), invert(doc, ops)) == doc` se cumple byte a byte
 * (`canonicalJson`, incluido `seq`).
 *
 * Devuelve error si `ops` no se pueden aplicar sobre `before`.
 */
export function invert(before: Doc, ops: readonly Op[], options?: ApplyOptions): Result<Op[]> {
  const applied = apply(before, ops, options);
  if (!applied.ok) return applied;
  const after = applied.value;

  const same = <T>(a: Record<string, T>, b: Record<string, T>, id: string): boolean => {
    const x = a[id];
    const y = b[id];
    return x !== undefined && y !== undefined && canonicalJson(x) === canonicalJson(y);
  };

  const keptWalls = new Set(
    sortedIds(before.walls).filter((id) => same(before.walls, after.walls, id)),
  );
  const keptOpenings = new Set(
    sortedIds(before.openings).filter(
      (id) =>
        same(before.openings, after.openings, id) &&
        keptWalls.has(before.openings[id]?.wall_id ?? ""),
    ),
  );
  const keptEquipment = new Set(
    sortedIds(before.equipment).filter((id) => same(before.equipment, after.equipment, id)),
  );
  const keptSoffits = new Set(
    sortedIds(before.soffits).filter((id) => same(before.soffits, after.soffits, id)),
  );
  const keptNotes = new Set(
    sortedIds(before.notes).filter((id) => same(before.notes, after.notes, id)),
  );
  const keptDimensions = new Set(
    sortedIds(before.dimensions).filter(
      (id) =>
        same(before.dimensions, after.dimensions, id) &&
        refsKept(before.dimensions[id]?.from_ref, keptWalls, keptOpenings, keptEquipment) &&
        refsKept(before.dimensions[id]?.to_ref, keptWalls, keptOpenings, keptEquipment),
    ),
  );

  const out: Op[] = [];

  // 1. Borrar lo que no se conserva. Cotas primero (referencian todo lo demás).
  for (const id of sortedIds(after.dimensions)) {
    if (!keptDimensions.has(id)) out.push({ op: "dim.delete", id });
  }
  for (const id of sortedIds(after.openings)) {
    if (!keptOpenings.has(id)) out.push({ op: "opening.delete", id });
  }
  for (const id of sortedIds(after.walls)) {
    if (!keptWalls.has(id)) out.push({ op: "wall.delete", id });
  }
  for (const id of sortedIds(after.equipment)) {
    if (!keptEquipment.has(id)) out.push({ op: "equipment.remove", id });
  }
  for (const id of sortedIds(after.soffits)) {
    if (!keptSoffits.has(id)) out.push({ op: "soffit.delete", id });
  }
  for (const id of sortedIds(after.notes)) {
    if (!keptNotes.has(id)) out.push({ op: "note.delete", id });
  }

  // 2. Volver a crear lo que falta, con el mismo id, en orden de dependencias.
  for (const id of sortedIds(before.walls)) {
    if (keptWalls.has(id)) continue;
    const wall = before.walls[id];
    if (wall === undefined) continue;
    out.push({
      op: "wall.add",
      id,
      a: { x: wall.a.x, y: wall.a.y },
      b: { x: wall.b.x, y: wall.b.y },
      thickness: wall.thickness,
      kind: wall.kind,
    });
    if (wall.height !== undefined) {
      out.push({ op: "wall.set", id, patch: { height: wall.height } });
    }
  }
  for (const id of sortedIds(before.openings)) {
    if (keptOpenings.has(id)) continue;
    const opening = before.openings[id];
    if (opening === undefined) continue;
    out.push({
      op: "opening.add",
      id,
      wall_id: opening.wall_id,
      offset: opening.offset,
      width: opening.width,
      type: opening.type,
      ...(opening.swing !== undefined ? { swing: opening.swing } : {}),
    });
    const patch: { sill?: number; head?: number } = {};
    if (opening.sill !== undefined) patch.sill = opening.sill;
    if (opening.head !== undefined) patch.head = opening.head;
    if (Object.keys(patch).length > 0) {
      out.push({ op: "opening.set", id, patch });
    }
  }
  for (const id of sortedIds(before.equipment)) {
    if (keptEquipment.has(id)) continue;
    const equipment = before.equipment[id];
    if (equipment === undefined) continue;
    out.push({
      op: "equipment.place",
      id,
      label: equipment.label,
      ...(equipment.catalog_id !== undefined ? { catalog_id: equipment.catalog_id } : {}),
      position: { x: equipment.position.x, y: equipment.position.y },
      rotation: equipment.rotation,
      footprint: { w: equipment.footprint.w, d: equipment.footprint.d },
    });
  }
  for (const id of sortedIds(before.soffits)) {
    if (keptSoffits.has(id)) continue;
    const soffit = before.soffits[id];
    if (soffit === undefined) continue;
    out.push({
      op: "soffit.add",
      id,
      polygon: soffit.polygon.map((p) => ({ x: p.x, y: p.y })),
      drop: soffit.drop,
      ...(soffit.depth !== undefined ? { depth: soffit.depth } : {}),
    });
  }
  for (const id of sortedIds(before.notes)) {
    if (keptNotes.has(id)) continue;
    const note = before.notes[id];
    if (note === undefined) continue;
    out.push({
      op: "note.add",
      id,
      position: { x: note.position.x, y: note.position.y },
      text: note.text,
      stroke_ids: [...note.stroke_ids],
    });
  }
  for (const id of sortedIds(before.dimensions)) {
    if (keptDimensions.has(id)) continue;
    const dimension = before.dimensions[id];
    if (dimension === undefined) continue;
    out.push({
      op: "dim.add",
      id,
      from: dimension.from_ref,
      to: dimension.to_ref,
      offset: dimension.offset,
      ...(dimension.value_override !== undefined
        ? { value_override: dimension.value_override }
        : {}),
    });
  }

  // 3. Rebobinar el contador de ids hasta el valor de `before`.
  const prefixes = [
    ...new Set([...Object.keys(before.seq ?? {}), ...Object.keys(after.seq ?? {})]),
  ].sort();
  for (const prefix of prefixes) {
    const target = before.seq?.[prefix] ?? 0;
    const current = after.seq?.[prefix] ?? 0;
    if (target !== current) out.push({ op: "seq.set", prefix, value: target });
  }

  return { ok: true, value: out };
}

function refsKept(
  ref: Ref | undefined,
  walls: ReadonlySet<string>,
  openings: ReadonlySet<string>,
  equipment: ReadonlySet<string>,
): boolean {
  if (ref === undefined) return false;
  switch (ref.kind) {
    case "point":
      return true;
    case "wall_end":
      return walls.has(ref.wall_id);
    case "opening_edge":
      return openings.has(ref.opening_id);
    case "equipment":
      return equipment.has(ref.equipment_id);
  }
}
