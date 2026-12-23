import type { Op } from "@arquiagent/ops-schema";
import { Note as NoteSchema, Op as OpSchema } from "@arquiagent/ops-schema";

import { placeEquipment, settleAttachments, wallShapes } from "./attach.ts";
import { DEFAULT_SNAP_TOLERANCE_MM } from "./defaults.ts";
import { cloneDoc, completeDoc, type Doc, hasId, removeEntity, takeId } from "./doc.ts";
import { dimensionAdd, dimensionDelete, dimensionSet } from "./dimensions.ts";
import { fail, ok, PlanFailure, type PlanError, type PlanNotice, type Result } from "./errors.ts";
import { floorLevelAdd, floorLevelDelete, floorLevelSet } from "./levels/zones.ts";
import { lightAdd, lightDelete, lightSet } from "./lights.ts";
import { capital, nameOf } from "./names.ts";
import { finishClear, finishSet, zoneAdd, zoneDelete } from "./finishes.ts";
import {
  equipmentPlace,
  equipmentRemove,
  equipmentSet,
  soffitAdd,
  soffitDelete,
  soffitSet,
} from "./pieces.ts";
import { requireEquipment } from "./refs.ts";
import { serviceAdd, serviceDelete, serviceSet, settleServices } from "./services/points.ts";
import { type Ctx, parseEntity, patched } from "./shared.ts";
import {
  ceilingAdd,
  ceilingDelete,
  ceilingSet,
  elementAdd,
  elementDelete,
  elementSet,
  factSet,
  spaceAdd,
  spaceDelete,
  spaceSet,
} from "./spaces.ts";
import { isUndoToken, restoreUndo, type UndoToken } from "./undo.ts";
import {
  openingAdd,
  openingDelete,
  openingMove,
  openingSet,
  wallAdd,
  wallDelete,
  wallMarkDemolish,
  wallMove,
  wallSet,
} from "./walls.ts";

export interface ApplyOptions {
  /** Distancia máxima (mm) para unir dos extremos. Por defecto 20 mm. */
  snapToleranceMm?: number;
}

/**
 * Aplica operaciones públicas (A3) a un documento. Puro: no muta `doc`. Determinista.
 * Valida cada operación con el esquema y devuelve INVALID_OP con su índice.
 * Atómico: si una operación falla, todo el lote falla. Nunca lanza por una regla de negocio.
 */
export function apply(doc: Doc, ops: readonly Op[], options?: ApplyOptions): Result<Doc>;
/**
 * Deshace lo que produjo `invert`. Solo acepta tokens reales: el documento debe ser el
 * posterior que vio `invert` (si no, UNDO_STALE). No valida ni ejecuta operaciones.
 */
export function apply(doc: Doc, undo: UndoToken, options?: ApplyOptions): Result<Doc>;
export function apply(
  doc: Doc,
  input: readonly Op[] | UndoToken,
  options: ApplyOptions = {},
): Result<Doc> {
  if (isUndoToken(input)) {
    return restoreUndo(doc, input);
  }
  return runOps(doc, input, options);
}

function runOps(doc: Doc, ops: readonly unknown[], options: ApplyOptions): Result<Doc> {
  if (!Array.isArray(ops)) {
    return {
      ok: false,
      error: {
        code: "INVALID_OP",
        message: "Entrada inválida: se esperaba una lista de operaciones o un token de deshacer.",
      },
    };
  }
  const tol = options.snapToleranceMm ?? DEFAULT_SNAP_TOLERANCE_MM;

  const parsed: Op[] = [];
  for (const [index, raw] of ops.entries()) {
    const result = OpSchema.safeParse(raw);
    if (!result.success) {
      const detail = result.error.issues
        .map((issue) => `${issue.path.join(".") || "operación"}: ${issue.message}`)
        .join("; ");
      return {
        ok: false,
        error: {
          code: "INVALID_OP",
          message: `Operación ${index} inválida: ${detail}`,
          opIndex: index,
        },
      };
    }
    parsed.push(result.data);
  }

  const work = cloneDoc(completeDoc(doc));
  const ctx: Ctx = { doc: work, tol, detached: new Set(), notices: [] };
  for (const [index, op] of parsed.entries()) {
    try {
      if (MOVES_WALLS.has(op.op)) ctx.wallsBefore ??= wallShapes(work);
      else if (TOUCHES_PIECES.has(op.op)) settleAttachments(ctx);
      applyOne(ctx, op);
    } catch (error) {
      if (error instanceof PlanFailure) {
        const planError: PlanError = { code: error.code, message: error.message, opIndex: index };
        return { ok: false, error: planError };
      }
      throw error;
    }
  }
  settleAttachments(ctx);
  settleServices(ctx);
  const notices = [...detachNotices(ctx), ...ctx.notices];
  return notices.length === 0 ? ok(work) : { ok: true, value: work, notices };
}

/** Cambian la geometría de los muros: lo que está apoyado en ellos los sigue al terminar la racha. */
const MOVES_WALLS: ReadonlySet<Op["op"]> = new Set(["wall.move", "wall.set", "dim.set"]);

