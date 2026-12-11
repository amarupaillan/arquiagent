/**
 * Prueba de lectura de croquis con la IA real (usa la suscripción de la CLI `claude`, sin API).
 *
 *   node apps/web/evals/sketch/run.ts <carpeta> [--model claude-opus-5-5] [--effort low] [--out <carpeta>]
 *
 * Lee cada foto (.jpg o .png) de la carpeta. Si al lado hay un .txt con el mismo nombre, cada línea
 * es un mensaje del arquitecto: la primera explica el croquis y las demás corrigen el plano.
 * Deja un .json y un .svg por mensaje. Los croquis reales viven en reference/croquis/ (fuera de git).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { createClaudeCliProvider, type ObjectRequest } from "@arquiagent/ai-adapter";
import { type Doc, render } from "@arquiagent/plan-core";

import type { Exchange } from "../../lib/sketch/prompt.ts";
import { readSketch } from "../../lib/sketch/read.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    model: { type: "string", default: "claude-opus-5-5" },
    effort: { type: "string", default: "low" },
    out: { type: "string" },
    only: { type: "string" },
  },
});
const folder = positionals[0];
if (folder === undefined) {
  console.error("Falta la carpeta con las fotos.");
  process.exit(1);
}
const out = resolve(values.out ?? join(folder, "resultado"));
mkdirSync(out, { recursive: true });

const ai = createClaudeCliProvider({ timeoutMs: 300_000 });
const photos = readdirSync(folder)
  .filter((name) => [".jpg", ".jpeg", ".png"].includes(extname(name).toLowerCase()))
  .filter((name) => values.only === undefined || name.startsWith(values.only))
  .sort();

async function runPhoto(name: string): Promise<void> {
  const id = basename(name, extname(name));
  const script = join(folder as string, `${id}.txt`);
  const messages = existsSync(script)
    ? readFileSync(script, "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : [""];
  const image = {
    mediaType: extname(name).toLowerCase() === ".png" ? "image/png" : "image/jpeg",
    base64: readFileSync(join(folder as string, name)).toString("base64"),
  } as const;
  let doc: Doc | null = null;
  const history: Exchange[] = [];
  for (const [index, said] of messages.entries()) {
    const started = Date.now();
    try {
      const result = await readSketch(
        { doc, said, image, lessons: [], history },
        {
          ai,
          model: values.model as string,
          effort: values.effort as NonNullable<ObjectRequest["effort"]>,
        },
      );
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      doc = result.doc;
      history.push({ said, answered: result.understood });
      const file = join(out, `${id}-${index + 1}`);
      writeFileSync(`${file}.json`, JSON.stringify(result, null, 2));
      writeFileSync(`${file}.svg`, render(result.doc));
      console.log(
        [
          `\n== ${id} #${index + 1} (${seconds} s, ${result.model}, ${result.repairs} vueltas) ${said}`,
          `Entendió: ${result.understood}`,
          ...result.measurements.map(
            (item) =>
              `  ${item.check.status === "ok" ? "ok " : item.check.status === "mismatch" ? "MAL" : "?  "} «${item.text}» = ${item.mm} · ${item.what}${item.sure ? "" : " · dudosa"}${item.fits ? "" : " · no calza"}`,
          ),
          ...result.assumptions.map((item) => `  Supuse: ${item}`),
          ...result.questions.map(
            (item) => `  Pregunta: ${item.text} [${item.options.join(" / ")}]`,
          ),
          ...result.warnings.map((item) => `  Aviso: ${item}`),
          ...result.lessons.map((item) => `  Aprendió: ${item}`),
        ].join("\n"),
      );
    } catch (error) {
      console.log(`\n== ${id} #${index + 1} FALLÓ: ${(error as Error).message}`);
      return;
    }
  }
}

await Promise.all(photos.map(runPhoto));
