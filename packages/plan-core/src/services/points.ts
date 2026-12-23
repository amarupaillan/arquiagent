import {
  type FloorLevel,
  type Op,
  type ServicePatch,
  type ServicePoint,
  ServicePoint as ServicePointSchema,
} from "@arquiagent/ops-schema";

import { type Doc, hasId, removeEntity, sortedIds, takeId } from "../doc.ts";
import { fail } from "../errors.ts";
import { dist, EPS, wallLength } from "../geometry.ts";
import { nameOf } from "../names.ts";
import { requireWall } from "../refs.ts";
import { type Ctx, omitUndefined, parseEntity, patched, round } from "../shared.ts";

export function requireService(doc: Doc, id: string): ServicePoint {
  const point = doc.services && hasId(doc.services, id) ? doc.services[id] : undefined;
  if (point === undefined) throw fail("NOT_FOUND", `No existe el punto de instalación "${id}".`);
  return point;
}

function checkService(doc: Doc, point: ServicePoint): ServicePoint {
  const { host, run, equipment_ids: ids } = point;
  if (host.on === "wall") {
    const length = wallLength(requireWall(doc, host.wall_id));
    if (host.offset > length + EPS) {
      throw fail(
        "INVALID_ENTITY",
        `El punto queda fuera del muro, que mide ${round(length)} mm de largo.`,
      );
    }
  } else if (run && dist(host.at, run.to) < EPS) {
    throw fail("ZERO_LENGTH", "La canaleta tiene largo cero.");
  }
  if (new Set(ids).size !== ids.length) {
    throw fail("INVALID_ENTITY", "Un equipo está dos veces en el mismo punto.");
  }
  for (const id of ids) {
    if (!hasId(doc.equipment, id)) throw fail("NOT_FOUND", `No existe el equipo "${id}".`);
  }
  return point;
}

export function serviceAdd({ doc }: Ctx, op: Extract<Op, { op: "service.add" }>): void {
  const points = doc.services ?? {};
  const id = op.id ?? takeId(doc, "p", points);
  if (hasId(points, id)) throw fail("ID_EXISTS", `Ya existe un punto con id "${id}".`);
  const { op: _op, ...fields } = op;
  void _op;
  const point = parseEntity<ServicePoint>(
    ServicePointSchema,
    omitUndefined({ ...fields, id, equipment_ids: op.equipment_ids ?? [] }),
    "punto de instalación",
  );
  doc.services = { ...points, [id]: checkService(doc, point) };
}

export function serviceSet(ctx: Ctx, id: string, patch: ServicePatch): void {
  const { doc } = ctx;
  const next = parseEntity<ServicePoint>(
    ServicePointSchema,
    patched(requireService(doc, id), patch),
    "punto de instalación",
  );
  doc.services = { ...doc.services, [id]: checkService(doc, next) };
  if (next.run === undefined) flattenFalls(ctx, id);
}

export function serviceDelete(ctx: Ctx, id: string): void {
  requireService(ctx.doc, id);
  flattenFalls(ctx, id);
  removeEntity(ctx.doc, "services", id);
}

/** Sin su canaleta no hay hacia dónde caer: el piso queda parejo, a la altura de su borde. */
function flattenFalls({ doc, notices }: Ctx, id: string): void {
  for (const level of Object.values(doc.floor_levels ?? {}) as FloorLevel[]) {
    if (level.shape.kind !== "fall" || level.shape.service_id !== id) continue;
    level.shape = { kind: "flat", z: level.shape.z };
    notices.push({
      code: "FLOOR_LEVELLED",
      message: "Ojo: el piso que caía hacia esa canaleta quedó parejo.",
      ids: [level.id],
    });
  }
}

/** El equipo se va; sus puntos quedan donde estaban, sueltos si no servían a otro. */
export function releaseServices({ doc, notices }: Ctx, equipmentId: string): void {
  const loose: string[] = [];
  for (const id of sortedIds(doc.services ?? {})) {
    const point = requireService(doc, id);
    if (!point.equipment_ids.includes(equipmentId)) continue;
    point.equipment_ids = point.equipment_ids.filter((item) => item !== equipmentId);
    if (point.equipment_ids.length === 0) loose.push(id);
  }
  if (loose.length === 0) return;
  const names = [...new Set(loose.map((id) => nameOf(doc, id)))];
  notices.push({
    code: "SERVICE_LOOSE",
    message: `Ojo: ${listed(names)} ${loose.length === 1 ? "quedó suelto" : "quedaron sueltos"}, sin equipo.`,
    ids: loose,
  });
}

/** Se borró su muro: el punto no tiene dónde estar. */
export function dropServicesOf(ctx: Ctx, wallId: string): void {
  const { doc, notices } = ctx;
  const gone = sortedIds(doc.services ?? {}).filter((id) => {
    const { host } = requireService(doc, id);
    return host.on === "wall" && host.wall_id === wallId;
  });
  if (gone.length === 0) return;
  const names = [...new Set(gone.map((id) => nameOf(doc, id)))];
  for (const id of gone) serviceDelete(ctx, id);
  notices.push({
    code: "SERVICE_GONE",
    message: `Ojo: con el muro se ${gone.length === 1 ? "fue" : "fueron"} ${listed(names)}.`,
    ids: gone,
  });
}

/** Un muro que se acortó: lo que quedó más allá de su punta se corre hasta ella. */
export function settleServices({ doc, notices }: Ctx): void {
  for (const id of sortedIds(doc.services ?? {})) {
    const { host } = requireService(doc, id);
    const wall = host.on === "wall" ? doc.walls[host.wall_id] : undefined;
    if (host.on !== "wall" || wall === undefined) continue;
    const length = wallLength(wall);
    if (host.offset <= length + EPS) continue;
    host.offset = length;
    notices.push({
      code: "SERVICE_MOVED",
      message: `Ojo: ${nameOf(doc, id)} se corrió, porque su muro ahora es más corto.`,
      ids: [id],
    });
  }
}

/** "el punto de gas y la canaleta". */
export function listed(names: readonly string[]): string {
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} y ${last}`;
}
