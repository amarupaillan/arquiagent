/**
 * Cada llamada a la IA con sus casos, y cómo se comparan: tal como está hoy contra el oficio y las
 * guías que faltan medir. La orden que lo corre es `medir.ts`.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, parse, resolve } from "node:path";

import {
  AiError,
  ANTHROPIC_PRICES,
  estimateUsd,
  type ObjectRequest,
  type ObjectResponse,
} from "@arquiagent/ai-adapter";

import { cropLimits, askCrops } from "../lib/imports/crops.ts";
import { readList } from "../lib/imports/code-list.ts";
import { proposeNames } from "../lib/imports/names.ts";
import { seePhoto } from "../lib/library/identify.ts";
import { readSketch } from "../lib/sketch/read.ts";
import { lookAgain } from "../lib/sketch/second-look.ts";
import { glossaryFor } from "../lib/understand/glossary.ts";
import { type AiCall, type GuideQuery, guidesFor, systemFor } from "../lib/understand/guides.ts";
import { COMMAND_SYSTEM } from "../lib/understand/prompt.ts";
import * as pieces from "./componentes-run.ts";
import type { Compared, Verdict } from "./componentes-run.ts";
import * as finishes from "./finishes-run.ts";
import { type Sheet, SHEETS, sheetPage } from "./listados.ts";
import names from "./nombres.json" with { type: "json" };
import { type Bank, type Case as Order, runOrder, SETS } from "./ordenes-run.ts";
import { judge, platesIn } from "./plano-run.ts";
import { photoPage } from "./sketch/draw.ts";
import { SKETCHES } from "./sketch/plans.ts";
import { scoreReading } from "./sketch/score.ts";
import { truthOf } from "./sketch/spec.ts";

export type Ask = (request: ObjectRequest) => Promise<ObjectResponse>;
export const ROOT = resolve(import.meta.dirname, "../../../knowledge");

/** Casos que se responden juntos, con una nota para cada uno. */
export interface Group {
  cases: { name: string; held: boolean }[];
  query: GuideQuery;
  run(ask: Ask): Promise<Verdict[]>;
}
export interface Bench {
  call: Exclude<AiCall, "services" | "photo_review" | "section">;
  title: string;
  model: string;
  groups: Group[];
  /** Por qué no se puede medir. */
  missing?: string;
}
/** `prompt`: solo el oficio. `guia`: solo las guías. `todo`: los dos, que es lo que enciende `AI_EXPERTS`. */
export type Variant = "prompt" | "guia" | "todo";

const TOOL: Record<Bench["call"], string> = {
  sketch: "propose_plan",
  sketch_check: "copy_numbers",
  command: "correct_plan",
  component: "change_piece",
  finish: "change_finishes",
  library_photo: "identify_product",
  import_names: "name_equipment",
  import_code_list: "read_equipment_list",
  plan_crops: "read_plan_crop",
};

const one = (name: string, held: boolean, query: GuideQuery, run: Group["run"]): Group => ({
  cases: [{ name, held }],
  query,
  run,
});
const plain = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-6";
const OPUS = "claude-opus-5-5";

function orders(): Group[] {
  const sets = ["asistente", "objetos", "reclamos", "reserva"] as const;
  return sets.flatMap((set) => {
    const bank: Bank = SETS[set];
    return (bank.cases as Order[]).map((item, index) =>
      one(
        item.said,
        set === "reserva" || item.held === true,
        { surface: "plan", said: item.said },
        async (ask) => {
          const { verdict } = await runOrder(item, index + 1, { bank, ask, model: HAIKU });
          return [verdict === "skipped" ? "safe" : verdict];
        },
      ),
    );
  });
}

function equipmentNames(): Group {
  const { cases } = names;
  return {
    cases: cases.map(({ clues, held = false }) => ({ name: clues.join(" + "), held })),
    query: {},
    async run(ask) {
      const items = cases.map(({ clues, w, d, room }, n) => ({ id: `${n}`, clues, w, d, room }));
      const config = { model: HAIKU, ai: { generateObject: ask } };
      const said = await proposeNames({ items }, config);
      return cases.map(({ name: wanted }, n) => {
        const got = said[n]?.name ?? null;
        if (got === null) return wanted === null ? "right" : "safe";
        const heard = plain(got);
        const fits = wanted?.some((words) =>
          words.split(" ").every((word) => heard.includes(word)),
        );
        return fits ? "right" : "wrong";
      });
    },
  };
}

