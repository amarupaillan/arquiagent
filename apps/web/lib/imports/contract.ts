import { Op } from "@arquiagent/ops-schema";
import { z } from "zod";

import { CodeList } from "./code-names.ts";
import { CAD_KINDS } from "./file-kind.ts";

/**
 * Pedido y respuesta del lector de planos, versión 1. El contrato está en
 * services/cad-worker/src/cad_worker/plan_import/CONTRATO.md: si cambia uno, cambia el otro.
 */

const finite = z.number().finite();
const Pair = z.tuple([finite, finite]);

const Measure = z.strictObject({
  kind: z.literal("measure"),
  a: Pair,
  b: Pair,
  mm: finite.positive().max(1_000_000),
});
const Ratio = z.strictObject({ kind: z.literal("ratio"), n: finite.positive().max(10_000) });
const Unit = z.strictObject({
  kind: z.literal("unit"),
  unit: z.enum(["mm", "cm", "m", "in", "ft"]),
});

export const ScaleChoice = z.discriminatedUnion("kind", [Measure, Ratio, Unit]);
export type ScaleChoice = z.infer<typeof ScaleChoice>;

/** Lo que elige la persona. El archivo, su tipo y su ruta los pone el servidor. */
export const ReadRequest = z.strictObject({
  page: z.number().int().min(0).max(9999).nullable().default(null),
  area: z
    .tuple([finite, finite, finite, finite])
    .refine(([x0, y0, x1, y1]) => x1 > x0 && y1 > y0, "la zona está al revés")
    .nullable()
    .default(null),
  scale: ScaleChoice.nullable().default(null),
});
export type ReadRequest = z.infer<typeof ReadRequest>;
export const WHOLE: ReadRequest = { page: null, area: null, scale: null };

const Page = z.strictObject({
  index: z.number().int().min(0),
  width: finite.nonnegative(),
  height: finite.nonnegative(),
  content: z.enum(["vector", "scan", "empty"]),
  items: z.number().int().nonnegative(),
});

const Scale = z.strictObject({
  mm_per_unit: finite.positive(),
  ratio: finite.positive().nullable(),
  source: z.enum(["dimensions", "printed", "units", "measure", "ratio"]),
  agree: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  sure: z.boolean(),
  text: z.string(),
});

const Trace = z.strictObject({
  width: finite.nonnegative(),
  height: finite.nonnegative(),
  paths: z.array(z.array(finite).refine((path) => path.length >= 4 && path.length % 2 === 0)),
  texts: z.array(
    z.strictObject({ text: z.string(), x: finite, y: finite, size: finite, angle: finite }),
  ),
  truncated: z.boolean(),
});
export type Trace = z.infer<typeof Trace>;

export const ImportPiece = z.strictObject({
  id: z.string().min(1).max(64),
  kind: z.enum([
    "wall",
    "door",
    "window",
    "pass",
    "equipment",
    "furniture",
    "plant",
    "column",
    "room",
  ]),
  name: z.string(),
  sure: z.enum(["read", "assumed"]),
  why: z.string(),
  clues: z.array(z.string()),
});
export type ImportPiece = z.infer<typeof ImportPiece>;

const WrittenDim = z.strictObject({
  text: z.string(),
  mm: finite,
  measured: finite,
  ok: z.boolean(),
  a: Pair,
  b: Pair,
});

/** Algo escrito en la planta que no se pudo unir a una pieza. `at`: dónde está, en el trazo. */
const LooseText = z.strictObject({
  /** Un código de equipo sin su pieza, o cualquier otro texto. */
  kind: z.enum(["code", "text"]),
  /** Lo que está escrito. Con `kind`, dice qué pregunta es: no se repite. */
  subject: z.string().min(1).max(80),
  text: z.string().min(1).max(300),
  at: z.array(Pair).min(1),
});
export type LooseText = z.infer<typeof LooseText>;

export const Reading = z
  .strictObject({
    version: z.literal(1),
    kind: z.enum(CAD_KINDS),
    status: z.enum(["ready", "needs_scale", "scanned", "empty"]),
    pages: z.array(Page),
    page: z.number().int().min(0),
    /** Además de marcar una medida, cómo se puede dar la escala a mano. */
    scale_by: z.enum(["ratio", "unit"]).nullable(),
    scale: Scale.nullable(),
    trace: Trace,
    ops: z.array(Op),
    pieces: z.array(ImportPiece),
    dims: z.array(WrittenDim),
    questions: z.array(LooseText).default([]),
    /** La ficha de equipos que viene en la misma hoja, fuera de la planta. */
    sheet: CodeList.nullable().optional(),
    notes: z.array(z.string()),
  })
  .refine((reading) => reading.status !== "ready" || reading.scale !== null, {
    message: "una lectura lista tiene escala",
    path: ["scale"],
  });
export type Reading = z.infer<typeof Reading>;

/** Una foto pasada a JPEG. */
export const Converted = z.strictObject({
  version: z.literal(1),
  kind: z.literal("photo"),
  jpeg: z.base64().min(1),
});

/** Recortes del trazo con sus dudas numeradas. */
export const Crops = z.strictObject({
  version: z.literal(1),
  kind: z.literal("crops"),
  crops: z.array(z.strictObject({ id: z.string().min(1), png: z.base64().min(1) })),
});

/** Cómo rechaza un archivo (código de salida 2). */
export const Refused = z.object({ error: z.string().min(1).max(500) });