/** Leen o mueven piezas apoyadas: antes, cada una tiene que estar donde la dejó su muro. */
const TOUCHES_PIECES: ReadonlySet<Op["op"]> = new Set([
  "wall.delete",
  "soffit.add",
  "soffit.set",
  "soffit.delete",
  "equipment.place",
  "equipment.move",
  "equipment.set",
  "equipment.remove",
]);

/** Una pieza que se volvió a apoyar en el mismo lote no quedó suelta: no se avisa. */
function detachNotices({ doc, detached }: Ctx): PlanNotice[] {
  return [...detached]
    .sort()
    .filter((id) => {
      const piece = doc.equipment[id] ?? doc.soffits[id];
      return piece !== undefined && piece.attach === undefined;
    })
    .map((id) => ({
      code: "DETACHED",
      message: `${capital(nameOf(doc, id))} ya no se mueve junto con su muro: no calza donde quedó.`,
      ids: [id],
    }));
}

function applyOne(ctx: Ctx, op: Op): void {
  const { doc } = ctx;
  switch (op.op) {
    case "wall.add":
      return wallAdd(ctx, op);
    case "wall.delete":
      return wallDelete(ctx, op.id);
    case "wall.mark_demolish":
      return wallMarkDemolish(ctx, op.id);
    case "wall.move":
      return wallMove(ctx, op.id, { x: op.delta.x, y: op.delta.y });
    case "wall.set":
      return wallSet(ctx, op.id, op.patch);
    case "opening.add":
      return openingAdd(ctx, op);
    case "opening.set":
      return openingSet(ctx, op.id, op.patch);
    case "opening.delete":
      return openingDelete(ctx, op.id);
    case "opening.move":
      return openingMove(ctx, op);
    case "soffit.add":
      return soffitAdd(ctx, op);
    case "soffit.set":
      return soffitSet(ctx, op.id, op.patch);
    case "soffit.delete":
      return soffitDelete(ctx, op.id);
    case "equipment.place":
      return equipmentPlace(ctx, op);
    case "equipment.move":
      return placeEquipment(ctx, requireEquipment(doc, op.id), op.position, op.rotation);
    case "equipment.set":
      return equipmentSet(ctx, op.id, op.patch);
    case "equipment.remove":
      return equipmentRemove(ctx, op.id);
    case "space.add":
      return spaceAdd(ctx, op);
    case "space.set":
      return spaceSet(ctx, op.id, op.patch);
    case "space.delete":
      return spaceDelete(ctx, op.id);
    case "ceiling.add":
      return ceilingAdd(ctx, op);
    case "ceiling.set":
      return ceilingSet(ctx, op.id, op.patch);
    case "ceiling.delete":
      return ceilingDelete(ctx, op.id);
    case "level.set":
      doc.level = patched(doc.level, op.patch);
      return;
    case "element.add":
      return elementAdd(ctx, op);
    case "element.set":
      return elementSet(ctx, op.id, op.patch);
    case "element.delete":
      return elementDelete(ctx, op.id);
    case "fact.set":
      return factSet(ctx, op.key, op.fact);
    case "finish.set":
      return finishSet(ctx, op.target, op.finish);
    case "finish.clear":
      return finishClear(ctx, op.target);
    case "zone.add":
      return zoneAdd(ctx, op);
    case "zone.delete":
      return zoneDelete(ctx, op.id);
    case "light.add":
      return lightAdd(ctx, op);
    case "light.set":
      return lightSet(ctx, op.id, op.patch);
    case "light.delete":
      return lightDelete(ctx, op.id);
    case "dim.add":
      return dimensionAdd(ctx, op);
    case "dim.set":
      return dimensionSet(ctx, op.id, op.value, op.anchor);
    case "dim.delete":
      return dimensionDelete(ctx, op.id);
    case "note.add": {
      const id = op.id ?? takeId(doc, "n", doc.notes);
      if (hasId(doc.notes, id)) throw fail("ID_EXISTS", `Ya existe una nota con id "${id}".`);
      doc.notes[id] = parseEntity(
        NoteSchema,
        {
          id,
          position: { x: op.position.x, y: op.position.y },
          text: op.text,
          stroke_ids: op.stroke_ids ?? [],
        },
        "nota",
      );
      return;
    }
    case "service.add":
      return serviceAdd(ctx, op);
    case "service.set":
      return serviceSet(ctx, op.id, op.patch);
    case "service.delete":
      return serviceDelete(ctx, op.id);
    case "floor_level.add":
      return floorLevelAdd(ctx, op);
    case "floor_level.set":
      return floorLevelSet(ctx, op.id, op.patch);
    case "floor_level.delete":
      return floorLevelDelete(ctx, op.id);
    case "note.delete":
      if (!hasId(doc.notes, op.id)) throw fail("NOT_FOUND", `No existe la nota "${op.id}".`);
      removeEntity(doc, "notes", op.id);
      return;
  }
}
