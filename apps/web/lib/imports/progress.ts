import { Op } from "@arquiagent/ops-schema";
import { z } from "zod";

import { ImportPiece, Reading } from "./contract";
import type { CadKind } from "./file-kind";

/**
 * El avance de una lectura: una línea de JSON por aviso. El lector avisa `start` y `layer`; el servidor
 * le suma `beat`, `done` y `error`. Lo de `done` manda sobre todo lo anterior.
 */
export const NDJSON = "application/x-ndjson";

const Start = z.strictObject({
  t: z.literal("start"),
  page: Reading.shape.page,
  pages: Reading.shape.pages,
  scale: Reading.shape.scale.unwrap(),
  trace: Reading.shape.trace,
});
const Layer = z.strictObject({
  t: z.literal("layer"),
  pass: z.enum(["structure", "equipment", "furniture"]),
  ops: z.array(Op),
  pieces: z.array(ImportPiece),
});
export const ReaderEvent = z.discriminatedUnion("t", [Start, Layer]);
export type ReaderEvent = z.infer<typeof ReaderEvent>;

export type StreamEvent =
  | ReaderEvent
  | { t: "beat" }
  | { t: "done"; reading: Reading }
  | { t: "error"; error: { code: string; message: string } };

/** Lo que ya se sabe mientras se lee. */
export interface Progress {
  sheet: z.infer<typeof Start> | null;
  layers: ReadonlyArray<z.infer<typeof Layer>>;
}
export const NOT_YET: Progress = { sheet: null, layers: [] };

export function progressed(progress: Progress, event: ReaderEvent): Progress {
  if (event.t === "start") return { sheet: event, layers: [] };
  return { ...progress, layers: [...progress.layers, event] };
}

/** Lo que hay hasta ahora, con la forma de una lectura: así lo dibuja la misma pantalla. */
export function partialReading(kind: CadKind, { sheet, layers }: Progress): Reading | null {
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
    ops: layers.flatMap((layer) => layer.ops),
    pieces: layers.flatMap((layer) => layer.pieces),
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
