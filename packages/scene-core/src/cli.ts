import { readPlan } from "@arquiagent/plan-contract";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { EngineError, FORMATS, type Format, buildModel } from "./engine/index.ts";
import type { Phase } from "./types.ts";

const USAGE =
  "Uso: node cli.ts build <plano.json> --out <carpeta> [--phase design|today|works] " +
  `[--formats ${FORMATS.join(",")}]`;

const PHASES: readonly Phase[] = ["design", "today", "works"];
const isPhase = (value: string): value is Phase => PHASES.some((p) => p === value);
const isFormat = (value: string): value is Format => FORMATS.some((f) => f === value);

class UsageError extends Error {}

function readArguments(args: readonly string[]) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        out: { type: "string" },
        phase: { type: "string", default: "design" },
        formats: { type: "string", default: "glb,png" },
      },
    });
  } catch {
    throw new UsageError("Hay una opción que no existe o viene sin su valor.");
  }
  const [command, file, ...rest] = parsed.positionals;
  const { out, phase, formats } = parsed.values;
  if (command !== "build" || !file || rest.length > 0) throw new UsageError("Falta el plano.");
  if (!out) throw new UsageError("Falta la carpeta de salida (--out).");
  if (!isPhase(phase)) throw new UsageError(`La vista debe ser una de: ${PHASES.join(", ")}.`);
  const list = formats.split(",");
  if (!list.every(isFormat)) {
    throw new UsageError(`Los formatos posibles son: ${FORMATS.join(", ")}.`);
  }
  return { file, out, phase, formats: list };
}

async function main(args: readonly string[]): Promise<void> {
  const { file, out, phase, formats } = readArguments(args);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new EngineError("No se pudo leer el archivo del plano, o no es un JSON.");
  }
  const read = readPlan(raw);
  if (!read.ok) {
    throw new EngineError(
      read.reason === "newer"
        ? `El plano es de una versión más nueva que este programa (${read.detail}).`
        : `El plano no es válido (${read.detail}).`,
    );
  }
  const { glbPath, previewPath, report } = await buildModel(read.plan, {
    outDir: out,
    phase,
    formats,
  });
  await writeFile(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  const lines = [
    `Maqueta lista: ${report.solids.length} piezas en ${report.elapsed_ms} ms.`,
    glbPath,
  ];
  if (previewPath) lines.push(previewPath);
  for (const f of report.fallbacks) lines.push(`Aviso: quedó como caja simple. ${f.reason}`);
  for (const w of report.warnings) lines.push(`Aviso: ${w.message}`);
  for (const f of report.unavailable) lines.push(`Aviso: el motor no entrega ${f.toUpperCase()}.`);
  console.log(lines.join("\n"));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof UsageError) {
    console.error(`${error.message}\n${USAGE}`);
    process.exitCode = 2;
  } else {
    // What we did not foresee is still said in Spanish; the detail goes after it.
    console.error(
      error instanceof EngineError
        ? error.message
        : `No se pudo hacer la maqueta. ${String(error)}`,
    );
    process.exitCode = 1;
  }
}
