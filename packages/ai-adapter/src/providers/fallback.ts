import {
  AiError,
  type AiProvider,
  type Billing,
  type ObjectRequest,
  type ObjectResponse,
} from "../types.ts";

/**
 * Principal con respaldo SOLO ante `USAGE_LIMIT` (límite de la suscripción). Cualquier otro
 * error del principal se propaga: un respaldo no debe ocultar una falla técnica ni cobrar de
 * otra cuenta sin motivo. La respuesta lleva `fallbackFrom` para que el libro lo registre.
 */
export function withUsageLimitFallback(primary: AiProvider, fallback: AiProvider): AiProvider {
  const billing: Billing =
    primary.billing === "subscription" && fallback.billing === "subscription"
      ? "subscription"
      : "metered";
  return {
    name: primary.name,
    billing,
    async generateObject(request: ObjectRequest): Promise<ObjectResponse> {
      try {
        return await primary.generateObject(request);
      } catch (error) {
        if (!(error instanceof AiError) || error.code !== "USAGE_LIMIT") throw error;
        const response = await fallback.generateObject(request);
        return {
          ...response,
          provider: response.provider ?? fallback.name,
          billing: response.billing ?? fallback.billing ?? "metered",
          fallbackFrom: primary.name,
        };
      }
    },
  };
}