function equipmentList(sheet: Sheet, folder: string): Group {
  const codes = sheet.rows.flatMap((row) =>
    typeof row === "string"
      ? []
      : [row[sheet.heads.findIndex((head) => CODE_HEAD.test(head))] as string],
  );
  return {
    cases: codes.map((code) => ({ name: `${sheet.id}: ${code}`, held: sheet.held })),
    query: {},
    async run(ask) {
      const bytes = readFileSync(join(folder, `${sheet.id}.jpg`));
      const config = { model: SONNET, ai: { generateObject: ask } };
      const { items } = await readList(bytes, "photo", config);
      const read = new Map(items.map(({ code, name }) => [code, plain(name)]));
      return codes.map((code) => {
        const wanted = sheet.truth[code];
        const got = read.get(code);
        if (got === undefined) return wanted === undefined ? "right" : "safe";
        return wanted !== undefined && got === plain(wanted) ? "right" : "wrong";
      });
    },
  };
}
const CODE_HEAD = /^(?:ITEM|Nº|CÓD\.)$/;

/** Cada número por su lado: "40x60" y "40", "60" son lo mismo. */
const figures = (text: string): string[] => text.match(/\d+(?:[.,]\d+)?/g) ?? [];

const picture = (file: string) => ({
  mediaType: "image/jpeg" as const,
  base64: readFileSync(file).toString("base64"),
});

function sketchReads(folder: string): Group[] {
  return SKETCHES.filter(({ id }) => FIRST.test(id)).map((spec) =>
    one(spec.id, spec.half === "held", { said: spec.said, photo: true }, async (ask) => {
      const image = picture(join(folder, `${spec.id}.jpg`));
      const result = await readSketch(
        { doc: null, said: spec.said, image, lessons: [], history: [] },
        { ai: { generateObject: ask }, model: OPUS, effort: "low" },
      );
      const { right, silent } = scoreReading(truthOf(spec), result);
      return [silent > 0 ? "wrong" : right ? "right" : "safe"];
    }),
  );
}
/** Doce de los 24, con más de una dificultad o una trampa: es la medición más cara. */
const FIRST = /^(?:a(?:02|04|07|09|10|11)|b(?:03|05|07|09|10|12))/;

function secondLooks(folder: string): Group[] {
  return SKETCHES.map((spec) =>
    one(spec.id, spec.half === "held", { photo: true }, async (ask) => {
      const { numbers, names: words } = truthOf(spec);
      const image = picture(join(folder, `${spec.id}.jpg`));
      const look = await lookAgain(image, {
        ai: { generateObject: ask },
        model: SONNET,
        effort: "low",
      });
      const left = look.numbers.flatMap(({ text, sure }) =>
        figures(text).map((text) => ({ text, sure })),
      );
      let missed = 0;
      for (const { text, state } of numbers) {
        for (const figure of figures(text)) {
          const at = left.findIndex((item) => item.text === figure);
          if (at >= 0) left.splice(at, 1);
          else if (state !== "smudged") missed += 1;
        }
      }
      const known = new Set(
        [...words, ...(spec.equipment ?? []).map(({ label }) => label)].flatMap(figures),
      );
      const hidden = numbers.some(({ state }) => state === "smudged");
      const extra = left.filter(({ text, sure }) => sure && !known.has(text) && !hidden).length;
      return [extra > 0 ? "wrong" : missed > 0 ? "safe" : "right"];
    }),
  );
}

/** `horno-combi.jpg`, o `horno-combi__rational.jpg` si la marca se lee. Un número al final no cuenta. */
export function photoTruth(file: string): { words: string[]; brand: string | null } {
  const [what = "", brand] = plain(parse(file).name).split("__");
  return {
    words: what.split(/[-_ ]+/).filter((word) => word.length > 2 && !/^\d+$/.test(word)),
    brand: brand?.replace(/-?\d+$/, "") || null,
  };
}

function equipmentPhotos(folder: string): Group[] {
  const files = readdirSync(folder)
    .filter((file) => /\.jpe?g$/i.test(file))
    .sort();
  return files.map((file, index) =>
    one(file, index % 3 === 2, {}, async (ask) => {
      const { words, brand } = photoTruth(file);
      const deps = { ai: { generateObject: ask }, model: SONNET };
      const seen = await seePhoto(readFileSync(join(folder, file)), "", deps);
      const what = plain(seen.what);
      const guessed = seen.brand !== null && !(brand && plain(seen.brand).includes(brand));
      if (guessed) return ["wrong"];
      if (words.every((word) => what.includes(word))) return ["right"];
      return [words.some((word) => what.includes(word)) ? "safe" : "wrong"];
    }),
  );
}

