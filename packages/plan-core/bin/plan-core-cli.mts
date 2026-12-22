// Puente CLI de plan-core (D38): Python (cad-worker, arquiagent-mcp) llama a plan-core por este
// proceso en vez de portarlo. Un subcomando por llamada, JSON por stdin y una línea JSON por stdout.
//
//   node --experimental-strip-types packages/plan-core/bin/plan-core-cli.mts apply|validate
//
//   apply     stdin {"ops": [...], "doc"?: {...}}       stdout {"ok": true, "doc": {...}}
//   validate  stdin {"doc": {...}, "minAisleMm"?: n}    stdout {"ok": true, "warnings": [...]}
//   error     stdout {"ok": false, "error": {"code", "message", "opIndex"?}}
//
// Códigos de salida: 0 correcto; 1 entrada u operación rechazada; 2 subcomando desconocido.
// Contrato completo (códigos de error incluidos) en packages/plan-core/README.md, "Puente CLI".
import { readFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

import type { Op } from "@arquiagent/ops-schema";
import { PLAN_VERSION } from "@arquiagent/plan-contract";

import {
  apply,
  type Doc,
  emptyDoc,
  type PlanErrorCode,
  validate,
  type ValidateOptions,
  type ValidationWarning,
} from "../src/index.ts";

/** Códigos propios del puente; los de `apply` son los `PlanErrorCode` de plan-core. */
export type BridgeErrorCode = "INVALID_INPUT" | "UNKNOWN_COMMAND" | "INTERNAL";

export interface CliError {
  code: PlanErrorCode | BridgeErrorCode;
  message: string;
  opIndex?: number;
}

export type CliOutput =
  | { ok: true; doc: Doc }
  | { ok: true; warnings: ValidationWarning[] }
  | { ok: false; error: CliError };

export interface CliResult {
  exitCode: 0 | 1 | 2;
  output: CliOutput;
}

/** Colecciones que trae todo `doc` de entrada, también uno guardado antes de la versión 2. */
export const V1_COLLECTIONS = [
  "walls",
  "openings",
  "soffits",
  "equipment",
  "dimensions",
  "notes",
  "underlays",
] as const;

/** Lo que además trae un `doc` con `version`. A uno antiguo se le agrega vacío. */
export const V2_COLLECTIONS = ["level", "spaces", "ceilings", "elements", "facts"] as const;

class InvalidInput extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejected(code: CliError["code"], message: string, exitCode: 1 | 2 = 1): CliResult {
  return { exitCode, output: { ok: false, error: { code, message } } };
}

// Forma mínima: que estén las colecciones que plan-core recorre. El contenido de cada entidad lo revisan
// las reglas de plan-core (un documento roto que haga fallar plan-core sale como INTERNAL).
function readDoc(raw: unknown, field: string): Doc {
  if (!isRecord(raw)) {
    throw new InvalidInput(`${field} debe ser un objeto`);
  }
  if (raw.version !== undefined && raw.version !== PLAN_VERSION) {
    throw new InvalidInput(`${field}.version debe ser ${PLAN_VERSION}`);
  }
  const required =
    raw.version === undefined ? V1_COLLECTIONS : [...V1_COLLECTIONS, ...V2_COLLECTIONS];
  for (const key of required) {
    if (!isRecord(raw[key])) {
      throw new InvalidInput(`${field}.${key} debe ser un objeto`);
    }
  }
  if (raw.seq !== undefined && !isRecord(raw.seq)) {
    throw new InvalidInput(`${field}.seq debe ser un objeto`);
  }
  return { ...emptyDoc(), ...raw } as Doc;
}

function applyCommand(raw: unknown): CliResult {
  if (!isRecord(raw) || !Array.isArray(raw.ops)) {
    throw new InvalidInput('apply espera {"ops": [...], "doc"?: {...}}');
  }
  const base = raw.doc === undefined ? emptyDoc() : readDoc(raw.doc, "doc");
  // `apply` valida cada operación con ops-schema (INVALID_OP con su índice) y nunca lanza por
  // una regla de negocio: el error llega como PlanError { code, message, opIndex }.
  const result = apply(base, raw.ops as readonly Op[]);
  if (!result.ok) {
    return { exitCode: 1, output: { ok: false, error: { ...result.error } } };
  }
  return { exitCode: 0, output: { ok: true, doc: result.value } };
}

function validateCommand(raw: unknown): CliResult {
  if (!isRecord(raw) || raw.doc === undefined) {
    throw new InvalidInput('validate espera {"doc": {...}, "minAisleMm"?: número}');
  }
  const doc = readDoc(raw.doc, "doc");
  const options: ValidateOptions = {};
  if (raw.minAisleMm !== undefined) {
    if (typeof raw.minAisleMm !== "number" || !Number.isFinite(raw.minAisleMm)) {
      throw new InvalidInput("minAisleMm debe ser un número finito");
    }
    options.minAisleMm = raw.minAisleMm;
  }
  return { exitCode: 0, output: { ok: true, warnings: validate(doc, options) } };
}

const COMMANDS = new Map<string, (raw: unknown) => CliResult>([
  ["apply", applyCommand],
  ["validate", validateCommand],
]);

/** Ejecuta un subcomando sobre la entrada ya parseada. No lee stdin ni escribe stdout. */
export function runCli(subcommand: string, raw: unknown): CliResult {
  const command = COMMANDS.get(subcommand);
  if (command === undefined) {
    return rejected("UNKNOWN_COMMAND", `subcomando desconocido: ${JSON.stringify(subcommand)}`, 2);
  }
  try {
    return command(raw);
  } catch (error) {
    if (error instanceof InvalidInput) {
      return rejected("INVALID_INPUT", error.message);
    }
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return rejected("INTERNAL", detail);
  }
}

function readStdin(subcommand: string): CliResult | { raw: unknown } {
  try {
    return { raw: JSON.parse(readFileSync(0, "utf8")) as unknown };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return rejected("INVALID_INPUT", `${subcommand}: stdin no es JSON válido (${detail})`);
  }
}

function main(argv: readonly string[]): void {
  const subcommand = argv[2] ?? "";
  let result: CliResult;
  if (!COMMANDS.has(subcommand)) {
    result = runCli(subcommand, undefined);
  } else {
    const input = readStdin(subcommand);
    result = "raw" in input ? runCli(subcommand, input.raw) : input;
  }
  process.stdout.write(`${JSON.stringify(result.output)}\n`);
  // exitCode (no process.exit): Node termina de vaciar stdout antes de salir.
  process.exitCode = result.exitCode;
}

/** ¿Este archivo es el programa principal? Node resuelve los enlaces simbólicos en
 * import.meta.url pero no en process.argv[1]: sin realpathSync, llamado por un enlace, el puente
 * saldría con código 0 y sin respuesta. */
function isMain(entry: string | undefined): boolean {
  if (entry === undefined) {
    return false;
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false; // argv[1] no es un archivo (p. ej. al importar desde otra herramienta)
  }
}

if (isMain(process.argv[1])) {
  main(process.argv);
}
