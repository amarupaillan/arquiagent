/**
 * Mide el lector de verdad con los croquis de respuesta conocida (usa la CLI `claude`).
 *
 *   node apps/web/evals/sketch/measure.ts <fotos> --name antes [--half held] [--only a01]
 *     [--model claude-opus-5-5] [--effort low] [--system archivo.ts] [--max-calls 150]
 *     [--parallel 2]
 *
 * Cada respuesta queda guardada en <fotos>/llamadas: repetir una medición después de cambiar
 * `read.ts` solo paga lo que el código nuevo pregunta distinto. `--system` toma las instrucciones
 * de otra versión de `prompt.ts`, para comparar. Con `--dry` no llama a nadie.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

import {
  ANTHROPIC_PRICES,
  createClaudeCliProvider,
  estimateUsd,
  type ObjectRequest,
  type ObjectResponse,
} from "@arquiagent/ai-adapter";
import { render } from "@arquiagent/plan-core";

import { readSketch, type SketchAi } from "../../lib/sketch/read.ts";
import { SKETCHES } from "./plans.ts";
import { scoreReading, type Score } from "./score.ts";
import { truthOf } from "./spec.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string", default: "medicion" },
    half: { type: "string" },
    only: { type: "string" },
    model: { type: "string", default: "claude-opus-5-5" },
    effort: { type: "string", default: "low" },
    system: { type: "string" },
    "max-calls": { type: "string", default: "150" },
    parallel: { type: "string", default: "2" },
    dry: { type: "boolean", default: false },
  },
});
const folder = resolve(positionals[0] ?? ".");
const calls = join(folder, "llamadas");
const out = join(folder, "resultado", values.name);
mkdirSync(calls, { recursive: true });
mkdirSync(out, { recursive: true });

const system =
  values.system === undefined
    ? undefined
    : ((await import(pathToFileURL(resolve(values.system)).href)) as { SKETCH_SYSTEM: string })
        .SKETCH_SYSTEM;
const cli = createClaudeCliProvider({ timeoutMs: 300_000 });
let pending = 0;

interface Call {
  output: unknown;
  model: string;
  seconds: number;
  usd: number;
}

/** Responde desde lo guardado; si no está, llama y lo guarda. Cuenta las llamadas de todas las veces. */
function recorded(spent: Call[]): SketchAi {
  return {
    async generateObject(original) {
      const request: ObjectRequest = system === undefined ? original : { ...original, system };
      const key = createHash("sha256")
        .update(
          JSON.stringify([
            request.model,
            request.effort,
            request.system,
            request.prompt,
            request.schema,
            request.image?.base64,
          ]),
        )
        .digest("hex")
        .slice(0, 24);
      const file = join(calls, `${key}.json`);
      if (existsSync(file)) {
        const call = JSON.parse(readFileSync(file, "utf8")) as Call;
        spent.push(call);
        return call;
      }
      const made = readdirSync(calls).length + pending;
      if (values.dry || made >= Number(values["max-calls"])) {
        throw new Error(`Haría falta otra llamada (van ${made}).`);
      }
      pending += 1;
      const started = Date.now();
      let response: ObjectResponse;
      try {
        response = await cli.generateObject(request);
      } catch (error) {
        // También cuenta: se guarda con otro nombre para poder intentarla de nuevo.
        writeFileSync(join(calls, `${key}-falla-${started}.txt`), String(error));
        throw error;
      } finally {
        pending -= 1;
      }
      const price = ANTHROPIC_PRICES[request.model];
      const call: Call = {
        output: response.output,
        model: response.model,
        seconds: (Date.now() - started) / 1000,
        usd: price ? estimateUsd(price, response.usage) : 0,
      };
      writeFileSync(file, JSON.stringify(call));
      spent.push(call);
      return call;
    },
  };
}

interface Row extends Score {
  seconds: number;
  usd: number;
  repairs: number;
}

const specs = SKETCHES.filter(
  (spec) =>
    (values.half === undefined || spec.half === values.half) &&
    (values.only === undefined || spec.id.startsWith(values.only)),
);
const rows: Row[] = [];
const queue = [...specs];
async function work(): Promise<void> {
  for (let spec = queue.shift(); spec; spec = queue.shift()) {
    const spent: Call[] = [];
    const image = readFileSync(join(folder, `${spec.id}.jpg`)).toString("base64");
    try {
      const result = await readSketch(
        {
          doc: null,
          said: spec.said,
          image: { mediaType: "image/jpeg", base64: image },
          lessons: [],
          history: [],
        },
        {
          ai: recorded(spent),
          model: values.model,
          effort: values.effort as NonNullable<ObjectRequest["effort"]>,
        },
      );
      writeFileSync(join(out, `${spec.id}.json`), JSON.stringify(result, null, 2));
      writeFileSync(join(out, `${spec.id}.svg`), render(result.doc));
      rows.push({
        ...scoreReading(truthOf(spec), result),
        seconds: spent.reduce((sum, call) => sum + call.seconds, 0),
        usd: spent.reduce((sum, call) => sum + call.usd, 0),
        repairs: result.repairs,
      });
    } catch (error) {
      console.log(`${spec.id}: ${(error as Error).message}`);
    }
  }
}
await Promise.all(Array.from({ length: Number(values.parallel) }, work));
rows.sort((a, b) => (a.id < b.id ? -1 : 1));
writeFileSync(join(out, "notas.json"), JSON.stringify(rows, null, 2));

for (const row of rows) {
  const marks = [
    ...row.issues.map((issue) => `${issue.flagged ? "avisado" : "CALLADO"}: ${issue.detail}`),
    ...row.needlessQuestions.map((text) => `pregunta de más: ${text}`),
    ...(row.unlisted.length ? [`sin listar: ${row.unlisted.join(" ")}`] : []),
  ];
  console.log(
    `${row.right ? "bien" : "MAL "} ${row.id} ${row.seconds.toFixed(0)} s, ${row.repairs} vueltas, ${row.warnings} avisos${marks.map((mark) => `\n       ${mark}`).join("")}`,
  );
}
const total = (pick: (row: Row) => number): number => rows.reduce((sum, row) => sum + pick(row), 0);
console.log(
  `\n${values.name} · ${values.model} ${values.effort} · ${rows.length} croquis: ` +
    `${rows.filter((row) => row.right).length} bien, ${total((row) => row.silent)} errores callados en ${rows.filter((row) => row.silent).length} croquis, ` +
    `${total((row) => row.needlessQuestions.length)} preguntas de más, ${(total((row) => row.seconds) / rows.length).toFixed(1)} s y USD ${(total((row) => row.usd) / rows.length).toFixed(3)} por croquis. ` +
    `Llamadas hechas en total: ${readdirSync(calls).length}.`,
);
