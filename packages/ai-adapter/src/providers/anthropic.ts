import Anthropic from "@anthropic-ai/sdk";

import {
  AiError,
  imagesOf,
  type AiProvider,
  type ObjectRequest,
  type ObjectResponse,
} from "../types.ts";

/** Cliente mínimo que usa el adaptador; permite inyectar uno falso en tests (sin red). */
export interface AnthropicMessagesClient {
  messages: {
    create(params: Record<string, unknown>): Promise<AnthropicMessageLike>;
  };
}

interface AnthropicMessageLike {
  model: string;
  stop_reason: string | null;
  content: ReadonlyArray<{ type: string; name?: string; input?: unknown }>;
  usage: { input_tokens: number; output_tokens: number };
}

export interface AnthropicProviderOptions {
  apiKey?: string;
  /** Cliente inyectado (tests). Si falta, se crea con la clave. */
  client?: AnthropicMessagesClient;
}

/**
 * Proveedor Anthropic detrás de `AiProvider`. La salida estructurada se fuerza
 * con una herramienta cuyo `input_schema` es el JSON Schema pedido.
 * Sin clave y sin cliente inyectado responde NOT_CONFIGURED (sin llamar a nada).
 */
export function createAnthropicProvider(options: AnthropicProviderOptions): AiProvider {
  let client: AnthropicMessagesClient | undefined = options.client;
  const resolveClient = (): AnthropicMessagesClient => {
    if (client) return client;
    if (!options.apiKey) {
      throw new AiError("NOT_CONFIGURED", "Falta ANTHROPIC_API_KEY.");
    }
    client = new Anthropic({ apiKey: options.apiKey }) as unknown as AnthropicMessagesClient;
    return client;
  };

  return {
    name: "anthropic",
    async generateObject(request: ObjectRequest): Promise<ObjectResponse> {
      const api = resolveClient();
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

      let response: AnthropicMessageLike;
      try {
        response = await api.messages.create({
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          messages: [{ role: "user", content }],
          tools: [
            {
              name: request.toolName,
              description: "Devuelve la interpretación estructurada.",
              input_schema: request.schema,
            },
          ],
          tool_choice: { type: "tool", name: request.toolName },
        });
      } catch {
        // No se propaga el mensaje del SDK: puede contener datos de la petición.
        throw new AiError("UPSTREAM", "El proveedor de IA devolvió un error.");
      }

      const block = response.content.find(
        (item) => item.type === "tool_use" && item.name === request.toolName,
      );
      const usage = {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
      if (!block) {
        // Se conservan los tokens: la llamada costó aunque la salida sea inválida.
        throw new AiError("BAD_OUTPUT", "La respuesta no trae la herramienta esperada.", usage);
      }
      return {
        output: block.input,
        usage,
        model: response.model,
        stopReason: response.stop_reason,
      };
    },
  };
}
