import { Op } from "@arquiagent/ops-schema";
import { z } from "zod";

import { ImportPiece, Reading } from "./contract";
import type { CadKind } from "./file-kind";

/**
 * El avance de una lectura: una línea de JSON por aviso. El lector manda un aviso por cada pasada o
 * zona que termina (`docs/coordinacion/contratos/lectura-por-capas.md`); el servidor le suma `beat`,
 * `done` y `error`. Lo de `done` manda sobre todo lo anterior.
 */
export const NDJSON = "application/x-ndjson";

const count = z.number().int().nonnegative();
export const ReaderEvent = z.strictObject({
  step: z.enum(["open", "structure", "equipment", "furniture"]),
  /** Zonas terminadas y cuántas son. null: esa pasada va a hoja completa. */
  zone: count.nullable(),
  zones: count.nullable(),
  /** Todo lo encontrado hasta aquí. */
  found: z.strictObject({ walls: count, openings: count, equipment: count, furniture: count }),
  /** Solo lo nuevo, en mm. */
  ops: z.array(Op),
  pieces: z.array(ImportPiece),
  /** La hoja ya abierta: solo en `open`. */
  sheet: z
    .strictObject({
      page: Reading.shape.page,
      pages: Reading.shape.pages,
      scale: Reading.shape.scale.unwrap(),
      trace: Reading.shape.trace,
    })
    .optional(),
});
export type ReaderEvent = z.infer<typeof ReaderEvent>;

export type StreamEvent =
  | ReaderEvent
  | { t: "beat" }
  | { t: "done"; reading: Reading }
  | { t: "error"; error: { code: string; message: string } };

/** Lo que ya se sabe mientras se lee. */
export interface Progress {
  sheet: NonNullable<ReaderEvent["sheet"]> | null;
  /** El último aviso. */
  last: ReaderEvent | null;
  ops: Reading["ops"];
  pieces: Reading["pieces"];
}
export const NOT_YET: Progress = { sheet: null, last: null, ops: [], pieces: [] };

export function progressed(progress: Progress, event: ReaderEvent): Progress {
  const before = event.step === "open" ? NOT_YET : progress;
  return {
    sheet: event.sheet ?? before.sheet,
    last: event,
    // Una zona sin novedades no vuelve a dibujar el plano.
    ops: event.ops.length > 0 ? [...before.ops, ...event.ops] : before.ops,
    pieces: event.pieces.length > 0 ? [...before.pieces, ...event.pieces] : before.pieces,
  };
}

/** Lo que hay hasta ahora, con la forma de una lectura: así lo dibuja la misma pantalla. */
export function partialReading(
  kind: CadKind,
  { sheet, ops, pieces }: Omit<Progress, "last">,
): Reading | null {
  if (!sheet) return null;
  return {
    version: 1,
    kind,
    status: "ready",
    pages: sheet.pages,
    page: sheet.page,
    scale_by: null,
    scale: sheet.scale,
    trace: sheet.trace,
    ops,
    pieces,
    dims: [],
    notes: [],
    questions: [],
  };
}

/** Parte un texto que llega a pedazos en líneas enteras. */
export function lineSplitter(onLine: (line: string) => void): (text: string) => void {
  let rest = "";
  return (text) => {
    const lines = (rest + text).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) if (line.trim() !== "") onLine(line);
  };
}
