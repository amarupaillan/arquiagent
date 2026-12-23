import { AiError } from "@arquiagent/ai-adapter";
import { groupOf, type PartChange, type PartShape } from "@arquiagent/ops-schema";
import type { Command, CommandOption, PlanDoc } from "@arquiagent/plan-contract";

import { DailyLimitError } from "../costs/shared.ts";
import type { Talk, Turn } from "./component-talk.ts";
import {
  buildComponentPrompt,
  buildComponentRetry,
  COMPONENT_JSON_SCHEMA,
  COMPONENT_SYSTEM,
  type ComponentEdit,
  ComponentReply,
  type DrawnPart,
  pieceOf,
} from "./component-prompt.ts";
import type { InterpretDeps, Spent } from "./interpret.ts";
import { labelOf } from "./labels.ts";
import { plain, type Quantity, readingsMm, tokenize } from "./quantities.ts";
import type { View } from "./types.ts";

type SetComponent = Extract<Command, { verb: "set_component" }>;

export interface ComponentInput {
  said: string;
  doc: PlanDoc;
  base?: PlanDoc | undefined;
  view: View;
  talk: Talk;
  recent?: readonly Turn[] | undefined;
  asked?: string | undefined;
  lessons: readonly string[];
}

/** Lo que sabe quien dibuja. Se inyecta: aquí no se calcula geometría. */
export interface Drawing {
  parts: (doc: PlanDoc, id: string) => readonly DrawnPart[];
  /** Lo que se dibuja parecido y no igual, con palabras para la persona. */
  notes: (doc: PlanDoc, id: string) => readonly string[];
}

export interface ComponentDeps extends Pick<InterpretDeps, "ai" | "model" | "clock"> {
  /** Con quién se reintenta si la primera respuesta no sirve. Sin esto, el mismo. */
  second?: string | undefined;
  drawing: Drawing;
  /** El plano con esa orden hecha. null: no se puede. */
  preview: (command: SetComponent) => PlanDoc | null;
}

export type ComponentReading =
  | { kind: "command"; command: SetComponent }
  | { kind: "question"; text: string; options: CommandOption[] }
  /** `final`: ya se intentó todo; no sirve pasársela al lector del croquis. */
  | { kind: "cannot"; message: string; final: true }
  /** No era cambiar una pieza: que la frase siga su camino. */
  | { kind: "other" };

const ATTEMPTS = 3;
const MAX_TOKENS = 2500;
const MIN_CONFIDENCE = 0.5;

/**
 * Convierte una frase libre en un cambio de las partes de una pieza. Lo que responde la IA se compara
 * con la pieza y con la frase: que las partes existan y que nada de lo que pidió se pierda callado. Si
 * no calza, se le devuelve el error y contesta de nuevo.
 */
export async function interpretComponent(
  input: ComponentInput,
  deps: ComponentDeps,
): Promise<ComponentReading & { spent: Spent }> {
  const clock = deps.clock ?? (() => performance.now());
  const started = clock();
  const spent: Spent = { model: deps.model, calls: 0, input_tokens: 0, output_tokens: 0, ms: 0 };
  const finish = (reading: ComponentReading): ComponentReading & { spent: Spent } => ({
    ...reading,
    spent: { ...spent, ms: Math.round(clock() - started) },
  });
  const prompt = buildComponentPrompt({ ...input, ids: input.talk.ids, parts: deps.drawing.parts });
  let next = prompt;
  let answered = false;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    spent.calls += 1;
    let output: unknown;
    try {
      const response = await deps.ai.generateObject({
        model: attempt === 1 ? deps.model : (deps.second ?? deps.model),
        system: COMPONENT_SYSTEM,
        prompt: next,
        schema: COMPONENT_JSON_SCHEMA,
        toolName: "change_piece",
        maxTokens: MAX_TOKENS,
        effort: "low",
      });
      spent.model = response.model;
      spent.input_tokens += response.usage.inputTokens;
      spent.output_tokens += response.usage.outputTokens;
      output = response.output;
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      if (error.code === "COST_LEDGER_FAILED" || error instanceof DailyLimitError) throw error;
      spent.input_tokens += error.usage?.inputTokens ?? 0;
      spent.output_tokens += error.usage?.outputTokens ?? 0;
      if (error.code !== "BAD_OUTPUT") break;
      answered = true;
      next = buildComponentRetry(prompt, null, ["No cumplía el formato pedido."]);
      continue;
    }
    answered = true;
    const read = readReply(output, input, deps);
    if ("reading" in read) return finish(read.reading);
    next = buildComponentRetry(prompt, output, read.problems);
  }
  return finish({
    kind: "cannot",
    final: true,
    message: answered
      ? "No logré armar ese cambio completo, así que no cambié nada. Dígamelo de otra forma, o una parte a la vez."
      : "No pude leer ese cambio ahora y no cambié nada. Pruebe de nuevo en un momento.",
  });
}

