import { AiError, type AiProvider, type ObjectRequest, type ObjectResponse } from "../types.ts";

/** Una respuesta programada: un objeto de salida o un error (AiError) que se lanza. */
export type ScriptedReply =
  | { output: unknown; usage?: { inputTokens: number; outputTokens: number }; model?: string }
  | { error: AiError };

export interface FakeAiOptions {
  /** Respuestas en orden. Cada llamada consume una. Si se agotan, la llamada falla con UPSTREAM. */
  replies: ReadonlyArray<ScriptedReply>;
  name?: string;
}

export interface FakeAiProvider extends AiProvider {
  /** Peticiones recibidas, en orden (para asertar prompts y esquemas). */
  readonly calls: ObjectRequest[];
}

/** Proveedor simulado para tests. No hace red y no cobra nada. */
export function createFakeAiProvider(options: FakeAiOptions): FakeAiProvider {
  const queue = [...options.replies];
  const calls: ObjectRequest[] = [];
  return {
    name: options.name ?? "fake",
    calls,
    async generateObject(request: ObjectRequest): Promise<ObjectResponse> {
      calls.push(request);
      const next = queue.shift();
      if (!next) {
        throw new AiError("UPSTREAM", "El proveedor simulado no tiene más respuestas.");
      }
      if ("error" in next) {
        throw next.error;
      }
      return {
        output: next.output,
        usage: next.usage ?? { inputTokens: 0, outputTokens: 0 },
        model: next.model ?? request.model,
        stopReason: "tool_use",
      };
    },
  };
}
