import { AiError, type ImageInput, type ObjectRequest } from "@arquiagent/ai-adapter";
import type { Op } from "@arquiagent/ops-schema";
import {
  alteredProduct,
  apply,
  canonicalJson,
  checkMeasure,
  type Doc,
  docsEqual,
  emptyDoc,
  looseEnds,
  type MeasureCheck,
  validate,
  wrongDimensions,
  sweeps,
} from "@arquiagent/plan-core";

import { systemFor } from "../understand/guides.ts";
import {
  buildRepairPrompt,
  buildSketchPrompt,
  type Exchange,
  hasPlan,
  SKETCH_SYSTEM,
} from "./prompt.ts";
import {
  type Measurement,
  type Question,
  SKETCH_REPLY_JSON_SCHEMA,
  type SketchReply,
  SketchReplySchema,
} from "./reply.ts";
import { compareLooks, lookAgain, type SecondLook, type SecondLookOptions } from "./second-look.ts";
import { doubtNotice, metres, short, spoken, swingQuestion, wallPlace } from "./words.ts";

export { metres };

export interface SketchAi {
  generateObject(request: ObjectRequest): Promise<{ output: unknown; model: string }>;
}

export interface ReadInput {
  doc: Doc | null;
  said: string;
  /** Ids de lo que tiene elegido en la pantalla. */
  about?: readonly string[];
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
  /** Segunda mirada a los números, a la vez que la lectura. Nunca se la espera. */
  check?: SecondLookOptions;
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
  /** Para la IA: lo que tiene que corregir. */
  problems: string[];
  /** Para la persona: lo que el cálculo encontró en el dibujo, si no estaba ya antes. */
  notices: string[];
  /** Números tachados: no se usan ni se comprueban, solo se cuentan. */
  crossed: string[];
  /** Lo que falta para dibujar bien y la IA no preguntó. */
  doubts: Question[];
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
    about: input.about ?? [],
    hasImage: input.image !== undefined,
    lessons: input.lessons,
    history: input.history,
  });
  const maxRepairs = options.maxRepairs ?? 1;
  let best: Attempt | null = null;
  const system = await systemFor("sketch", SKETCH_SYSTEM, {
    said: input.said,
    photo: input.image !== undefined,
  });
  let nextPrompt = prompt;
  let repairs = 0;
  const { image } = input;
  // En una corrección la lista trae solo los números que dijo ahora: no hay qué comparar.
  const check =
    image && options.check && !(input.doc && hasPlan(input.doc))
      ? { image, options: options.check }
      : null;
  let look: { value?: SecondLook } | null = null;

  for (let round = 0; round <= maxRepairs; round += 1) {
    options.onStep?.(round === 0 ? "reading" : "repairing");
    let output: unknown;
    let model = options.model;
    try {
      const answer = options.ai.generateObject({
        model: options.model,
        system,
        prompt: nextPrompt,
        ...(input.image ? { image: input.image } : {}),
        schema: SKETCH_REPLY_JSON_SCHEMA,
        toolName: "propose_plan",
        maxTokens: 16_000,
        ...(options.effort ? { effort: options.effort } : {}),
      });
      // Sale después: si queda un solo turno o poco presupuesto, son de la lectura.
      if (check) look ??= startLook(check.image, check.options);
      const response = await answer;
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
    const attempt = checkReply(base, output, model);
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
  const result: SketchResult = {
    ops: best.reply.ops,
    doc: best.doc,
    understood: best.reply.understood,
    measurements: best.measurements,
    assumptions: [...best.reply.assumptions, ...crossedNotes(best)],
    questions: [...best.reply.questions, ...best.doubts],
    lessons: best.reply.lessons,
    warnings: warningsFor(best),
    model: best.model,
    repairs,
  };
  if (look && !look.value) console.error(JSON.stringify({ event: "second_look_missing" }));
  return look?.value ? compareLooks(result, look.value, input.said) : result;
}

/** Deja la segunda mirada andando. Si falla o no alcanza a llegar, la lectura sigue igual. */
function startLook(image: ImageInput, options: SecondLookOptions): { value?: SecondLook } {
  const look: { value?: SecondLook } = {};
  lookAgain(image, options).then(
    (value) => {
      look.value = value;
    },
    (error: unknown) => {
      const code = error instanceof AiError ? error.code : "UNEXPECTED";
      console.error(JSON.stringify({ event: "second_look_failed", code }));
    },
  );
  return look;
}

type CheckResult = { kind: "ok"; value: Attempt } | { kind: "invalid"; problems: string[] };

function checkReply(base: Doc, output: unknown, model: string): CheckResult {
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
  const altered = alteredProduct(base, doc);
  if (altered !== null) return { kind: "invalid", problems: [altered] };
  const standing = reply.measurements.filter((measurement) => measurement.crossed !== true);
  const measurements = standing.map((measurement) => ({
    ...measurement,
    check:
      measurement.mm === null
        ? ({ status: "unchecked" } as const)
        : checkMeasure(doc, measurement.target, measurement.mm, base),
  }));

  const problems: string[] = [];
  for (const item of measurements) {
    const lookalikes = lookalikesFor(item, measurements);
    if (lookalikes) {
      problems.push(
        `La medida "${item.text}" (${item.what}) no calza, pero cerraría si ${lookalikes}. Vuelve a mirar esos números en la foto. Si alguno estaba mal leído, corrígelo con sure=false. Si no, pregúntalo y ofrece esa lectura entre las opciones.`,
      );
      continue;
    }
    if (!item.fits) continue;
    const what = `La medida "${item.text}" (${item.what}, ${JSON.stringify(item.target)})`;
    if (item.check.status === "mismatch") {
      problems.push(
        `${what} debe dar ${item.mm} mm y en tu plano da ${Math.round(item.check.actual)} mm.`,
      );
    } else if (
      item.check.status === "unchecked" &&
      item.mm !== null &&
      item.target.kind !== "other"
    ) {
      problems.push(
        `${what} no se puede comprobar: en tu plano no existe eso que mide, o el recinto no queda cerrado.`,
      );
    }
  }
  const stray = measurements.filter(
    (item) =>
      item.target.kind === "other" &&
      item.mm !== null &&
      !UPRIGHT.test(`${item.text} ${item.what}`),
  );
  if (stray.length >= 2) {
    problems.push(
      `Hay varios números que no miden nada de tu plano: ${stray.map((item) => `"${item.text}" (${item.what})`).join(", ")}. Casi siempre es una ventana, una puerta o un paso que falta dibujar en ese muro. Vuelve a mirarlo en la foto: si está, agrégalo y di qué mide cada número. Si de verdad no hay nada, déjalo igual.`,
    );
  }
  // Lo que ya venía igual en el plano anterior se avisó en su momento y la persona lo dejó.
  const known = new Set(flawsOf(base).map((flaw) => flaw.key));
  const flaws = flawsOf(doc).filter((flaw) => !known.has(flaw.key));
  problems.push(...flaws.flatMap((flaw) => flaw.problem ?? []));
  if (Object.keys(doc.walls).length === 0 && reply.questions.length === 0) {
    problems.push("El plano quedó sin ningún muro y no hay ninguna pregunta.");
  }
  const notices = flaws.map((flaw) => flaw.notice);
  const crossed = reply.measurements.filter((item) => item.crossed).map((item) => item.text);
  const doubts = doorDoubts(base, doc, reply.questions);
  return {
    kind: "ok",
    value: { reply, doc, measurements, problems, notices, crossed, doubts, model },
  };
}

/**
 * Una puerta sin sentido se dibuja igual con una hoja, y parece leída del croquis. Si la IA no
 * preguntó, pregunta el código.
 */
function doorDoubts(base: Doc, doc: Doc, asked: readonly Question[]): Question[] {
  if (asked.some((question) => /\b(abr[ea]n?|bisagras?)\b/i.test(spoken(question)))) return [];
  const doors = Object.values(doc.openings).filter(
    (opening) =>
      opening.type === "door" &&
      opening.swing === undefined &&
      // Una corredera, un vaivén o una cortina de lamas no abren hacia un solo lado.
      sweeps(opening) &&
      opening.leaf !== "swing" &&
      !(base.openings[opening.id]?.type === "door" && !base.openings[opening.id]?.swing),
  );
  const [first] = doors;
  if (first === undefined) return [];
  const names = doors.map((door) => `la de ${short(door.width)} ${wallPlace(doc, door.wall_id)}`);
  if (doors.length > 1) {
    const list = `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
    return [{ text: `¿Hacia dónde abren estas puertas: ${list}?`.slice(0, 300), options: [] }];
  }
  return [swingQuestion(doc, first)];
}

/** Un número que se dejó de lado se dice, por si no estaba tachado de verdad. */
function crossedNotes({ crossed, reply }: Attempt): string[] {
  return [...new Set(crossed)]
    .filter(
      (text) => !reply.assumptions.some((said) => /tachad/i.test(said) && said.includes(text)),
    )
    .map((text) => `No usé «${text}»: está tachado.`);
}

/** Una altura no se ve en planta: que no mida nada del plano es normal. */
const UPRIGHT = /\balt(o|a|ura)s?\b|\bcielo\b|\bbaja\b|\bantepecho\b|\bh\s*=/i;

interface Flaw {
  /** Dice también cómo está cada pieza: si la corrección movió una, el defecto se mira de nuevo. */
  key: string;
  /** null: puede ser así en el croquis; se avisa, pero no se le pide a la IA que lo cambie. */
  problem: string | null;
  notice: string;
}

/** Defectos del dibujo que se encuentran con cálculo. */
function flawsOf(doc: Doc): Flaw[] {
  const flaws: Flaw[] = looseEnds(doc).map((loose) => ({
    key: `corner ${loose.end} ${placement(doc, [loose.wall_id, loose.near_wall_id])}`,
    problem: `La punta ${loose.end} del muro ${loose.wall_id} queda a ${Math.round(loose.gap)} mm del eje del muro ${loose.near_wall_id} sin tocarlo: la esquina queda abierta.`,
    notice: "Hay una esquina que no quedó bien cerrada.",
  }));
  for (const warning of validate(doc, { minAisleMm: 1 })) {
    const names = warning.ids.flatMap((id) => {
      const item = doc.equipment[id];
      return item ? [`«${item.label}»`] : [];
    });
    const flaw = {
      key: `${warning.code} ${placement(doc, warning.ids)}`,
      problem: warning.message,
    };
    if (warning.code === "EQUIPMENT_WALL_CLASH") {
      flaws.push({ ...flaw, notice: `${names[0]} queda metido en un muro.` });
    } else if (warning.code === "EQUIPMENT_OVERLAP") {
      flaws.push({ ...flaw, notice: `${names.join(" y ")} quedan uno encima del otro.` });
    } else if (warning.code === "DOOR_BLOCKED_BY_EQUIPMENT") {
      flaws.push({ ...flaw, problem: null, notice: `${names[0]} tapa una puerta.` });
    }
  }
  for (const wrong of wrongDimensions(doc)) {
    flaws.push({
      key: `dimension ${wrong.id} ${wrong.written} ${Math.round(wrong.actual)}`,
      problem: `La cota "${wrong.id}" dice ${wrong.written} mm y en tu plano mide ${Math.round(wrong.actual)} mm. No uses value_override: el número lo pone el cálculo.`,
      notice: `Hay una cota que dice ${metres(wrong.written)} y en el plano mide ${metres(wrong.actual)}.`,
    });
  }
  return flaws;
}

/** Dónde está y cuánto mide cada pieza. Ni el nombre ni el id cuentan: cambiarlos no mueve nada. */
function placement(doc: Doc, ids: readonly string[]): string {
  return ids
    .map((id) => {
      const wall = doc.walls[id];
      const opening = doc.openings[id];
      const equipment = doc.equipment[id];
      return canonicalJson([
        wall && [wall.a, wall.b, wall.thickness],
        opening && [opening.wall_id, opening.offset, opening.width],
        equipment && [equipment.position, equipment.rotation, equipment.footprint],
      ]);
    })
    .sort()
    .join(" ");
}

/** Cifras que se confunden en letra de mano. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  "1": "7",
  "7": "1",
  "4": "9",
  "9": "4",
  "3": "8",
  "8": "3",
  "0": "6",
  "6": "0",
};
const LOOKALIKE_SLACK_MM = 6;

/**
 * Una suma que no cierra por la diferencia justa entre dos cifras parecidas casi siempre es un número
 * mal leído, no un croquis contradictorio. Devuelve cuáles y qué dirían.
 */
function lookalikesFor(
  wrong: CheckedMeasurement,
  all: readonly CheckedMeasurement[],
): string | undefined {
  if (wrong.mm === null || wrong.check.status !== "mismatch") return undefined;
  const off = Math.abs(wrong.check.actual - wrong.mm);
  const found = new Set<string>();
  for (const item of all) {
    const value = Number(item.text.replace(",", "."));
    if (item.mm === null || !(value > 0)) continue;
    for (const [index, digit] of [...item.text].entries()) {
      const other = LOOKALIKES[digit];
      if (other === undefined) continue;
      const maybe = item.text.slice(0, index) + other + item.text.slice(index + 1);
      const change = Math.abs(Number(maybe.replace(",", ".")) - value) * (item.mm / value);
      if (Math.abs(change - off) <= LOOKALIKE_SLACK_MM) {
        found.add(`«${item.text}» fuera «${maybe}»`);
      }
    }
  }
  return found.size > 0 ? [...found].slice(0, 3).join(" o ") : undefined;
}

/** Lo que no se pudo corregir se dice; nunca se esconde. */
function warningsFor(attempt: Attempt): string[] {
  const warnings: string[] = [];
  const unverified: string[] = [];
  const asks = (text: string): boolean =>
    attempt.reply.questions.some((question) => spoken(question).includes(text));
  for (const item of attempt.measurements) {
    if (item.mm === null) {
      warnings.push(`No pude leer un número: ${item.what}.`);
    } else if (item.check.status === "mismatch") {
      const lookalikes = lookalikesFor(item, attempt.measurements);
      warnings.push(
        `La medida «${item.text}» (${item.what}) no calza: en el plano da ${metres(item.check.actual)}.${lookalikes ? ` Calzaría si ${lookalikes}.` : ""}`,
      );
    } else if (!item.fits && !asks(item.text)) {
      warnings.push(
        `La medida «${item.text}» (${item.what}) no calza con las demás: revise cuál vale.`,
      );
    } else if (!item.sure) {
      warnings.push(doubtNotice(item));
    } else if (item.check.status === "unchecked") {
      unverified.push(`«${item.text}» (${item.what})`);
    }
  }
  if (unverified.length > 0) {
    warnings.push(`No pude comprobar en el plano: ${unverified.join(", ")}.`);
  }
  return [...new Set([...warnings, ...attempt.notices])];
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