type Read = { reading: ComponentReading } | { problems: string[] };

function readReply(output: unknown, input: ComponentInput, deps: ComponentDeps): Read {
  const parsed = ComponentReply.safeParse(output);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { problems: [`${issue?.path.join(".") ?? ""}: ${issue?.message ?? "forma inválida"}`] };
  }
  const { edit, question, explain, other, confidence } = parsed.data;
  if (edit && question) return { problems: ["Pusiste edit y question a la vez: elige uno."] };
  if (question) return readQuestion(question, input, deps);
  if (!edit && explain !== null) {
    return { reading: { kind: "cannot", message: explain, final: true } };
  }
  if (!edit) {
    return other === null
      ? { problems: ["No pusiste edit, question, explain ni other."] }
      : { reading: { kind: "other" } };
  }
  const problems = problemsOf(edit, input, deps);
  if (problems.length > 0) return { problems };
  if (confidence < MIN_CONFIDENCE) {
    return { problems: ["No estás seguro: pregunta con dos o más opciones completas."] };
  }
  const which = whichPiece(edit, input);
  if (which) return { reading: which };
  const command = withNotes(heardOnly(commandOf(edit), input), input.doc, deps);
  return command ? { reading: { kind: "command", command } } : { problems: [NOTHING] };
}
const MOST_NOTES = 6;
/** Lo que no cabe también se cuenta. */
const fewer = (notes: string[]): string[] =>
  notes.length <= MOST_NOTES
    ? notes
    : [...notes.slice(0, MOST_NOTES - 1), `otras ${notes.length - MOST_NOTES + 1} cosas`];
const NOTHING = "Ese cambio deja la pieza igual, o no cabe. Revisa la parte y los valores.";

/** Cada opción se puede tocar sin volver a la IA: tiene que ser un cambio completo que resulte. */
function readQuestion(
  question: NonNullable<ComponentReply["question"]>,
  input: ComponentInput,
  deps: ComponentDeps,
): Read {
  const options = new Map<string, CommandOption>();
  for (const edit of question.options) {
    // Lo que se pregunta es justo lo que la frase no dice: los números no se le exigen.
    if (shapeProblems(edit, input, deps).length > 0) continue;
    const command = withNotes(heardOnly(commandOf(edit), input), input.doc, deps);
    if (!command) continue;
    const label = labelOf(command, input.doc, input.view);
    options.set(label, { label, command });
  }
  return options.size > 1
    ? { reading: { kind: "question", text: question.text, options: [...options.values()] } }
    : {
        problems: [
          "Una pregunta necesita al menos dos opciones distintas, cada una con su edit completo. Si no las hay, haz lo más probable.",
        ],
      };
}

/** Dos repisas iguales y ninguna elegida: se pregunta cuál, con el mismo cambio en cada una. */
function whichPiece(edit: ComponentEdit, input: ComponentInput): ComponentReading | null {
  const { talk, doc, view } = input;
  const label = pieceOf(doc, edit.id)?.label;
  const same = talk.ids.filter((id) => pieceOf(doc, id)?.label === label);
  if (!talk.told || same.length < 2) return null;
  const options = same.slice(0, 4).map((id) => {
    const command = heardOnly(commandOf({ ...edit, id }), input);
    return { label: labelOf(command, doc, view), command };
  });
  return { kind: "question", text: "Hay más de una. ¿En cuál lo hago?", options };
}

const commandOf = ({ size, ...edit }: ComponentEdit): SetComponent => ({
  verb: "set_component",
  ...edit,
  ...(size && Object.keys(size).length > 0 ? { size } : {}),
});

const POINT = /^(?:drain|vent)(?:_\d+)?$/;

/**
 * Un desagüe o una ventilación es un dato de obra: de sus medidas queda solo lo que dijo la persona. Lo
 * que puso la IA para completar la forma se saca, y el que resuelve lo deja como supuesto.
 */
