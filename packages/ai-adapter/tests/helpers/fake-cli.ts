import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * CLI falsa para pruebas: un script ejecutable que registra sus argumentos y su entrada
 * estándar, y responde lo programado. No hay red, no hay sesión y no hay costo.
 * El texto de prueba que contiene es inerte: el script nunca lee archivos del usuario.
 */
export interface FakeBehavior {
  stdout?: string;
  /** Contenido de la respuesta final que el CLI escribe en `--output-last-message`. */
  lastMessage?: string;
  exitCode?: number;
  /** Si es true, el script no termina (para probar el tiempo máximo). */
  hang?: boolean;
}

export interface FakeCli {
  /** Ruta absoluta del script ejecutable. */
  readonly binary: string;
  readonly dir: string;
  argv(): string[];
  stdin(): string;
  /** Directorio de trabajo con el que se lanzó el script (para comprobar la limpieza). */
  cwd(): string;
  cleanup(): void;
}

export function createFakeCli(behavior: FakeBehavior): FakeCli {
  const dir = mkdtempSync(join(tmpdir(), "w13b-fake-cli-"));
  const binary = join(dir, "fake-cli");
  const script = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const BEH = ${JSON.stringify(behavior)};
const dir = __dirname;
fs.writeFileSync(path.join(dir, "argv.json"), JSON.stringify(process.argv.slice(2)));
fs.writeFileSync(path.join(dir, "cwd.txt"), process.cwd());
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { input += chunk; });
process.stdin.on("end", () => {
  fs.writeFileSync(path.join(dir, "stdin.txt"), input);
  const i = process.argv.indexOf("--output-last-message");
  if (i >= 0 && BEH.lastMessage !== undefined) fs.writeFileSync(process.argv[i + 1], BEH.lastMessage);
  if (BEH.hang) { setTimeout(() => {}, 60000); return; }
  process.stdout.write(BEH.stdout ?? "");
  // Texto de error con un secreto de mentira: no debe llegar a mensajes ni logs del adaptador.
  process.stderr.write("SECRETO-DE-PRUEBA-NO-FILTRAR");
  process.exitCode = BEH.exitCode ?? 0;
});
`;
  writeFileSync(binary, script);
  chmodSync(binary, 0o755);
  return {
    binary,
    dir,
    argv: () => JSON.parse(readFileSync(join(dir, "argv.json"), "utf8")) as string[],
    stdin: () =>
      existsSync(join(dir, "stdin.txt")) ? readFileSync(join(dir, "stdin.txt"), "utf8") : "",
    cwd: () => readFileSync(join(dir, "cwd.txt"), "utf8"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** Líneas JSON de una salida stream-json de `claude -p` con una respuesta válida. */
export function claudeSuccessLines(output: unknown, input = 12, out = 30): string {
  return [
    JSON.stringify({ type: "system", subtype: "init" }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "ok" }] } }),
    JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      api_error_status: null,
      result: JSON.stringify(output),
      structured_output: output,
      usage: {
        input_tokens: input,
        output_tokens: out,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
      },
      modelUsage: { "claude-haiku-5-5": {} },
    }),
  ].join("\n");
}

/** Respuesta del CLI cuando la sesión de la suscripción alcanzó su límite (error estructurado). */
export function claudeLimitLines(): string {
  return [
    JSON.stringify({
      type: "assistant",
      error: "rate_limit",
      is_api_error_message: true,
      message: { content: [{ type: "text", text: "limite de uso" }] },
    }),
    JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: true,
      api_error_status: 429,
      result: "limite de uso",
      usage: { input_tokens: 0, output_tokens: 0 },
    }),
  ].join("\n");
}

/** Respuesta del CLI sin sesión iniciada. */
export function claudeAuthLines(): string {
  return [
    JSON.stringify({
      type: "assistant",
      error: "authentication_failed",
      is_api_error_message: true,
      message: { content: [{ type: "text", text: "no logueado" }] },
    }),
    JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "no logueado" }),
  ].join("\n");
}

/** Eventos JSONL de `codex exec --json` con una respuesta final y el uso informado. */
export function codexSuccessEvents(input = 27599, out = 89): string {
  return [
    JSON.stringify({ type: "thread.started", thread_id: "t-1" }),
    JSON.stringify({ type: "turn.started" }),
    JSON.stringify({
      type: "item.completed",
      item: { id: "i-1", type: "agent_message", text: "{}", phase: "final_answer" },
    }),
    JSON.stringify({
      type: "turn.completed",
      usage: { input_tokens: input, cached_input_tokens: 0, output_tokens: out },
    }),
  ].join("\n");
}

/** Eventos de `codex exec --json` cuando el límite de la suscripción se alcanzó. */
export function codexLimitEvents(): string {
  return [
    JSON.stringify({ type: "thread.started", thread_id: "t-2" }),
    JSON.stringify({ type: "turn.started" }),
    JSON.stringify({ type: "error", error: { code: "usage_limit_exceeded", message: "límite" } }),
  ].join("\n");
}
