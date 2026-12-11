import { AiError, type ImageInput, type ObjectRequest } from "@arquiagent/ai-adapter";
import type { Op } from "@arquiagent/ops-schema";
import {
  apply,
  checkMeasure,
  type Doc,
  docsEqual,
  emptyDoc,
  looseEnds,
  type MeasureCheck,
  validate,
} from "@arquiagent/plan-core";

import { buildRepairPrompt, buildSketchPrompt, type Exchange, SKETCH_SYSTEM } from "./prompt.ts";
import {
  type Measurement,
  type Question,
  SKETCH_REPLY_JSON_SCHEMA,
  type SketchReply,
  SketchReplySchema,
} from "./reply.ts";

export interface SketchAi {
  generateObject(request: ObjectRequest): Promise<{ output: unknown; model: string }>;
}

export interface ReadInput {
  doc: Doc | null;
  said: string;
  image?: ImageInput;
  lessons: readonly string[];
  history: readonly Exchange[];
}

export interface ReadOptions {
  ai: SketchAi;
  model: string;
  effort?: ObjectRequest["effort"];
  /** Vueltas de corrección después de la primera respuesta. */
  maxRepairs?: number;
  onStep?: (step: "reading" | "checking" | "repairing") => void;
}

export interface CheckedMeasurement extends Measurement {
  check: MeasureCheck;
}

export interface SketchResult {
  ops: Op[];
  doc: Doc;
  understood: string;
  measurements: CheckedMeasurement[];
  assumptions: string[];
  questions: Question[];
  lessons: string[];
  /** Avisos en palabras simples que salen del cálculo, no de la IA. */
  warnings: string[];
  model: string;
  repairs: number;
}

export class SketchError extends Error {
  readonly code: "AI_UNAVAILABLE" | "AI_LIMIT" | "AI_TIMEOUT" | "UNREADABLE";

  constructor(code: SketchError["code"], message: string) {
    super(message);
    this.name = "SketchError";
    this.code = code;
  }
}

interface Attempt {
  reply: SketchReply;
  doc: Doc;
  measurements: CheckedMeasurement[];
  problems: string[];
  model: string;
}

/**
 * Lee un croquis o una corrección. La IA propone; aquí se aplican las operaciones en una copia, se
 * comprueba cada medida y, si algo no cierra, se le devuelven los errores una vez. No guarda nada.
 */
export async function readSketch(input: ReadInput, options: ReadOptions): Promise<SketchResult> {
  const base = input.doc ?? emptyDoc();
  const prompt = buildSketchPrompt({
    doc: input.doc,
    said: input.said,
    hasImage: input.image !== undefined,
    lessons: input.lessons,
    history: input.history,
  });
  const maxRepairs = options.maxRepairs ?? 1;
  let best: Attempt | null = null;
  let nextPrompt = prompt;
  let repairs = 0;

  for (let round = 0; round <= maxRepairs; round += 1) {
    options.onStep?.(round === 0 ? "reading" : "repairing");
    let output: unknown;
    let model = options.model;
    try {
      const response = await options.ai.generateObject({
        model: options.model,
        system: SKETCH_SYSTEM,
        prompt: nextPrompt,
        ...(input.image ? { image: input.image } : {}),
        schema: SKETCH_REPLY_JSON_SCHEMA,
        toolName: "propose_plan",
        maxTokens: 16_000,
        ...(options.effort ? { effort: options.effort } : {}),
      });
      output = response.output;
      model = response.model;
    } catch (error) {
      // Una segunda vuelta que falla no bota la primera respuesta, si esa servía.
      if (best) break;
      if (error instanceof AiError && error.code === "BAD_OUTPUT" && round < maxRepairs) {
        nextPrompt = `${prompt}\n\nTu respuesta anterior no cumplía el formato pedido. Responde de nuevo siguiendo el esquema al pie de la letra.`;
        continue;
      }
      throw toSketchError(error);
    }
    options.onStep?.("checking");
    const attempt = check(base, output, model);
    if (attempt.kind === "ok") {
      if (best === null || attempt.value.problems.length < best.problems.length) {
        best = attempt.value;
      }
      if (attempt.value.problems.length === 0) break;
    }
    if (round === maxRepairs) break;
    repairs += 1;
    nextPrompt = buildRepairPrompt(
      prompt,
      output,
      attempt.kind === "ok" ? attempt.value.problems : attempt.problems,
    );
  }

  if (best === null) {
    throw new SketchError(
      "UNREADABLE",
      "No logré armar un plano que cierre con ese croquis. Pruebe con una foto más derecha y con más luz, o explíquelo con un poco más de detalle.",
    );
  }
  return {
    ops: best.reply.ops,
    doc: best.doc,
    understood: best.reply.understood,
    measurements: best.measurements,
    assumptions: best.reply.assumptions,
    questions: best.reply.questions,
    lessons: best.reply.lessons,
    warnings: warningsFor(best),
    model: best.model,
    repairs,
  };
}

