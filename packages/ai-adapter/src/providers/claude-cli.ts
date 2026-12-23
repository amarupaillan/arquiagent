import { runCli } from "../cli/run.ts";
import { sharedLimiter } from "../cli/limiter.ts";
import {
  cliMissing,
  cliTimedOut,
  CLI_TIMEOUT_MS,
  SERVERLESS_NOT_CONFIGURED,
} from "../cli/messages.ts";
import { outputMatchesSchema } from "../cli/validate.ts";
import {
  AiError,
  imagesOf,
  type AiProvider,
  type ObjectRequest,
  type ObjectResponse,
  type Usage,
} from "../types.ts";

export const CLAUDE_SUBSCRIPTION = "claude-subscription" as const;

export interface ClaudeCliOptions {
  /** Binario. Por defecto `claude` (del PATH). */
  binary?: string;
  timeoutMs?: number;
  /** Entorno del proceso padre (para la lista blanca y VERCEL). Por defecto `process.env`. */
  source?: Readonly<Record<string, string | undefined>>;
  /** Forzar modo serverless (pruebas). Por defecto, VERCEL=1 en `source`. */
  serverless?: boolean;
}

type Event = Record<string, unknown> & { type?: unknown };

function parseEvents(stdout: string): Event[] {
  const events: Event[] = [];
  for (const line of stdout.split("\n")) {
    const text = line.trim();
    if (!text) continue;
    try {
      const value: unknown = JSON.parse(text);
      if (value && typeof value === "object") events.push(value as Event);
    } catch {
      // Líneas que no son JSON se ignoran: no se reenvían ni se registran.
    }
  }
  return events;
}

/**
 * Clasifica por campos estructurados que escribe la CLI, nunca por texto: el usuario puede
 * escribir "límite de uso" en un croquis y eso no debe activar el respaldo.
 */
function classifyFailure(events: Event[]): AiError | null {
  const assistantErrors = events
    .filter((event) => event.type === "assistant")
    .map((event) => event.error);
  if (assistantErrors.includes("authentication_failed")) {
    return new AiError(
      "NOT_CONFIGURED",
      "La CLI de Claude no tiene sesión iniciada. Ejecuta `claude` en el servidor de trabajo y completa el inicio de sesión.",
    );
  }
  const result = events.find((event) => event.type === "result");
  const limited =
    assistantErrors.includes("rate_limit") ||
    (result?.is_error === true && result.api_error_status === 429);
  if (limited) {
    return new AiError("USAGE_LIMIT", "La suscripción de Claude alcanzó su límite de uso.");
  }
  return null;
}

/**
 * Proveedor `claude-cli` (D44): `claude -p` sin herramientas (`--tools ""`), sin servidores MCP,
 * sin sesión persistente y sin la configuración personal del dueño (`--setting-sources ""`): sus
 * plugins, hooks y CLAUDE.md cambiaban cómo respondía la app. Las imágenes viajan por stdin como bloques, nunca como ruta.
 * La salida se fuerza con `--json-schema` y se valida de nuevo aquí.
 */
export function createClaudeCliProvider(options: ClaudeCliOptions = {}): AiProvider {
  const binary = options.binary ?? "claude";
  const timeoutMs = options.timeoutMs ?? CLI_TIMEOUT_MS;
  const source = options.source ?? process.env;
  const serverless = options.serverless ?? source.VERCEL === "1";
  const limiter = sharedLimiter("claude");

  return {
    name: CLAUDE_SUBSCRIPTION,
    billing: "subscription",
    async generateObject(request: ObjectRequest): Promise<ObjectResponse> {
      if (serverless) throw new AiError("NOT_CONFIGURED", SERVERLESS_NOT_CONFIGURED);

      const content: Array<Record<string, unknown>> = [];
      for (const image of imagesOf(request)) {
        content.push({
          type: "image",
          source: {
            type: "base64",
            media_type: image.mediaType,
            data: image.base64,
          },
        });
      }
      content.push({ type: "text", text: request.prompt });
      const stdin = `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;

      const args = [
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--model",
        request.model,
        "--system-prompt",
        request.system,
        "--json-schema",
        JSON.stringify(request.schema),
        "--no-session-persistence",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--tools",
        "",
        ...(request.effort ? ["--effort", request.effort] : []),
      ];

      const run = await limiter.run(() =>
        runCli({ binary, args: () => args, stdin, timeoutMs, source }),
      );
      if (run.notFound) throw new AiError("NOT_CONFIGURED", cliMissing(binary));
      if (run.timedOut) throw new AiError("UPSTREAM", cliTimedOut(timeoutMs));

      const events = parseEvents(run.stdout);
      const failure = classifyFailure(events);
      if (failure) throw failure;

      const result = [...events].reverse().find((event) => event.type === "result");
      if (!result) {
        throw new AiError("UPSTREAM", "La CLI de Claude no devolvió resultado.");
      }
      const raw = result.usage as
        | {
            input_tokens?: number;
            output_tokens?: number;
            cache_creation_input_tokens?: number;
            cache_read_input_tokens?: number;
          }
        | undefined;
      // Incluye la caché: son tokens de entrada aunque se cobren distinto en la suscripción.
      const usage: Usage = {
        inputTokens:
          (raw?.input_tokens ?? 0) +
          (raw?.cache_creation_input_tokens ?? 0) +
          (raw?.cache_read_input_tokens ?? 0),
        outputTokens: raw?.output_tokens ?? 0,
      };
      if (result.is_error === true) {
        throw new AiError("UPSTREAM", "La CLI de Claude terminó con error.");
      }
      if (result.structured_output === undefined) {
        throw new AiError("BAD_OUTPUT", "La respuesta no trae la salida estructurada.", usage);
      }
      if (!outputMatchesSchema(request.schema, result.structured_output)) {
        throw new AiError("BAD_OUTPUT", "La salida no cumple el esquema pedido.", usage);
      }
      const modelUsage = result.modelUsage as Record<string, unknown> | undefined;
      return {
        output: result.structured_output,
        usage,
        model: modelUsage ? (Object.keys(modelUsage)[0] ?? request.model) : request.model,
        stopReason: typeof result.stop_reason === "string" ? result.stop_reason : null,
        provider: CLAUDE_SUBSCRIPTION,
        billing: "subscription",
      };
    },
  };
}
