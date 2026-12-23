import type { Equipment, Opening, Wall } from "@arquiagent/ops-schema";

import { attachHosts } from "./attach.ts";
import { ceilingSampler, roomAt } from "./ceiling.ts";
import { DEFAULT_MIN_AISLE_MM } from "./defaults.ts";
import { completeDoc, type Doc, sortedIds } from "./doc.ts";
import {
  add,
  centroid,
  convexContains,
  convexDistance,
  convexOverlap,
  EPS,
  equipmentPolygon,
  leftNormal,
  type Point,
  rotateVec,
  scale,
  sub,
  unit,
  wallLength,
  wallPolygon,
  wallSpanPolygon,
} from "./geometry.ts";
import { interiorRooms } from "./interior.ts";
import { isOverhead } from "./labels.ts";
import { acrossLevels, floorSampler, standingOf } from "./levels/floor.ts";
import { resolveRef } from "./refs.ts";
import { bodyOf } from "./resolve/body.ts";
import { apart, heightOf, standingElements } from "./resolve/neighbours.ts";
import { PlanFailure } from "./errors.ts";
import { compareText } from "./shared.ts";
import { factTargetExists } from "./spaces.ts";

export type WarningCode =
  | "OPENING_OUT_OF_WALL"
  | "OPENING_OVERLAP"
  | "REF_NOT_FOUND"
  | "EQUIPMENT_WALL_CLASH"
  | "EQUIPMENT_ELEMENT_CLASH"
  | "EQUIPMENT_OVERLAP"
  | "AISLE_TOO_NARROW"
  | "DOOR_BLOCKED_BY_EQUIPMENT"
  | "EQUIPMENT_ABOVE_CEILING"
  | "OPENING_ABOVE_CEILING"
  | "OPENING_HEIGHTS"
  | "SOFFIT_TOO_DEEP"
  | "EQUIPMENT_ACROSS_LEVELS";

/**
 * Errores de verdad: algo que no se puede construir así. Los demás códigos (pasillo angosto, puerta
 * tapada) son avisos y no impiden un cambio.
 */
export const BLOCKING_CODES: ReadonlySet<WarningCode> = new Set<WarningCode>([
  "OPENING_OUT_OF_WALL",
  "OPENING_OVERLAP",
  "REF_NOT_FOUND",
  "EQUIPMENT_WALL_CLASH",
  "EQUIPMENT_ELEMENT_CLASH",
  "EQUIPMENT_OVERLAP",
  "EQUIPMENT_ABOVE_CEILING",
  "OPENING_ABOVE_CEILING",
  "OPENING_HEIGHTS",
  "SOFFIT_TOO_DEEP",
]);

/** Espacio libre frente a una puerta, medido desde cada cara del muro. */
const DOOR_CLEARANCE_MM = 600;
/** Diferencia de altura que no se avisa: menos de lo que se nota en obra. */
const HEIGHT_SLACK_MM = 1;
/** Lo que un equipo puede asomarse a un costado del hueco sin estorbar. */
const DOOR_GRAZE_MM = 50;

export interface ValidationWarning {
  code: WarningCode;
  /** Explicación en español (Chile). */
  message: string;
  /** Ids implicados, ordenados. */
  ids: string[];
}

export interface ValidateOptions {
  /** Pasillo mínimo entre equipos o entre equipo y muro, en mm. Por defecto 900. */
  minAisleMm?: number;
}

/**
 * Advertencias deterministas sobre un documento. No lo modifica.
 * Los muros y equipos `demolish` no cuentan para choques ni pasillos (van a desaparecer).
 * Orden: por código y luego por ids.
 */