type CheckResult = { kind: "ok"; value: Attempt } | { kind: "invalid"; problems: string[] };

function check(base: Doc, output: unknown, model: string): CheckResult {
  const parsed = SketchReplySchema.safeParse(output);
  if (!parsed.success) {
    return {
      kind: "invalid",
      problems: parsed.error.issues
        .slice(0, 12)
        .map((issue) => `${issue.path.join(".") || "respuesta"}: ${issue.message}`),
    };
  }
  const reply = parsed.data;
  const applied = apply(base, reply.ops);
  if (!applied.ok) {
    const index = applied.error.opIndex;
    const where =
      index === undefined ? "" : `Operación ${index} (${JSON.stringify(reply.ops[index])}): `;
    return { kind: "invalid", problems: [`${where}${applied.error.message}`] };
  }
  const doc = applied.value;
  const measurements = reply.measurements.map((measurement) => ({
    ...measurement,
    check:
      measurement.mm === null
        ? ({ status: "unchecked" } as const)
        : checkMeasure(doc, measurement.target, measurement.mm, base),
  }));

  const problems: string[] = [];
  for (const item of measurements) {
    if (item.fits && item.check.status === "mismatch") {
      problems.push(
        `La medida "${item.text}" (${item.what}, ${JSON.stringify(item.target)}) debe dar ${item.mm} mm y en tu plano da ${Math.round(item.check.actual)} mm.`,
      );
    }
  }
  for (const loose of looseEnds(doc)) {
    problems.push(
      `La punta ${loose.end} del muro ${loose.wall_id} queda a ${Math.round(loose.gap)} mm del eje del muro ${loose.near_wall_id} sin tocarlo: la esquina queda abierta.`,
    );
  }
  for (const warning of validate(doc, { minAisleMm: 1 })) {
    if (warning.code === "EQUIPMENT_WALL_CLASH" || warning.code === "EQUIPMENT_OVERLAP") {
      problems.push(warning.message);
    }
  }
  if (Object.keys(doc.walls).length === 0 && reply.questions.length === 0) {
    problems.push("El plano quedó sin ningún muro y no hay ninguna pregunta.");
  }
  return { kind: "ok", value: { reply, doc, measurements, problems, model } };
}

/** Lo que no se pudo corregir se dice; nunca se esconde. */
function warningsFor(attempt: Attempt): string[] {
  const warnings: string[] = [];
  for (const item of attempt.measurements) {
    if (item.mm === null) {
      warnings.push(`No pude leer un número: ${item.what}.`);
    } else if (item.check.status === "mismatch") {
      warnings.push(
        `La medida «${item.text}» (${item.what}) no calza: en el plano da ${metres(item.check.actual)}.`,
      );
    } else if (!item.sure) {
      warnings.push(`Revise «${item.text}» (${item.what}): la letra me dejó dudas.`);
    }
  }
  if (looseEnds(attempt.doc).length > 0) {
    warnings.push("Hay una esquina que no quedó bien cerrada.");
  }
  if (
    validate(attempt.doc, { minAisleMm: 1 }).some(
      (warning) => warning.code === "DOOR_BLOCKED_BY_EQUIPMENT",
    )
  ) {
    warnings.push("Hay un equipo tapando una puerta.");
  }
  return warnings;
}

export function metres(mm: number): string {
  return `${(mm / 1000).toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} m`;
}

/** ¿La respuesta cambia el plano? Una respuesta que solo pregunta o comenta no crea propuesta. */
export function changesPlan(base: Doc | null, result: SketchResult): boolean {
  return !docsEqual(base ?? emptyDoc(), result.doc);
}

function toSketchError(error: unknown): SketchError {
  if (error instanceof AiError) {
    if (error.code === "USAGE_LIMIT") {
      return new SketchError(
        "AI_LIMIT",
        "La cuenta de Claude llegó a su límite de uso. Espere un rato y vuelva a enviarlo.",
      );
    }
    if (error.code === "NOT_CONFIGURED") {
      return new SketchError("AI_UNAVAILABLE", error.message);
    }
    if (error.code === "UPSTREAM" && /tiempo máximo/.test(error.message)) {
      return new SketchError(
        "AI_TIMEOUT",
        "La lectura demoró demasiado. Vuelva a enviarlo; si se repite, pruebe con una foto más simple.",
      );
    }
    if (error.code === "BAD_OUTPUT") {
      return new SketchError(
        "UNREADABLE",
        "No logré entender ese croquis. Pruebe con una foto más derecha y con más luz.",
      );
    }
  }
  return new SketchError("AI_UNAVAILABLE", "No pude conectarme con la IA. Vuelva a intentarlo.");
}