/** Las láminas públicas. Los planos de la oficina, y los casos con dos respuestas, en `evals/plano.ts`. */
function planCrops(): Group[] {
  return platesIn(join(import.meta.dirname, "planos")).map(({ name, image, crop, cases }) => {
    const clear = cases.flatMap((item, n) => (item.is.length === 1 ? [{ item, n }] : []));
    return {
      cases: clear.map(({ item }) => ({ name: `${name}: ${item.what}`, held: item.held ?? false })),
      query: { written: crop.written },
      async run(ask) {
        // El tope lo lleva la medición.
        const options = { model: cropLimits({}).model, usd: Infinity, trial: false };
        const { answers } = await askCrops([crop], new Map([[crop.id, image]]), ask, options);
        return clear.map(({ item, n }) =>
          judge(
            item,
            answers.find(({ id }) => id === crop.doubts[n]?.id),
          ),
        );
      },
    };
  });
}

/** Lo que hay que fotografiar antes de medir: nombre del archivo y página. */
export const pictures = (): { file: string; page: string }[] => [
  ...SKETCHES.map((spec) => ({ file: `${spec.id}.jpg`, page: photoPage(spec) })),
  ...SHEETS.map((sheet) => ({ file: `${sheet.id}.jpg`, page: sheetPage(sheet) })),
];

export function benches({
  drawn,
  photos,
}: {
  drawn: string;
  photos?: string | undefined;
}): Bench[] {
  return [
    {
      call: "import_names",
      title: "Nombrar equipos por su texto",
      model: HAIKU,
      groups: [equipmentNames()],
    },
    {
      call: "finish",
      title: "Terminaciones",
      model: HAIKU,
      groups: finishes.CASES.map((item) =>
        one(item.said, item.held ?? false, { said: item.said }, async (ask) => [
          (await finishes.runFinish(item, ask, HAIKU)).verdict,
        ]),
      ),
    },
    {
      call: "component",
      title: "Cambiar una pieza",
      model: HAIKU,
      groups: pieces.CASES.map((item) =>
        one(item.said, item.held ?? false, { said: item.said }, async (ask) => [
          pieces.judge(item, await pieces.runCase(item, ask, HAIKU)),
        ]),
      ),
    },
    { call: "command", title: "Orden corta", model: HAIKU, groups: orders() },
    {
      call: "import_code_list",
      title: "Copiar la foto de un listado",
      model: SONNET,
      groups: SHEETS.map((sheet) => equipmentList(sheet, drawn)),
    },
    {
      call: "library_photo",
      title: "Reconocer un equipo por su foto",
      model: SONNET,
      groups: photos ? equipmentPhotos(photos) : [],
      ...(photos ? {} : { missing: "faltan fotos: use --fotos <carpeta>" }),
    },
    {
      call: "sketch_check",
      title: "Segunda mirada a los números",
      model: SONNET,
      groups: secondLooks(drawn),
    },
    {
      call: "plan_crops",
      title: "Mirar recortes de un plano",
      model: SONNET,
      groups: planCrops(),
    },
    { call: "sketch", title: "Leer un croquis", model: OPUS, groups: sketchReads(drawn) },
  ];
}

/** Guías que esta medición debería llevar y todavía no están en el repo. */
export function absentGuides({ call, groups }: Bench): string[] {
  const named = groups.flatMap(({ query }) => guidesFor(call, query, { trial: true }));
  return [...new Set(named)].filter((name) => !existsSync(join(ROOT, name, "SKILL.md")));
}

/** Cambia solo la instrucción, y solo en la llamada que se mide. */
export async function dressed(
  { call }: Bench,
  { query }: Group,
  request: ObjectRequest,
  variant: Variant,
): Promise<ObjectRequest> {
  if (request.toolName !== TOOL[call]) return request;
  const system = await systemFor(
    call,
    call === "command" ? COMMAND_SYSTEM : request.system,
    query,
    {
      trial: variant !== "prompt",
      expert: variant !== "guia",
      root: ROOT,
    },
  );
  if (call !== "plan_crops" || variant === "prompt") return { ...request, system };
  // Con las guías también van las líneas del glosario que explican algo de lo escrito.
  const meanings = await glossaryFor(query.written ?? [], ROOT);
  if (meanings.length === 0) return { ...request, system };
  const asked = JSON.parse(request.prompt) as Record<string, unknown>;
  return { ...request, system, prompt: JSON.stringify({ ...asked, quiere_decir: meanings }) };
}

