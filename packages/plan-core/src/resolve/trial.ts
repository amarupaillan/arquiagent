import type { Op } from "@arquiagent/ops-schema";

import { apply } from "../apply.ts";
import { roomAt } from "../ceiling.ts";
import type { Doc } from "../doc.ts";
import type { PlanError } from "../errors.ts";
import { dist, EPS } from "../geometry.ts";
import { interiorRooms } from "../interior.ts";
import { capital, nameOf } from "../names.ts";
import { BLOCKING_CODES, validate, type ValidationWarning } from "../validate.ts";
import { bodyOf } from "./body.ts";

type Trial =
  | { ok: true; after: Doc; fresh: ValidationWarning[]; notices: string[] }
  | { ok: false; message: string };

/** Prueba las operaciones sobre una copia. Solo cuentan los problemas que antes no estaban. */
export function tryOps(doc: Doc, ops: readonly Op[]): Trial {
  const result = apply(doc, ops);
  if (!result.ok) return { ok: false, message: applyMessage(doc, result.error, ops) };
  const key = (warning: ValidationWarning): string => `${warning.code} ${warning.ids.join("|")}`;
  const known = new Set(validate(doc).map(key));
  const fresh = validate(result.value).filter((warning) => !known.has(key(warning)));
  const blocking = fresh.find((warning) => BLOCKING_CODES.has(warning.code));
  if (blocking) return { ok: false, message: blockedMessage(result.value, blocking) };
  const outside = leftOutside(doc, result.value);
  if (outside) {
    return {
      ok: false,
      message: `No se puede: ${nameOf(doc, outside)} quedaría fuera de los muros.`,
    };
  }
  const notices = (result.notices ?? []).map((notice) => notice.message);
  return { ok: true, after: result.value, fresh, notices };
}

/** Equipo o cenefa que estaba en un recinto y que, con los mismos muros, quedó fuera de todos. */
function leftOutside(before: Doc, after: Doc): string | undefined {
  if (JSON.stringify(before.walls) !== JSON.stringify(after.walls)) return undefined;
  const rooms = interiorRooms(before);
  if (rooms.length === 0) return undefined;
  const ids = [...Object.keys(before.equipment), ...Object.keys(before.soffits)];
  return ids.find((id) => {
    const [from, to] = [bodyOf(before, id)?.center, bodyOf(after, id)?.center];
    if (!from || !to || dist(from, to) < EPS) return false;
    return roomAt(rooms, from) !== undefined && roomAt(rooms, to) === undefined;
  });
}

/** Los mensajes de `validate` hablan de ids; a la persona se le habla de las cosas por su nombre. */
function blockedMessage(doc: Doc, warning: ValidationWarning): string {
  const pieces = warning.ids.filter((id) => !Object.hasOwn(doc.walls, id));
  const [first = "", second = ""] = pieces.map((id) => nameOf(doc, id));
  switch (warning.code) {
    case "EQUIPMENT_WALL_CLASH":
      return `No se puede: ${first} chocaría con un muro.`;
    case "EQUIPMENT_ELEMENT_CLASH":
    case "EQUIPMENT_OVERLAP":
      return `No se puede: ${first} chocaría con ${second}.`;
    case "EQUIPMENT_ABOVE_CEILING":
    case "OPENING_ABOVE_CEILING":
      return `No se puede: ${first} no cabe bajo el cielo en ese lugar.`;
    case "OPENING_HEIGHTS":
      return `No se puede: ${first} empezaría más arriba de donde termina.`;
    case "SOFFIT_TOO_DEEP":
      return "No se puede: la cenefa llegaría hasta el piso.";
    case "OPENING_OVERLAP":
      return `No se puede: ${first} y ${second} quedarían uno encima del otro.`;
    case "OPENING_OUT_OF_WALL":
      return `No se puede: ${first} no cabe en su muro.`;
    default:
      return "No se puede: algo quedaría apuntando a una pieza que no existe.";
  }
}

function applyMessage(doc: Doc, error: PlanError, ops: readonly Op[]): string {
  const op = error.opIndex === undefined ? undefined : ops[error.opIndex];
  const name = op && "id" in op && op.id !== undefined ? nameOf(doc, op.id) : "esa pieza";
  switch (error.code) {
    case "OPENING_OUT_OF_WALL":
      return "No se puede: un vano no cabría en su muro.";
    case "OPENING_OVERLAP":
      return "No se puede: dos vanos quedarían uno encima del otro.";
    case "ZERO_LENGTH":
      return "No se puede: un muro quedaría sin largo.";
    case "SOFFIT_DEGENERATE":
      return "No se puede: la cenefa quedaría sin superficie.";
    case "NOT_FOUND":
      return "Eso ya no está en el plano.";
    case "INVALID_OP":
    case "INVALID_ENTITY":
      return `${capital(name)} no puede quedar con esa medida: está fuera de lo permitido.`;
    default:
      return `No se puede hacer ese cambio en ${name}.`;
  }
}
