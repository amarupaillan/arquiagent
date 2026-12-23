import {
  type FloorLevel,
  FloorLevel as FloorLevelSchema,
  type FloorLevelPatch,
  type Op,
} from "@arquiagent/ops-schema";

import { type Doc, hasId, removeEntity, takeId } from "../doc.ts";
import { fail } from "../errors.ts";
import { cosSin, EPS, signedArea } from "../geometry.ts";
import { requireService } from "../services/points.ts";
import { type Ctx, omitUndefined, parseEntity, patched } from "../shared.ts";
import { spanAlong } from "./shape.ts";

/** Topes para no aceptar un disparate: no son una norma. Una rampa accesible es bastante más suave. */
export const MAX_RAMP_PERCENT = 25;
export const MAX_RISER_MM = 400;

function requireLevel(doc: Doc, id: string): FloorLevel {
  const levels = doc.floor_levels ?? {};
  const level = hasId(levels, id) ? levels[id] : undefined;
  if (level === undefined) throw fail("NOT_FOUND", `No existe el desnivel "${id}".`);
  return level;
}

/** Por qué no puede ser así. `undefined`: está bien. En palabras para la persona. */
export function levelProblem({ polygon, shape }: Omit<FloorLevel, "id">): string | undefined {
  if (Math.abs(signedArea(polygon)) < 1) return "La zona no tiene superficie.";
  if (shape.kind !== "ramp" && shape.kind !== "steps") return undefined;
  const rise = Math.abs(shape.to_z - shape.from_z);
  if (rise < EPS) return "Tiene que subir o bajar algo: los dos lados quedaron a la misma altura.";
  if (shape.kind === "steps") {
    return rise / shape.count > MAX_RISER_MM
      ? `Con ${shape.count === 1 ? "un peldaño" : `${shape.count} peldaños`}, cada uno sería de ${Math.round(rise / shape.count) / 10} cm. Es demasiado alto para subirlo.`
      : undefined;
  }
  const [x, y] = cosSin(shape.dir_deg);
  const { low, high } = spanAlong(polygon, { x, y });
  const percent = (100 * rise) / (high - low);
  return percent > MAX_RAMP_PERCENT
    ? `La rampa quedaría con una pendiente de ${Math.round(percent)} %. Es demasiado empinada: tiene que ser más larga.`
    : undefined;
}

function checkLevel(doc: Doc, level: FloorLevel): FloorLevel {
  const problem = levelProblem(level);
  if (problem !== undefined) throw fail("INVALID_ENTITY", problem);
  const { shape } = level;
  if (shape.kind === "fall" && requireService(doc, shape.service_id).run === undefined) {
    throw fail("INVALID_ENTITY", "El piso solo puede caer hacia una canaleta.");
  }
  return level;
}

export function floorLevelAdd({ doc }: Ctx, op: Extract<Op, { op: "floor_level.add" }>): void {
  const levels = doc.floor_levels ?? {};
  const id = op.id ?? takeId(doc, "f", levels);
  if (hasId(levels, id)) throw fail("ID_EXISTS", `Ya existe un desnivel con id "${id}".`);
  const { op: _op, ...fields } = op;
  void _op;
  const level = parseEntity<FloorLevel>(
    FloorLevelSchema,
    omitUndefined({ ...fields, id }),
    "desnivel",
  );
  doc.floor_levels = { ...levels, [id]: checkLevel(doc, level) };
}

export function floorLevelSet({ doc }: Ctx, id: string, patch: FloorLevelPatch): void {
  const next = parseEntity<FloorLevel>(
    FloorLevelSchema,
    patched(requireLevel(doc, id), patch),
    "desnivel",
  );
  doc.floor_levels = { ...doc.floor_levels, [id]: checkLevel(doc, next) };
}

export function floorLevelDelete({ doc }: Ctx, id: string): void {
  requireLevel(doc, id);
  removeEntity(doc, "floor_levels", id);
}
