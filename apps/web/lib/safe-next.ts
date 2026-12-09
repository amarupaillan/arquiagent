/** Solo rutas internas ("/algo"). Evita redirecciones abiertas a otros sitios. */
export function safeNext(value: string | null | undefined, fallback = "/proyectos"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return fallback;
  }
  return value;
}