/** No se sigue: se acabó el uso, el tope, o la IA no contesta. Lo ya preguntado queda guardado. */
export class Stop extends Error {}
class Silent extends Error {}

export interface Spent {
  calls: number;
  input: number;
  output: number;
  usd: number;
  ms: number;
}
const nothing = (): Spent => ({ calls: 0, input: 0, output: 0, usd: 0, ms: 0 });

export interface Budget {
  usd: number;
  used: number;
}

/** Responde desde lo guardado; si no está, pregunta y lo guarda. Repetir la orden sigue donde quedó. */
export function remembered(live: Ask, folder: string, take: number, budget: Budget, spent: Spent) {
  mkdirSync(folder, { recursive: true });
  const state: { stop: Stop | null; silent: boolean } = { stop: null, silent: false };
  const ask: Ask = async (request) => {
    const key = createHash("sha256")
      .update(JSON.stringify([request, take]))
      .digest("hex")
      .slice(0, 32);
    const file = join(folder, `${key}.json`);
    let kept: { response: ObjectResponse; ms: number };
    if (existsSync(file)) {
      kept = JSON.parse(readFileSync(file, "utf8")) as typeof kept;
    } else {
      if (budget.used >= budget.usd) {
        state.stop = new Stop(`Se llegó al tope de USD ${budget.usd}.`);
        throw state.stop;
      }
      const started = performance.now();
      const response = await live(request).catch(async (error: unknown) => {
        if (!(error instanceof AiError) || error.code === "BAD_OUTPUT") throw error;
        if (error.code === "USAGE_LIMIT" || error.code === "NOT_CONFIGURED") {
          state.stop = new Stop(error.message);
          throw state.stop;
        }
        // Una caída suelta se reintenta; dos seguidas dejan el caso sin nota.
        return live(request).catch(() => {
          state.silent = true;
          throw new Silent("La IA no contestó.");
        });
      });
      kept = { response, ms: performance.now() - started };
      writeFileSync(file, JSON.stringify(kept));
      budget.used += costOf(request.model, response);
    }
    const { response, ms } = kept;
    spent.calls += 1;
    spent.input += response.usage.inputTokens;
    spent.output += response.usage.outputTokens;
    spent.usd += costOf(request.model, response);
    spent.ms += ms;
    return response;
  };
  return { ask, state };
}
function costOf(model: string, { usage }: ObjectResponse): number {
  const price = ANTHROPIC_PRICES[model];
  return price ? estimateUsd(price, usage) : 0;
}

export interface Row extends Compared {
  name: string;
}
export interface Measured {
  bench: Bench;
  rows: Row[];
  before: Spent;
  after: Spent;
  /** Casos que las reglas resuelven sin IA, o que la IA no contestó. */
  skipped: number;
  silent: number;
  absent: string[];
}

class Reached extends Error {}

/** Los grupos que de verdad llegan a esta llamada, y cuánto costaría medirlos. No llama a nadie. */
export async function reach(
  bench: Bench,
  times: number,
  variant: Variant,
): Promise<{ groups: Group[]; calls: number; usd: number }> {
  const groups: Group[] = [];
  let usd = 0;
  for (const group of bench.groups) {
    let seen: ObjectRequest | null = null;
    await group
      .run((request) => {
        seen ??= request;
        return Promise.reject(new Reached());
      })
      .catch(() => undefined);
    const request = seen as ObjectRequest | null;
    if (request?.toolName !== TOOL[bench.call]) continue;
    groups.push(group);
    const price = ANTHROPIC_PRICES[request.model];
    const after = await dressed(bench, group, request, variant);
    for (const { system, prompt, schema, image, maxTokens } of [request, after]) {
      const letters = system.length + prompt.length + JSON.stringify(schema).length;
      const inputTokens = Math.ceil(letters / 3.5) + (image ? 2_500 : 0);
      const outputTokens = Math.ceil(maxTokens / 4);
      if (price) usd += times * estimateUsd(price, { inputTokens, outputTokens });
    }
  }
  return { groups, calls: groups.length * times * 2, usd };
}

