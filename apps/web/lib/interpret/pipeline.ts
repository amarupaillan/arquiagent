import { randomUUID } from "node:crypto";

import {
  AiError,
  estimateUsd,
  type CallMeta,
  type ImageInput,
  type MeteredAi,
  type ModelPrice,
  type PriceTable,
} from "@arquiagent/ai-adapter";
import { type Op } from "@arquiagent/ops-schema";
import { apply, validate, type Doc } from "@arquiagent/plan-core";

import { adjustOpsChecked, anchorWallsToStrokes } from "./adjust.ts";
import { buildEntities, cropOf, wallSegments } from "./context.ts";
import type { Pt } from "./geometry.ts";
import { ModelOutput, modelOutputJsonSchema, TOOL_NAME } from "./model-output.ts";
import { preclassify, type InkStroke, type ShapeKind } from "./preclassify.ts";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt.ts";
import type { InterpretStore } from "./store.ts";

/** Por debajo de este valor se pregunta en vez de proponer (PLAN.md A5). */
export const CONFIDENCE_THRESHOLD = 0.6;
export const MAX_ATTEMPTS = 2;
const MAX_OUTPUT_TOKENS = 1024;

export interface InterpretInput {
  doc: Doc;
  strokes: InkStroke[];
  transcript?: string | null;
  selectedId?: string | null;
  recentIntents: string[];
  catalogNames: string[];
  image?: ImageInput;
}

export interface InterpretDeps {
  ai: MeteredAi;
  prices: PriceTable;
  models: { interpret: string; retry: string };
  store: InterpretStore;
  now?: () => Date;
  clock?: () => number;
  newId?: () => string;
}

export interface Question {
  text: string;
  options: Array<{ label: string; ops: Op[] }>;
}

/** Error de ajuste geométrico: la propuesta no se emite sin ajustar y se informa aquí. */
export interface AdjustError {
  code: "ADJUST_OFF_GRID" | "ADJUST_FAILED";
  message: string;
}

export interface InterpretResult {
  intentId: string;
  proposalId: string;
  status: "proposal" | "question" | "note";
  ops: Op[];
  question: Question | null;
  reading: string | null;
  confidence: number;
  adjustError: AdjustError | null;
  shapes: Array<{ strokeId: string; kind: ShapeKind }>;
  warnings: string[];
  model: {
    name: string;
    attempts: number;
    latencyMs: number;
    costUsd: number;
    inputTokens: number;
    outputTokens: number;
  };
}

/** Resultado de validar ops contra el documento con `plan-core`. */
export type OpsCheck = { ok: true; doc: Doc } | { ok: false; message: string };

/** Validador determinista: aplica las operaciones sobre una copia y devuelve el error de `plan-core` si falla. */
export function checkOps(doc: Doc, ops: readonly Op[]): OpsCheck {
  const result = apply(doc, ops);
  if (result.ok) return { ok: true, doc: result.value };
  return { ok: false, message: `${result.error.code}: ${result.error.message}` };
}

/** Nota con la tinta original: lo que no se entiende nunca se vuelve geometría (A5). */
export function buildNoteOp(strokes: readonly InkStroke[]): Op {
  const points = strokes.flatMap((stroke) => stroke.points);
  const count = Math.max(points.length, 1);
  const position: Pt = {
    x: Math.round(points.reduce((sum, p) => sum + p.x, 0) / count / 10) * 10,
    y: Math.round(points.reduce((sum, p) => sum + p.y, 0) / count / 10) * 10,
  };
  return {
    op: "note.add",
    position,
    text: "Trazo sin interpretar: revisar con el arquitecto",
    stroke_ids: strokes.map((stroke) => stroke.id),
  };
}

const ENDPOINTS_OF = (doc: Doc): Pt[] => wallSegments(doc).flatMap((wall) => [wall.a, wall.b]);

type Prepared = { ok: true; ops: Op[] } | { ok: false; error: AdjustError };