function heardOnly(
  command: SetComponent,
  { said, asked, recent = [] }: ComponentInput,
): SetComponent {
  const words = [said, asked ?? "", ...recent.map((turn) => turn.said)].join(" . ");
  const heard = quantities(words).flatMap((q) => (q.unit === "deg" ? [] : readingsMm(q)));
  const told = (mm: number | undefined): boolean =>
    mm !== undefined && heard.some((way) => Math.abs(way - mm) < 1);
  const middle = /\b(?:centro|centrad[oa]|medio|mitad)\b/.test(plain(words));
  const span = ({ at, gap, size }: PartShape["x"]): PartShape["x"] => ({
    at: at === "center" && !middle ? "start" : at,
    ...(told(gap) ? { gap } : {}),
    ...(told(size) ? { size } : {}),
  });
  return {
    ...command,
    changes: command.changes.map((change) => {
      if (!POINT.test(change.part) || !change.shape) return change;
      const { approx: _guess, shape, ...rest } = change;
      return { ...rest, shape: { ...shape, x: span(shape.x), z: span(shape.z) } };
    }),
  };
}

/** Suma a la orden lo que el dibujo no puede mostrar tal cual. null: no cambia nada, o no se puede. */
function withNotes(command: SetComponent, doc: PlanDoc, deps: ComponentDeps): SetComponent | null {
  const after = deps.preview(command);
  if (!after) {
    // Si solo es un punto y no cabe, quien resuelve dice por qué: insistir con la IA no lo arregla.
    const { changes, material, size, label } = command;
    const only = changes.length > 0 && changes.every(({ part }) => POINT.test(part));
    return only && material === undefined && !size && !label ? command : null;
  }
  const known = new Set(deps.drawing.notes(doc, command.id));
  const fresh = deps.drawing.notes(after, command.id).filter((note) => !known.has(note));
  if (fresh.length === 0) return command;
  const missing = [...(command.missing ?? []), ...fresh.map((note) => note.replace(/\.$/, ""))];
  return { ...command, missing: fewer([...new Set(missing)]) };
}

function problemsOf(edit: ComponentEdit, input: ComponentInput, deps: ComponentDeps): string[] {
  const shape = shapeProblems(edit, input, deps);
  return shape.length > 0 ? shape : numberProblems(edit, input, deps);
}

function shapeProblems(
  edit: ComponentEdit,
  { doc, talk }: Pick<ComponentInput, "doc" | "talk">,
  { drawing }: Pick<ComponentDeps, "drawing">,
): string[] {
  if (!talk.ids.includes(edit.id)) {
    return [
      `"${edit.id}" no es una de las piezas: usa ${talk.ids.map((id) => `"${id}"`).join(" o ")}.`,
    ];
  }
  const { changes } = edit;
  const empty =
    changes.length === 0 && edit.material === undefined && !edit.size && edit.label === undefined;
  if (empty && !edit.missing?.length) return ["El edit no cambia nada."];
  const drawn = drawing.parts(doc, edit.id);
  const byId = new Map(drawn.map((part) => [part.id, part]));
  const groups = new Set(drawn.map((part) => part.group));
  const stored = pieceOf(doc, edit.id)?.component?.parts ?? {};
  const counts = new Map(
    changes.flatMap(({ part, count }) => (typeof count === "number" ? [[part, count]] : [])) as [
      string,
      number,
    ][],
  );
  return changes.flatMap((change) => {
    const { part } = change;
    const group = groupOf(part);
    if (Object.keys(change).length < 2) return [`"${part}" no dice qué cambia.`];
    if (typeof change.count === "number" && part !== group) {
      return [`count va en el grupo "${group}", no en "${part}".`];
    }
    if (change.shape || Object.hasOwn(stored, part) || POINT.test(part)) return [];
    const count = counts.get(group);
    if (count !== undefined && part !== group && groups.has(group)) {
      const n = Number(part.slice(group.length + 1));
      return n >= 1 && n <= count ? [] : [`"${part}" no existe: van a quedar ${count}.`];
    }
    if (!groups.has(part) && !byId.has(part)) {
      return [
        `La pieza no tiene "${part}". Tiene: ${[...groups].join(", ")}. Para agregar algo que no trae usa shape.`,
      ];
    }
    return [];
  });
}

/** Ordinales y artículos no son cantidades: "una", "uno". */
const COUNTED_FROM = 2;