export function validate(source: Doc, options: ValidateOptions = {}): ValidationWarning[] {
  const doc = completeDoc(source);
  const minAisle = options.minAisleMm ?? DEFAULT_MIN_AISLE_MM;
  const warnings: ValidationWarning[] = [];

  const openings = sortedIds(doc.openings)
    .map((id) => doc.openings[id])
    .filter(isDefined);
  const equipment = sortedIds(doc.equipment)
    .map((id) => doc.equipment[id])
    .filter(isDefined)
    .filter((piece) => piece.state !== "demolish");
  const walls = sortedIds(doc.walls)
    .map((id) => doc.walls[id])
    .filter(isDefined)
    .filter((wall) => wall.kind !== "demolish");

  for (const opening of openings) {
    const wall = doc.walls[opening.wall_id];
    if (wall === undefined) {
      warnings.push(
        warning(
          "REF_NOT_FOUND",
          `El vano "${opening.id}" apunta al muro "${opening.wall_id}", que no existe.`,
          [opening.id, opening.wall_id],
        ),
      );
      continue;
    }
    const length = wallLength(wall);
    if (opening.offset < -EPS || opening.offset + opening.width > length + EPS) {
      warnings.push(
        warning(
          "OPENING_OUT_OF_WALL",
          `El vano "${opening.id}" queda fuera del muro "${wall.id}".`,
          [opening.id, wall.id],
        ),
      );
    }
  }

  const byWall = new Map<string, Opening[]>();
  for (const opening of openings) {
    const list = byWall.get(opening.wall_id) ?? [];
    list.push(opening);
    byWall.set(opening.wall_id, list);
  }
  for (const list of byWall.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const first = list[i];
        const second = list[j];
        if (first === undefined || second === undefined) continue;
        const overlap =
          first.offset < second.offset + second.width - EPS &&
          second.offset < first.offset + first.width - EPS;
        if (overlap) {
          warnings.push(
            warning("OPENING_OVERLAP", `Los vanos "${first.id}" y "${second.id}" se solapan.`, [
              first.id,
              second.id,
            ]),
          );
        }
      }
    }
  }

  for (const dimension of sortedIds(doc.dimensions)
    .map((id) => doc.dimensions[id])
    .filter(isDefined)) {
    for (const ref of [dimension.from_ref, dimension.to_ref]) {
      try {
        resolveRef(doc, ref);
      } catch (error) {
        if (error instanceof PlanFailure) {
          warnings.push(
            warning(
              "REF_NOT_FOUND",
              `La cota "${dimension.id}" usa una referencia que no existe: ${error.message}`,
              [dimension.id],
            ),
          );
        } else {
          throw error;
        }
      }
    }
  }

  for (const piece of equipment) {
    const shape = equipmentPolygon(piece);
    for (const wall of walls) {
      const wallShape = wallPolygon(wall);
      if (convexOverlap(shape, wallShape)) {
        warnings.push(
          warning(
            "EQUIPMENT_WALL_CLASH",
            `El equipo "${piece.id}" choca con el muro "${wall.id}".`,
            [piece.id, wall.id],
          ),
        );
      } else {
        checkAisle(warnings, piece.id, wall.id, convexDistance(shape, wallShape), minAisle);
      }
    }
  }
  for (const id of standingElements(doc)) {
    const outline = bodyOf(doc, id)?.outline;
    const level = heightOf(doc, id);
    if (outline === undefined) continue;
    for (const piece of equipment) {
      if (apart(level, heightOf(doc, piece.id)) > -EPS) continue;
      if (!convexOverlap(equipmentPolygon(piece), outline)) continue;
      warnings.push(
        warning(
          "EQUIPMENT_ELEMENT_CLASH",
          `El equipo "${piece.id}" choca con el elemento "${id}".`,
          [piece.id, id],
        ),
      );
    }
  }
  for (let i = 0; i < equipment.length; i += 1) {
    for (let j = i + 1; j < equipment.length; j += 1) {
      const first = equipment[i];
      const second = equipment[j];
      if (first === undefined || second === undefined) continue;
      // Una campana va sobre la cocina: no chocan ni dejan pasillo entre ellas.
      if (isOverhead(first.label) !== isOverhead(second.label)) continue;
      if (oneAboveTheOther(first, second)) continue;
      const a = equipmentPolygon(first);
      const b = equipmentPolygon(second);
      // Un lavaplatos dentro de un mesón está bien puesto.
      if (convexContains(a, b) || convexContains(b, a)) continue;
      if (convexOverlap(a, b)) {
        warnings.push(
          warning(
            "EQUIPMENT_OVERLAP",
            `Los equipos "${first.id}" y "${second.id}" se superponen.`,
            [first.id, second.id],
          ),
        );
      } else {
        checkAisle(warnings, first.id, second.id, convexDistance(a, b), minAisle);
      }
    }
  }

  for (const opening of openings) {
    if (opening.type !== "door") continue;
    const wall = doc.walls[opening.wall_id];
    if (wall === undefined) continue;
    // El hueco y lo que hay que dejar libre a cada lado para poder pasar.
    const doorShape = wallSpanPolygon(
      { ...wall, thickness: wall.thickness + 2 * DOOR_CLEARANCE_MM },
      opening.offset + DOOR_GRAZE_MM,
      opening.offset + opening.width - DOOR_GRAZE_MM,
    );
    for (const piece of equipment) {
      if (isOverhead(piece.label)) continue;
      if (convexOverlap(doorShape, equipmentPolygon(piece))) {
        warnings.push(
          warning(
            "DOOR_BLOCKED_BY_EQUIPMENT",
            `La puerta "${opening.id}" queda bloqueada por el equipo "${piece.id}".`,
            [opening.id, piece.id],
          ),
        );
      }
    }
  }

  checkReferences(warnings, doc);
  checkHeights(warnings, doc, openings, equipment);
  for (const id of acrossLevels(doc)) {
    const message = `El equipo "${id}" queda parte en un piso y parte en otro.`;
    warnings.push(warning("EQUIPMENT_ACROSS_LEVELS", message, [id]));
  }

  return warnings.sort((x, y) =>
    x.code === y.code ? compareText(x.ids.join("|"), y.ids.join("|")) : compareText(x.code, y.code),
  );
}

