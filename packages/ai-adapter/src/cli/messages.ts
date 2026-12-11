/** Mensajes fijos de los proveedores por CLI. Nunca incluyen salida de la CLI ni prompts. */
export const SERVERLESS_NOT_CONFIGURED =
  "La IA por suscripción solo corre en el servidor de trabajo con la CLI con sesión iniciada; no está disponible en Vercel.";

export function cliMissing(binary: string): string {
  return `No se encontró la CLI \`${binary}\` en el PATH del servidor de trabajo.`;
}

export const CLI_TIMEOUT_MS = 120_000;

export function cliTimedOut(timeoutMs: number): string {
  return `La CLI superó el tiempo máximo de ${Math.round(timeoutMs / 1000)} s.`;
}