/** Cada número que dijo está en el cambio, ya era así, o se dice que no se pudo. */
function numberProblems(edit: ComponentEdit, input: ComponentInput, deps: ComponentDeps): string[] {
  const { said, doc, recent = [], asked } = input;
  const spoken = quantities(said).filter(
    ({ value, unit }) => unit !== null || value >= COUNTED_FROM,
  );
  const inEdit = numbersIn(edit);
  const drawn = deps.drawing.parts(doc, edit.id).filter((part) => !part.hidden);
  const piece = pieceOf(doc, edit.id);
  const groupSizes = [...new Set(drawn.map((part) => part.group))].map(
    (group) => drawn.filter((part) => part.group === group).length,
  );
  const now = [
    ...numbersIn(piece),
    ...drawn.flatMap(({ w, d, h, z }) => [w, d, h, z]),
    ...groupSizes,
  ];
  // "Ya mide eso" vale para lo que se está cambiando: que una pata mida 20 no explica "cada 20".
  const touched = new Set(edit.changes.map(({ part }) => groupOf(part)));
  const same = [
    ...numbersIn(piece),
    ...drawn.filter(({ group }) => touched.has(group)).flatMap(({ w, d, h, z }) => [w, d, h, z]),
    ...groupSizes,
  ];
  const told = plain((edit.missing ?? []).join(" "));
  const missed = quantities(told).map(({ value }) => value);
  const close = (values: readonly number[], wanted: number): boolean =>
    values.some((value) => Math.abs(value - wanted) < 1);
  const named = edit.changes.map(({ part }) => part);
  const lost = spoken.filter((quantity) => {
    if (missed.includes(quantity.value)) return false;
    const ways = [quantity.value, ...(quantity.unit === "deg" ? [] : readingsMm(quantity))];
    // "Diez más ancha", "dos repisas más": está si el resultado es lo de ahora más o menos eso.
    const moved = ways.some((way) =>
      now.some((at) => close(inEdit, at + way) || close(inEdit, at - way)),
    );
    const listed =
      Number.isInteger(quantity.value) &&
      quantity.unit === null &&
      named.filter((part) => part !== groupOf(part)).length === quantity.value;
    return !(ways.some((way) => close(inEdit, way) || close(same, way)) || moved || listed);
  });
  if (lost.length > 0) {
    return [
      `Él dijo ${lost.map(({ value, unit }) => `${value}${unit ? ` ${unit}` : ""}`).join(" y ")} y no está en tu respuesta. Ponlo donde va, o di en missing que no se puede.`,
    ];
  }

  // Lo que no dijo no se inventa. Una parte agregada sí necesita medidas: se dibuja con lo normal.
  const heard = quantities(
    [said, asked ?? "", ...recent.flatMap((t) => [t.said, t.answer])].join(" . "),
  );
  const known = [
    ...now,
    ...heard.flatMap((q) => [q.value, ...(q.unit === "deg" ? [] : readingsMm(q))]),
  ];
  const free =
    /\b(?:doble|mitad|triple|poc[oa]|poquito|mas|menos|media|igual|tercio|cuarto)\b/.test(
      plain(said),
    );
  if (free) return [];
  const invented = [
    ...Object.entries(edit.size ?? {}).map(([field, value]) => [`size.${field}`, value] as const),
    ...edit.changes
      .filter((change) => !change.shape)
      .flatMap((change) => [
        ...(typeof change.count === "number"
          ? [[`${change.part}.count`, change.count] as const]
          : []),
        ...(change.surface?.pitch
          ? [[`${change.part}.surface.pitch`, change.surface.pitch] as const]
          : []),
        ...(change.surface?.bar
          ? [[`${change.part}.surface.bar`, change.surface.bar] as const]
          : []),
        ...sizesOf(change),
      ]),
  ].filter(
    ([, value]) =>
      value > 1 &&
      !close(known, value) &&
      !heard.some((q) =>
        [q.value, ...(q.unit === "deg" ? [] : readingsMm(q))].some(
          (way) => close(now, value - way) || close(now, value + way),
        ),
      ),
  );
  return invented.map(
    ([field, value]) =>
      `Pusiste ${field} = ${value} y él no dijo eso. Sácalo, o pregunta si hace falta saberlo.`,
  );
}

const sizesOf = ({ part, size }: PartChange): (readonly [string, number])[] =>
  Object.entries(size ?? {}).map(([field, value]) => [`${part}.size.${field}`, value as number]);

const quantities = (text: string): Quantity[] =>
  tokenize(text).filter((token) => token.kind === "quantity");

/** Todos los números de un dato, y los que llevan los nombres de sus partes ("shelf_2"). */
function numbersIn(value: unknown): number[] {
  if (typeof value === "number") return [value];
  if (typeof value === "string") {
    const n = /_(\d+)$/.exec(value)?.[1];
    return n ? [Number(n)] : [];
  }
  if (Array.isArray(value)) return value.flatMap(numbersIn);
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    key === "missing" || key === "approx" ? [] : [...numbersIn(key), ...numbersIn(item)],
  );
}