/** ¿Uno termina antes de que empiece el otro? Solo si se conocen las alturas de los dos. */
function oneAboveTheOther(first: Equipment, second: Equipment): boolean {
  const a = verticalSpan(first);
  const b = verticalSpan(second);
  return a !== undefined && b !== undefined && (a.top <= b.base + EPS || b.top <= a.base + EPS);
}

function verticalSpan(piece: Equipment): { base: number; top: number } | undefined {
  if (piece.base_z === undefined || piece.height === undefined) return undefined;
  return { base: piece.base_z, top: piece.base_z + piece.height };
}

/** Apoyos, cielos y datos que hablan de algo que ya no está. */
function checkReferences(out: ValidationWarning[], doc: Doc): void {
  for (const [collection, what] of [
    ["equipment", "El equipo"],
    ["soffits", "La cenefa"],
  ] as const) {
    for (const id of sortedIds(doc[collection])) {
      const attach = doc[collection][id]?.attach;
      if (attach === undefined) continue;
      const hosts = attach.to.kind === "equipment" ? doc.equipment : doc.walls;
      for (const hostId of attachHosts(attach)) {
        if (Object.hasOwn(hosts, hostId)) continue;
        const message = `${what} "${id}" se apoya en "${hostId}", que no existe.`;
        out.push(warning("REF_NOT_FOUND", message, [id, hostId]));
      }
    }
  }
  for (const id of sortedIds(doc.ceilings)) {
    const spaceId = doc.ceilings[id]?.space_id;
    if (spaceId === undefined || Object.hasOwn(doc.spaces, spaceId)) continue;
    const message = `El cielo "${id}" cubre el recinto "${spaceId}", que no existe.`;
    out.push(warning("REF_NOT_FOUND", message, [id, spaceId]));
  }
  for (const id of sortedIds(doc.services ?? {})) {
    const point = doc.services?.[id];
    if (point === undefined) continue;
    const walls = point.host.on === "wall" ? [point.host.wall_id] : [];
    const lost = [
      ...walls.filter((wall) => !Object.hasOwn(doc.walls, wall)),
      ...point.equipment_ids.filter((piece) => !Object.hasOwn(doc.equipment, piece)),
    ];
    for (const other of lost) {
      const message = `El punto "${id}" apunta a "${other}", que no existe.`;
      out.push(warning("REF_NOT_FOUND", message, [id, other]));
    }
  }
  for (const id of sortedIds(doc.floor_levels ?? {})) {
    const shape = doc.floor_levels?.[id]?.shape;
    if (shape?.kind !== "fall" || Object.hasOwn(doc.services ?? {}, shape.service_id)) continue;
    const message = `El piso "${id}" cae hacia "${shape.service_id}", que no existe.`;
    out.push(warning("REF_NOT_FOUND", message, [id, shape.service_id]));
  }
  for (const key of Object.keys(doc.facts)) {
    if (factTargetExists(doc, key)) continue;
    const message = `El dato "${key}" habla de una pieza que no existe.`;
    out.push(warning("REF_NOT_FOUND", message, [key]));
  }
}

/**
 * Lo que no cabe bajo el cielo. Solo se revisa lo que se sabe: una pieza sin altura, o un lugar sin
 * altura de cielo, no es un error.
 */
