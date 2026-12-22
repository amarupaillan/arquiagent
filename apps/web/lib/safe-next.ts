import { HOME_PATH } from "./auth/access";

// Origen ficticio para resolver la ruta igual que lo hará el navegador o `new URL(next, origin)`.
const PROBE_ORIGIN = "http://internal-path.invalid";

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Solo rutas internas ("/algo"). Evita redirecciones abiertas a otros sitios. Además de los prefijos,
 * resuelve la ruta igual que el navegador: el parser de URL quita tab y saltos de línea ("/\t/x") y
 * resuelve los segmentos "." y ".." ("/.//x"); los dos casos terminarían en "//x", que es otro sitio.
 * Devuelve la ruta ya normalizada (ruta, consulta y fragmento), nunca una que empiece con "//".
 */
export function safeNext(value: string | null | undefined, fallback = HOME_PATH): string {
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
  const path = `${resolved.pathname}${resolved.search}${resolved.hash}`;
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  return path;
}

/** URL de redirección sobre el origen de la petición; si `next` no es interna, usa `fallback`. */
export function sameOriginRedirect(
  value: string | null | undefined,
  origin: string,
  fallback = HOME_PATH,
): URL {
  const target = new URL(safeNext(value, fallback), origin);
  return target.origin === new URL(origin).origin ? target : new URL(fallback, origin);
}
