/** project_id debe ser un UUID estricto (8-4-4-4-12, hexadecimal). Cualquier otra cosa se rechaza. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Devuelve el project_id si es un UUID válido; null si falta, está vacío o es inválido. */
export function parseProjectId(raw: string | null | undefined): string | null {
  if (!raw || raw.length !== 36) return null;
  return UUID_RE.test(raw) ? raw : null;
}