function checkHeights(
  out: ValidationWarning[],
  doc: Doc,
  openings: readonly Opening[],
  equipment: readonly Equipment[],
): void {
  const rooms = interiorRooms(doc);
  const ceilingAt = ceilingSampler(doc, rooms);
  const floorAt = floorSampler(doc, rooms);
  const lowest = (points: readonly Point[]): number =>
    Math.min(...points.map((p) => ceilingAt(p) ?? Number.POSITIVE_INFINITY));
  const text = (mm: number): string => `${Math.round(mm)} mm`;

  for (const piece of equipment) {
    if (piece.height === undefined) continue;
    // Sin altura de base, lo que va en el piso parte en 0; de lo colgado no se sabe.
    if (piece.base_z === undefined && isOverhead(piece.label)) continue;
    // El cielo se mide desde el cero del plano; el equipo, desde el piso en que está parado.
    const top = standingOf(floorAt, piece).z + (piece.base_z ?? 0) + piece.height;
    const ceiling = lowest(insidePoints(piece));
    if (top <= ceiling + HEIGHT_SLACK_MM) continue;
    const message = `El equipo "${piece.id}" llega a ${text(top)} y el cielo ahí está a ${text(ceiling)}.`;
    out.push(warning("EQUIPMENT_ABOVE_CEILING", message, [piece.id]));
  }

  for (const opening of openings) {
    const { head, sill } = opening;
    if (head !== undefined && sill !== undefined && sill >= head) {
      const message = `El vano "${opening.id}" parte a ${text(sill)} y termina a ${text(head)}.`;
      out.push(warning("OPENING_HEIGHTS", message, [opening.id]));
    }
    const wall = doc.walls[opening.wall_id];
    if (head === undefined || wall === undefined || wall.kind === "demolish") continue;
    const sides = besideOpening(wall, opening);
    // Por el lado de afuera no hay cielo que tope: si algún lado da a un recinto, vale ese.
    const indoors = sides.filter((p) => roomAt(rooms, p) !== undefined);
    const ceiling = lowest(indoors.length > 0 ? indoors : sides);
    if (head <= ceiling + HEIGHT_SLACK_MM) continue;
    const message = `El vano "${opening.id}" llega a ${text(head)} y el cielo ahí está a ${text(ceiling)}.`;
    out.push(warning("OPENING_ABOVE_CEILING", message, [opening.id]));
  }

  for (const id of sortedIds(doc.soffits)) {
    const soffit = doc.soffits[id];
    if (soffit === undefined || soffit.state === "demolish") continue;
    const ceiling = lowest([...soffit.polygon, centroid(soffit.polygon)]);
    if (soffit.drop < ceiling) continue;
    const message = `La cenefa "${id}" baja ${text(soffit.drop)} y el cielo ahí está a ${text(ceiling)}.`;
    out.push(warning("SOFFIT_TOO_DEEP", message, [id]));
  }
}

/** Puntos repartidos dentro de la huella, sin tocar el borde: ahí manda el muro vecino. */
function insidePoints(piece: Equipment): Point[] {
  const at = [-0.5, -0.25, 0, 0.25, 0.5];
  const w = piece.footprint.w - 2;
  const d = piece.footprint.d - 2;
  return at.flatMap((x) =>
    at.map((y) => add(piece.position, rotateVec({ x: x * w, y: y * d }, piece.rotation))),
  );
}

/** Puntos a ambos lados del muro, frente al inicio, el medio y el final del vano. */
function besideOpening(wall: Wall, opening: Opening): Point[] {
  const dir = unit(sub(wall.b, wall.a));
  const out = scale(leftNormal(dir), wall.thickness / 2 + 1);
  return [1, opening.width / 2, opening.width - 1].flatMap((along) => {
    const p = add(wall.a, scale(dir, opening.offset + along));
    return [add(p, out), sub(p, out)];
  });
}

function checkAisle(
  out: ValidationWarning[],
  idA: string,
  idB: string,
  gap: number,
  minAisle: number,
): void {
  if (gap > EPS && gap < minAisle) {
    out.push(
      warning(
        "AISLE_TOO_NARROW",
        `El pasillo entre "${idA}" y "${idB}" mide ${Math.round(gap)} mm (mínimo ${minAisle} mm).`,
        [idA, idB].sort(),
      ),
    );
  }
}

function warning(code: WarningCode, message: string, ids: string[]): ValidationWarning {
  return { code, message, ids: [...ids].sort() };
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
