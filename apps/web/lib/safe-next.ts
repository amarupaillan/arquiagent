// Origen ficticio para resolver la ruta igual que lo hará el navegador o `new URL(next, origin)`.
const PROBE_ORIGIN = "http://ruta-interna.invalid";

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Solo rutas internas ("/algo"). Evita redirecciones abiertas a otros sitios. Además de los prefijos,
 * resuelve la ruta: el parser de URL quita tab y saltos de línea, y "/\t/x" terminaría en "//x".
 * Devuelve la ruta ya normalizada (ruta, consulta y fragmento).
 */
export function safeNext(value: string | null | undefined, fallback = "/proyectos"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  if (hasControlCharacters(value)) return fallback;
  let resolved: URL;
  try {
    resolved = new URL(value, PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (resolved.origin !== PROBE_ORIGIN) return fallback;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}
