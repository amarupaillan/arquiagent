/** Respuesta de error uniforme: { error: { code, message } }. Nunca incluye secretos. */
export function jsonError(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}
