import type { Op } from "@arquiagent/ops-schema";
import {
  Equipment as EquipmentSchema,
  Note as NoteSchema,
  Op as OpSchema,
  Soffit as SoffitSchema,
} from "@arquiagent/ops-schema";

import { DEFAULT_EQUIPMENT_FOOTPRINT_MM, DEFAULT_SNAP_TOLERANCE_MM } from "./defaults.ts";
import { cloneDoc, type Doc, hasId, takeId } from "./doc.ts";
import { dimensionAdd, dimensionDelete, dimensionSet } from "./dimensions.ts";
import { fail, ok, PlanFailure, type PlanError, type Result } from "./errors.ts";
import { checkSeqRestore, type InternalOp, type SeqRestoreOp } from "./internal.ts";
import { type Point, signedArea } from "./geometry.ts";
import { dimensionsReferencing, requireEquipment } from "./refs.ts";
import { type Ctx, omitUndefined, parseEntity } from "./shared.ts";
import {
  openingAdd,
  openingDelete,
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
 * Aplica operaciones públicas (A3) a un documento. Puro: no muta `doc`. Determinista:
 * mismo documento y mismas operaciones dan el mismo resultado (serialización canónica).
 *
 * Atómico: si una operación falla, todo el lote falla y se devuelve el error con el
 * índice de la operación. Nunca lanza por una regla de negocio. Rechaza operaciones
 * fuera de la unión pública, también la interna `seq.restore`.
 */
export function apply(doc: Doc, ops: readonly Op[], options: ApplyOptions = {}): Result<Doc> {
  return runOps(doc, ops, options, false);
}

/**
 * Motor interno: acepta además `seq.restore`. Lo usa `invert` y sus tests. No se
 * exporta desde el índice del paquete ni la ve la IA.
 */
export function applyInternal(
  doc: Doc,
  ops: readonly InternalOp[],
  options: ApplyOptions = {},
): Result<Doc> {
  return runOps(doc, ops, options, true);
}

function runOps(
  doc: Doc,
  ops: readonly unknown[],
  options: ApplyOptions,
  internal: boolean,
): Result<Doc> {
  const tol = options.snapToleranceMm ?? DEFAULT_SNAP_TOLERANCE_MM;

  const parsed: InternalOp[] = [];
  for (const [index, raw] of ops.entries()) {
    if (internal && isSeqRestore(raw)) {
      const problem = checkSeqRestore(raw);
      if (problem !== undefined) {
        return {
          ok: false,
          error: {
            code: "INVALID_OP",
            message: `Operación ${index} inválida: ${problem}`,
            opIndex: index,
          },
        };
      }
      parsed.push(raw as SeqRestoreOp);
      continue;
    }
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

  const work = cloneDoc(doc);
  const ctx: Ctx = { doc: work, tol };
  for (const [index, op] of parsed.entries()) {
    try {
      applyOne(ctx, op);
    } catch (error) {
      if (error instanceof PlanFailure) {
        const planError: PlanError = { code: error.code, message: error.message, opIndex: index };
        return { ok: false, error: planError };
      }
      throw error;
    }
  }
  return ok(work);
}

function isSeqRestore(raw: unknown): raw is { op: "seq.restore"; counters?: unknown } {
  return typeof raw === "object" && raw !== null && (raw as { op?: unknown }).op === "seq.restore";
}

function applyOne(ctx: Ctx, op: InternalOp): void {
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
    case "soffit.add": {
      const id = op.id ?? takeId(doc, "s", doc.soffits);
      if (hasId(doc.soffits, id)) throw fail("ID_EXISTS", `Ya existe una cenefa con id "${id}".`);
      const polygon: Point[] = op.polygon.map((p) => ({ x: p.x, y: p.y }));
      if (Math.abs(signedArea(polygon)) < 1) {
        throw fail(
          "SOFFIT_DEGENERATE",
          `La cenefa "${id}" tiene área cero: sus vértices están alineados.`,
        );
      }
      doc.soffits[id] = parseEntity(
        SoffitSchema,
        omitUndefined({ id, polygon: op.polygon, drop: op.drop, depth: op.depth }),
        "cenefa",
      );
      return;
    }
    case "soffit.delete":
      if (!hasId(doc.soffits, op.id)) throw fail("NOT_FOUND", `No existe la cenefa "${op.id}".`);
      delete doc.soffits[op.id];
      return;
    case "equipment.place": {
      const id = op.id ?? takeId(doc, "e", doc.equipment);
      if (hasId(doc.equipment, id)) throw fail("ID_EXISTS", `Ya existe un equipo con id "${id}".`);
      doc.equipment[id] = parseEntity(
        EquipmentSchema,
        omitUndefined({
          id,
          label: op.label,
          catalog_id: op.catalog_id,
          footprint: op.footprint ?? { ...DEFAULT_EQUIPMENT_FOOTPRINT_MM },
          position: { x: op.position.x, y: op.position.y },
          rotation: op.rotation,
          // Sin catálogo = dato sin confirmar (provisional). Ver README.
          provisional: op.catalog_id === undefined,
        }),
        "equipo",
      );
      return;
    }
    case "equipment.move": {
      const equipment = requireEquipment(doc, op.id);
      equipment.position = { x: op.position.x, y: op.position.y };
      if (op.rotation !== undefined) equipment.rotation = op.rotation;
      return;
    }
    case "equipment.remove": {
      requireEquipment(doc, op.id);
      const users = dimensionsReferencing(
        doc,
        (ref) => ref.kind === "equipment" && ref.equipment_id === op.id,
      );
      if (users.length > 0) {
        throw fail(
          "REF_IN_USE",
          `No se puede quitar el equipo "${op.id}": lo usan las cotas ${users.join(", ")}.`,
        );
      }
      delete doc.equipment[op.id];
      return;
    }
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
    case "note.delete":
      if (!hasId(doc.notes, op.id)) throw fail("NOT_FOUND", `No existe la nota "${op.id}".`);
      delete doc.notes[op.id];
      return;
    case "seq.restore":
      // Restaura el contador completo (o su ausencia). Lo emite solo invert.
      if (op.counters === null) {
        delete doc.seq;
      } else {
        doc.seq = { ...op.counters };
      }
      return;
  }
}
