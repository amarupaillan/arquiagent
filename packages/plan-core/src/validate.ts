import type { Opening } from "@arquiagent/ops-schema";

import { DEFAULT_MIN_AISLE_MM } from "./defaults.ts";
import { type Doc, sortedIds } from "./doc.ts";
import {
  convexContains,
  convexDistance,
  convexOverlap,
  EPS,
  equipmentPolygon,
  wallPolygon,
  wallSpanPolygon,
  wallLength,
} from "./geometry.ts";
import { isOverhead } from "./labels.ts";
import { resolveRef } from "./refs.ts";
import { PlanFailure } from "./errors.ts";
import { compareText } from "./shared.ts";

export type WarningCode =
  | "OPENING_OUT_OF_WALL"
  | "OPENING_OVERLAP"
  | "REF_NOT_FOUND"
  | "EQUIPMENT_WALL_CLASH"
  | "EQUIPMENT_OVERLAP"
  | "AISLE_TOO_NARROW"
  | "DOOR_BLOCKED_BY_EQUIPMENT";

/** Espacio libre frente a una puerta, medido desde cada cara del muro. */
const DOOR_CLEARANCE_MM = 600;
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
 * Los muros `demolish` no cuentan para choques ni pasillos (van a desaparecer).
 * Orden: por código y luego por ids.
 */
export function validate(doc: Doc, options: ValidateOptions = {}): ValidationWarning[] {
  const minAisle = options.minAisleMm ?? DEFAULT_MIN_AISLE_MM;
  const warnings: ValidationWarning[] = [];

  const openings = sortedIds(doc.openings)
    .map((id) => doc.openings[id])
    .filter(isDefined);
  const equipment = sortedIds(doc.equipment)
    .map((id) => doc.equipment[id])
    .filter(isDefined);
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
  for (let i = 0; i < equipment.length; i += 1) {
    for (let j = i + 1; j < equipment.length; j += 1) {
      const first = equipment[i];
      const second = equipment[j];
      if (first === undefined || second === undefined) continue;
      // Una campana va sobre la cocina: no chocan ni dejan pasillo entre ellas.
      if (isOverhead(first.label) !== isOverhead(second.label)) continue;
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

  return warnings.sort((x, y) =>
    x.code === y.code ? compareText(x.ids.join("|"), y.ids.join("|")) : compareText(x.code, y.code),
  );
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