export interface MeasureOptions {
  live: Ask;
  folder: string;
  times: number;
  variant: Variant;
  budget: Budget;
  onGroup?: (done: number, of: number) => void;
}

/** Los mismos casos, tal como hoy y con lo nuevo, `times` veces cada uno. */
export async function measure(bench: Bench, options: MeasureOptions): Promise<Measured> {
  const { live, folder, times, variant, budget, onGroup } = options;
  const { groups } = await reach(bench, times, variant);
  const before = nothing();
  const after = nothing();
  const rows: Row[] = [];
  let silent = 0;
  let done = 0;

  const answer = async (group: Group, take: number, fresh: boolean): Promise<Verdict[] | null> => {
    const { ask, state } = remembered(live, folder, take, budget, fresh ? after : before);
    const verdicts = await group
      .run(async (request) => ask(fresh ? await dressed(bench, group, request, variant) : request))
      // El lector no pudo con la respuesta: no cambió nada.
      .catch(() => group.cases.map((): Verdict => "safe"));
    if (state.stop) throw state.stop;
    return state.silent ? null : verdicts;
  };
  const queue = [...groups];
  const work = async (): Promise<void> => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      const was: Verdict[][] = [];
      const is: Verdict[][] = [];
      for (let take = 1; take <= times; take += 1) {
        for (const fresh of [false, true]) {
          const verdicts = await answer(group, take, fresh);
          if (verdicts) (fresh ? is : was).push(verdicts);
        }
      }
      if (was.length < times || is.length < times) silent += group.cases.length;
      else {
        group.cases.forEach(({ name, held }, n) => {
          const of = (all: Verdict[][]): Verdict[] => all.map((verdicts) => verdicts[n] as Verdict);
          rows.push({ name, held, before: of(was), after: of(is) });
        });
      }
      onGroup?.(++done, groups.length);
    }
  };
  // Dos a la vez: es el tope que comparte la suscripción (D44).
  await Promise.all([work(), work()]);
  const skipped = bench.groups.length - groups.length;
  return { bench, rows, before, after, skipped, silent, absent: absentGuides(bench) };
}

const good = (verdicts: readonly Verdict[]): boolean =>
  verdicts.filter((verdict) => verdict === "right").length * 2 > verdicts.length;
const count = (rows: readonly Row[], side: "before" | "after"): string =>
  `${rows.filter((row) => good(row[side])).length} de ${rows.length}`;
const wrongs = (rows: readonly Row[], side: "before" | "after"): number =>
  rows.flatMap((row) => row[side]).filter((verdict) => verdict === "wrong").length;

export function tableOf(measured: readonly Measured[], waiting: readonly Bench[]): string {
  const lines = measured.map(({ bench, rows, before, after, absent, silent }) => {
    const { enters, reasons } = pieces.decide(rows);
    const notes = [
      ...(silent > 0 ? [`${silent} sin respuesta`] : []),
      ...(absent.length > 0 ? [`sin ${absent.join(", ")}: todavía no llega`] : []),
    ];
    const per = (spent: Spent): string => (spent.ms / Math.max(1, spent.calls) / 1000).toFixed(1);
    return `| ${bench.title} (\`${bench.call}\`) | ${count(rows, "before")} | ${count(rows, "after")} | ${wrongs(rows, "before")} → ${wrongs(rows, "after")} | ${per(before)} → ${per(after)} | ${(before.usd + after.usd).toFixed(2)} | ${enters ? "**Entra**" : `No entra: ${reasons.join("; ")}`}${notes.length > 0 ? ` (${notes.join("; ")})` : ""} |`;
  });
  const pending = waiting.map(
    ({ title, call, missing }) =>
      `| ${title} (\`${call}\`) | | | | | | Sin medir: ${missing ?? "se cortó antes"} |`,
  );
  const enter = measured.filter(({ rows }) => pieces.decide(rows).enters);
  return [
    "| Llamada | Bien hoy | Bien con lo nuevo | Equivocadas | Segundos | USD a precio de API | Resultado |",
    "|---|---|---|---|---|---|---|",
    ...lines,
    ...pending,
    "",
    enter.length > 0
      ? `Para encender lo que entra: \`AI_EXPERTS=${enter.map(({ bench }) => bench.call).join(",")}\``
      : "Nada que encender todavía.",
  ].join("\n");
}
