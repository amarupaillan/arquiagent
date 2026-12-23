import type { Equipment, EquipmentPatch, Op, Soffit, SoffitPatch } from "@arquiagent/ops-schema";
import { Equipment as EquipmentSchema, Soffit as SoffitSchema } from "@arquiagent/ops-schema";

import { attachHosts, releaseAttached, updateAttach } from "./attach.ts";
import { DEFAULT_EQUIPMENT_FOOTPRINT_MM } from "./defaults.ts";
import { type Doc, hasId, removeEntity, takeId } from "./doc.ts";
import { fail } from "./errors.ts";
import { centroid, equipmentPolygon, type Point, signedArea } from "./geometry.ts";
import { dimensionsReferencing, requireEquipment, requireWall } from "./refs.ts";
import { releaseServices } from "./services/points.ts";
import { type Ctx, omitUndefined, parseEntity, patched } from "./shared.ts";

/** Una pieza solo se apoya en algo que existe, y nunca en sí misma. */
function checkAttach(doc: Doc, piece: Equipment | Soffit): void {
  if (piece.attach === undefined) return;
  for (const hostId of attachHosts(piece.attach)) {
    if (piece.attach.to.kind === "equipment") requireEquipment(doc, hostId);
    else requireWall(doc, hostId);
  }
  // Una cadena que vuelve a la misma pieza movería a cada una por culpa de la otra.
  const seen = new Set([piece.id]);
  let next = piece.attach;
  while (next.to.kind === "equipment") {
    const hostId = next.to.equipment_id;
    if (seen.has(hostId)) {
      throw fail("INVALID_ENTITY", "Una pieza no puede quedar apoyada en sí misma.");
    }
    seen.add(hostId);
    const host = doc.equipment[hostId]?.attach;
    if (host === undefined) return;
    next = host;
  }
}

// ---------- Cenefas ----------

function requireSoffit(doc: Doc, id: string): Soffit {
  const soffit = hasId(doc.soffits, id) ? doc.soffits[id] : undefined;
  if (soffit === undefined) throw fail("NOT_FOUND", `No existe la cenefa "${id}".`);
  return soffit;
}

function checkSoffit(soffit: Soffit): Soffit {
  const polygon: Point[] = soffit.polygon;
  if (Math.abs(signedArea(polygon)) < 1) {
    throw fail(
      "SOFFIT_DEGENERATE",
      `La cenefa "${soffit.id}" tiene área cero: sus vértices están alineados.`,
    );
  }
  return soffit;
}

export function soffitAdd({ doc }: Ctx, op: Extract<Op, { op: "soffit.add" }>): void {
  const id = op.id ?? takeId(doc, "s", doc.soffits);
  if (hasId(doc.soffits, id)) throw fail("ID_EXISTS", `Ya existe una cenefa con id "${id}".`);
  const { op: _op, ...fields } = op;
  void _op;
  const soffit = checkSoffit(parseEntity(SoffitSchema, omitUndefined({ ...fields, id }), "cenefa"));
  checkAttach(doc, soffit);
  doc.soffits[id] = soffit;
}

export function soffitSet(ctx: Ctx, id: string, patch: SoffitPatch): void {
  const { doc } = ctx;
  const current = requireSoffit(doc, id);
  const next = checkSoffit(parseEntity(SoffitSchema, patched(current, patch), "cenefa"));
  checkAttach(doc, next);
  // Un apoyo que viene en el parche se guarda tal cual; si no, se actualiza el que había.
  if (patch.polygon !== undefined && patch.attach === undefined) {
    updateAttach(ctx, next, centroid(current.polygon), current.polygon, next.polygon, 0);
  }
  doc.soffits[id] = next;
}

export function soffitDelete({ doc }: Ctx, id: string): void {
  requireSoffit(doc, id);
  removeEntity(doc, "soffits", id);
}

// ---------- Equipos ----------

/** Sin catálogo es un dato sin confirmar. Es la única regla que decide `provisional`. */
const withProvisional = (fields: Record<string, unknown>): Record<string, unknown> => ({
  ...fields,
  provisional: fields.catalog_id === undefined,
});

export function equipmentPlace({ doc }: Ctx, op: Extract<Op, { op: "equipment.place" }>): void {
  const id = op.id ?? takeId(doc, "e", doc.equipment);
  if (hasId(doc.equipment, id)) throw fail("ID_EXISTS", `Ya existe un equipo con id "${id}".`);
  const equipment = parseEntity(
    EquipmentSchema,
    withProvisional(
      omitUndefined({
        id,
        label: op.label,
        catalog_id: op.catalog_id,
        footprint: op.footprint ?? { ...DEFAULT_EQUIPMENT_FOOTPRINT_MM },
        position: { x: op.position.x, y: op.position.y },
        rotation: op.rotation,
        height: op.height,
        base_z: op.base_z,
        mount: op.mount,
        category: op.category,
        state: op.state,
        moved_from: op.moved_from,
        attach: op.attach,
        build: op.build,
        needs: op.needs,
        component: op.component,
        library_id: op.library_id,
      }),
    ),
    "equipo",
  );
  checkAttach(doc, equipment);
  doc.equipment[id] = equipment;
}

export function equipmentSet(ctx: Ctx, id: string, patch: EquipmentPatch): void {
  const { doc } = ctx;
  const current = requireEquipment(doc, id);
  const next = parseEntity(EquipmentSchema, withProvisional(patched(current, patch)), "equipo");
  checkAttach(doc, next);
  if (patch.footprint !== undefined && patch.attach === undefined) {
    const before = equipmentPolygon(current);
    updateAttach(ctx, next, current.position, before, equipmentPolygon(next), 0);
  }
  doc.equipment[id] = next;
}

export function equipmentRemove(ctx: Ctx, id: string): void {
  const { doc } = ctx;
  requireEquipment(doc, id);
  const users = dimensionsReferencing(
    doc,
    (ref) => ref.kind === "equipment" && ref.equipment_id === id,
  );
  if (users.length > 0) {
    throw fail(
      "REF_IN_USE",
      `No se puede quitar el equipo "${id}": lo usan las cotas ${users.join(", ")}.`,
    );
  }
  releaseAttached(doc, id);
  releaseServices(ctx, id);
  removeEntity(doc, "equipment", id);
}