/**
 * Interpreta una intención: preclasifica, llama al modelo, valida con plan-core, reintenta
 * una vez con el error como pista y ajusta la geometría. Si el ajuste no puede emitirse
 * en rejilla o no valida, la propuesta se convierte en nota con el código del error; nunca
 * se devuelven operaciones sin ajustar. Guarda la intención y la propuesta. No aplica nada.
 */
export async function interpretIntent(
  input: InterpretInput,
  deps: InterpretDeps,
  meta: CallMeta,
): Promise<InterpretResult> {
  const clock = deps.clock ?? (() => performance.now());
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => randomUUID());
  const started = clock();

  const walls = wallSegments(input.doc);
  const pre = preclassify(input.strokes, walls);
  const crop = cropOf(input.strokes);
  const context = {
    crop_mm: crop,
    selected_id: input.selectedId ?? null,
    transcript: input.transcript ?? null,
    recent_intents: input.recentIntents.slice(-5),
    catalog_names: input.catalogNames.slice(0, 50),
    entities: buildEntities(input.doc, crop),
    strokes: pre.shapes.map((shape) => ({
      id: shape.strokeId,
      kind: shape.kind,
      points: shape.simplified,
      crosses_walls: shape.crossesWalls.map((c) => c.wallId),
    })),
    crossings: pre.crossings,
  };

  const totals = { latencyMs: 0, costUsd: 0, inputTokens: 0, outputTokens: 0, attempts: 0 };
  let model = deps.models.interpret;

  const addUsage = (
    usage: { inputTokens: number; outputTokens: number },
    price: ModelPrice,
  ): void => {
    totals.inputTokens += usage.inputTokens;
    totals.outputTokens += usage.outputTokens;
    totals.costUsd += estimateUsd(price, usage);
  };

  const askModel = async (modelName: string, hint: string | undefined): Promise<unknown> => {
    // Precio obligatorio: sin precio no se llama al modelo (falla cerrado, no suma 0).
    const price = deps.prices[modelName];
    if (!price) {
      throw new AiError("PRICE_UNKNOWN", `El modelo ${modelName} no tiene precio registrado.`);
    }
    totals.attempts += 1;
    const purpose = hint ? "retry" : "interpret";
    const callStarted = clock();
    try {
      const response = await deps.ai.generateObject(
        {
          model: modelName,
          system: SYSTEM_PROMPT,
          prompt: buildUserPrompt(context, hint),
          image: input.image,
          schema: modelOutputJsonSchema(),
          toolName: TOOL_NAME,
          maxTokens: MAX_OUTPUT_TOKENS,
        },
        { ...meta, purpose },
      );
      addUsage(response.usage, price);
      return response.output;
    } catch (error) {
      // Una salida inválida también consume tokens: se suman al costo de la propuesta.
      if (error instanceof AiError && error.usage) addUsage(error.usage, price);
      throw error;
    } finally {
      totals.latencyMs += clock() - callStarted;
    }
  };

  // Paso 5: validación determinista con un reintento (modelo de reintento) si falla.
  let parsed: ModelOutput | null = null;
  let hint: string | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS && !parsed; attempt += 1) {
    model = attempt === 1 ? deps.models.interpret : deps.models.retry;
    let raw: unknown;
    try {
      raw = await askModel(model, hint);
    } catch (error) {
      // Sin tool_use se trata como salida inválida; el resto (clave, red, precio, libro) se propaga.
      if (error instanceof AiError && error.code === "BAD_OUTPUT") {
        hint = "la respuesta no trajo la herramienta propose_interpretation";
        continue;
      }
      throw error;
    }
    const shape = ModelOutput.safeParse(raw);
    if (!shape.success) {
      hint = `la salida no respeta el esquema (${shape.error.issues
        .slice(0, 3)
        .map((i) => i.path.join(".") || "raíz")
        .join(", ")})`;
      continue;
    }
    const check = checkOps(input.doc, shape.data.ops);
    if (!check.ok) {
      hint = `las operaciones no son válidas: ${check.message}`;
      continue;
    }
    parsed = shape.data;
  }

  const noteOp = buildNoteOp(input.strokes);
  const anchors = ENDPOINTS_OF(input.doc);

  /** Ajusta puntos, ejes y medidas. Sin fallback a ops crudas: o queda ajustado y válido, o es un error. */
  const prepare = (ops: Op[]): Prepared => {
    if (ops.length === 0) return { ok: true, ops };
    const { ops: adjusted, failures } = adjustOpsChecked(
      anchorWallsToStrokes(ops, pre.shapes),
      anchors,
    );
    const failure = failures[0];
    if (failure) return { ok: false, error: { code: failure.code, message: failure.message } };
    const check = checkOps(input.doc, adjusted);
    if (!check.ok) {
      return {
        ok: false,
        error: {
          code: "ADJUST_FAILED",
          message: `El ajuste geométrico no validó: ${check.message}`,
        },
      };
    }
    return { ok: true, ops: adjusted };
  };

  let status: InterpretResult["status"];
  let ops: Op[] = [];
  let question: Question | null = null;
  let reading: string | null = null;
  let confidence = 0;
  let warnings: string[] = [];
  let adjustError: AdjustError | null = null;

  if (!parsed) {
    // Dos intentos fallidos → pregunta, sin geometría.
    status = "question";
    question = {
      text: "No logré convertir este trazo en cambios válidos. ¿Qué querías hacer?",
      options: [
        { label: "Dejar como nota", ops: [noteOp] },
        { label: "Descartar", ops: [] },
      ],
    };
    ops = [noteOp];
  } else {
    confidence = parsed.confidence;
    reading = parsed.reading ?? null;
    const modelQuestion = parsed.question
      ? {
          text: parsed.question.text,
          options: parsed.question.options.flatMap((option) => {
            const prepared = prepare(option.ops);
            return prepared.ok ? [{ label: option.label, ops: prepared.ops }] : [];
          }),
        }
      : null;

    if (modelQuestion && modelQuestion.options.length >= 2) {
      status = "question";
      question = modelQuestion;
    } else if (parsed.ops.length === 0) {
      status = "note";
      ops = [noteOp];
    } else {
      const prepared = prepare(parsed.ops);
      if (!prepared.ok) {
        status = "note";
        ops = [noteOp];
        adjustError = prepared.error;
      } else if (confidence < CONFIDENCE_THRESHOLD) {
        status = "question";
        question = {
          text: "No estoy seguro de cómo leí este trazo. ¿Qué hago?",
          options: [
            { label: "Aplicar la propuesta", ops: prepared.ops },
            { label: "Dejar como nota", ops: [noteOp] },
          ],
        };
      } else {
        status = "proposal";
        ops = prepared.ops;
      }
    }
    if (status === "proposal" || status === "note") {
      const finalDoc = checkOps(input.doc, ops);
      if (finalDoc.ok) warnings = validate(finalDoc.doc).map((w) => w.message);
    }
  }

  const intentId = newId();
  const proposalId = newId();
  const createdAt = now().toISOString();
  const costUsd = Math.round(totals.costUsd * 1e6) / 1e6;
  const latencyMs = Math.round(clock() - started);
  await deps.store.saveIntent({
    id: intentId,
    orgId: meta.orgId,
    projectId: meta.projectId ?? "",
    strokes: input.strokes,
    transcript: input.transcript ?? null,
    selectedId: input.selectedId ?? null,
    createdAt,
  });
  await deps.store.saveProposal({
    id: proposalId,
    intentId,
    status,
    ops,
    question,
    reading,
    confidence,
    adjustError,
    model,
    attempts: totals.attempts,
    latencyMs,
    costUsd,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    createdAt,
  });

  return {
    intentId,
    proposalId,
    status,
    ops,
    question,
    reading,
    confidence,
    adjustError,
    shapes: pre.shapes.map((shape) => ({ strokeId: shape.strokeId, kind: shape.kind })),
    warnings,
    model: {
      name: model,
      attempts: totals.attempts,
      latencyMs,
      costUsd,
      inputTokens: totals.inputTokens,
      outputTokens: totals.outputTokens,
    },
  };
}
