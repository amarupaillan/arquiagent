import { join } from "node:path";

import { sharedLimiter } from "../cli/limiter.ts";
import {
  cliMissing,
  cliTimedOut,
  CLI_TIMEOUT_MS,
  SERVERLESS_NOT_CONFIGURED,
} from "../cli/messages.ts";
import { runCli } from "../cli/run.ts";
import { outputMatchesSchema, withoutDollarSchema } from "../cli/validate.ts";
import {
  AiError,
  type AiProvider,
  type ImageInput,
  type ObjectRequest,
  type ObjectResponse,
  type Usage,
} from "../types.ts";

export const CODEX_SUBSCRIPTION = "codex-subscription" as const;

/**
 * Funciones de Codex que se desactivan en cada llamada (`codex features list`, 0.177.1):
 * shell, ejecución unificada, vista de imágenes, apps, navegador, plugins, generación de
 * imágenes, sugerencias de herramientas. Desactivarlas NO se pudo verificar como "cero
 * herramientas": por eso el proveedor exige opt-in (ver `allowToolsForSyntheticOnly`).
 */
export const CODEX_DISABLED_FEATURES = [
  "shell_tool",
  "unified_exec",
  "view_image",
  "apps",
  "browser_use",
  "plugins",
  "image_generation",
  "in_app_browser",
  "tool_suggest",
] as const;

/** Códigos de error estructurados de Codex que indican límite de uso de la suscripción. */
const CODEX_LIMIT_CODES = new Set(["usage_limit_exceeded", "rate_limit_exceeded"]);

export interface CodexCliOptions {
  binary?: string;
  timeoutMs?: number;
  source?: Readonly<Record<string, string | undefined>>;
  serverless?: boolean;
  /**
   * Opt-in (AI_ALLOW_TOOLS_FOR_SYNTHETIC_ONLY=1): permite usar Codex solo con planos sintéticos,
   * porque no se verificó que no le queden herramientas. Sin él, el proveedor no corre.
   */
  allowToolsForSyntheticOnly?: boolean;
  /** Modelo de Codex (AI_CODEX_MODEL). Vacío = el configurado por defecto en la CLI. */
  model?: string;
}

const EXTENSION: Record<ImageInput["mediaType"], string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
};

function codexFailure(events: Array<Record<string, unknown>>): AiError | null {
  for (const event of events) {
    if (event.type !== "error" && event.type !== "turn.failed") continue;
    const error = event.error as { code?: unknown } | undefined;
    const code = error?.code ?? event.code;
    if (typeof code === "string" && CODEX_LIMIT_CODES.has(code)) {
      return new AiError("USAGE_LIMIT", "La suscripción de Codex alcanzó su límite de uso.");
    }
  }
  return null;
}

/**
 * Proveedor `codex-cli` (D44, alternativa): `codex exec` en modo de solo lectura, efímero, sin
 * leer la configuración del usuario, en un directorio temporal vacío que se borra al terminar.
 * El contenido de la imagen se copia a ese directorio; el modelo nunca recibe rutas del dueño.
 */
export function createCodexCliProvider(options: CodexCliOptions = {}): AiProvider {
  const binary = options.binary ?? "codex";
  const timeoutMs = options.timeoutMs ?? CLI_TIMEOUT_MS;
  const source = options.source ?? process.env;
  const serverless = options.serverless ?? source.VERCEL === "1";
  const allowed = options.allowToolsForSyntheticOnly === true;
  const limiter = sharedLimiter("codex");

  return {
    name: CODEX_SUBSCRIPTION,
    billing: "subscription",
    async generateObject(request: ObjectRequest): Promise<ObjectResponse> {
      if (serverless) throw new AiError("NOT_CONFIGURED", SERVERLESS_NOT_CONFIGURED);
      if (!allowed) {
        throw new AiError(
          "NOT_CONFIGURED",
          "codex-cli solo se usa con planos sintéticos: define AI_ALLOW_TOOLS_FOR_SYNTHETIC_ONLY=1. No se verificó que Codex no tenga herramientas.",
        );
      }

      const files: Record<string, string | Buffer> = {
        "schema.json": JSON.stringify(withoutDollarSchema(request.schema)),
      };
      if (request.image) {
        files[`input.${EXTENSION[request.image.mediaType]}`] = Buffer.from(
          request.image.base64,
          "base64",
        );
      }
      const imageName = request.image ? `input.${EXTENSION[request.image.mediaType]}` : null;
      // Sin prompt de sistema en `codex exec`: se antepone como instrucción del mismo turno.
      const prompt = `${request.system}\n\n${request.prompt}`;

      const args = (workDir: string): string[] => [
        "exec",
        "--ephemeral",
        "--skip-git-repo-check",
        "--ignore-user-config",
        "--ignore-rules",
        "--sandbox",
        "read-only",
        ...CODEX_DISABLED_FEATURES.flatMap((feature) => ["--disable", feature]),
        "--output-schema",
        join(workDir, "schema.json"),
        "--output-last-message",
        join(workDir, "last.txt"),
        "--json",
        ...(options.model ? ["--model", options.model] : []),
        ...(imageName ? ["--image", join(workDir, imageName)] : []),
        "--",
        prompt,
      ];

      const run = await limiter.run(() =>
        runCli({
          binary,
          args,
          stdin: "",
          timeoutMs,
          source,
          files,
          readFiles: ["last.txt"],
        }),
      );
      if (run.notFound) throw new AiError("NOT_CONFIGURED", cliMissing(binary));
      if (run.timedOut) throw new AiError("UPSTREAM", cliTimedOut(timeoutMs));

      const events = parseJsonLines(run.stdout);
      const failure = codexFailure(events);
      if (failure) throw failure;

      const completed = [...events].reverse().find((event) => event.type === "turn.completed");
      const raw = completed?.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      const usage: Usage = {
        inputTokens: raw?.input_tokens ?? 0,
        outputTokens: raw?.output_tokens ?? 0,
      };
      if (run.exitCode !== 0) {
        throw new AiError("UPSTREAM", "La CLI de Codex terminó con error.");
      }
      const last = run.files["last.txt"];
      if (last === undefined) {
        throw new AiError("BAD_OUTPUT", "Codex no devolvió una respuesta final.", usage);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(last);
      } catch {
        throw new AiError("BAD_OUTPUT", "La respuesta final no es JSON.", usage);
      }
      if (!outputMatchesSchema(request.schema, parsed)) {
        throw new AiError("BAD_OUTPUT", "La salida no cumple el esquema pedido.", usage);
      }
      return {
        output: parsed,
        usage,
        model: options.model ?? "codex-default",
        stopReason: "stop",
        provider: CODEX_SUBSCRIPTION,
        billing: "subscription",
      };
    },
  };
}

function parseJsonLines(stdout: string): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const line of stdout.split("\n")) {
    const text = line.trim();
    if (!text) continue;
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === "object") events.push(value as Record<string, unknown>);
    } catch {
      // Línea que no es JSON: se ignora.
    }
  }
  return events;
}
