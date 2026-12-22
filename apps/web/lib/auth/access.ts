// Reglas de acceso sin dependencias de Next ni de Supabase (se prueban con Vitest).
// Las usan proxy.ts, requireMember y las páginas de acceso.

/** Primera página con la sesión iniciada. */
export const HOME_PATH = "/inicio";

/** Página para quien tiene sesión pero no pertenece a ninguna organización. */
export const NO_ACCESS_PATH = "/sin-acceso";

// Rutas que no exigen sesión. Todo lo demás, incluida /sin-acceso, la pide.
const PUBLIC_PATHS = ["/ingresar", "/recuperar", "/restablecer"];
const PUBLIC_PREFIXES = ["/auth/"];

export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

export type AccessState = { hasUser: boolean; hasMembership: boolean };

/**
 * A dónde mandar a quien entra a una página de la app. Sin sesión, a ingresar; con sesión y sin
 * membresía, a /sin-acceso (mandarlo a ingresar era un bucle: el proxy lo devuelve al inicio).
 */
export function accessRedirect(state: AccessState): string | null {
  if (!state.hasUser) return "/ingresar";
  if (!state.hasMembership) return NO_ACCESS_PATH;
  return null;
}

/** Redirección del proxy según haya o no sesión. Null: la petición sigue. */
export function proxyRedirect(input: {
  hasUser: boolean;
  pathname: string;
  search: string;
}): string | null {
  if (!input.hasUser && !isPublicPath(input.pathname)) {
    return `/ingresar?next=${encodeURIComponent(`${input.pathname}${input.search}`)}`;
  }
  if (input.hasUser && input.pathname === "/ingresar") return HOME_PATH;
  return null;
}

/** Aviso de la página de ingreso según ?error=. Solo valores conocidos; nada del usuario se muestra. */
export function loginNotice(error: string | undefined): string | null {
  if (error === "enlace") {
    return "El enlace no es válido o ya venció. Pida uno nuevo: si era una invitación, a quien lo invitó; si era para cambiar la contraseña, en «Olvidé mi contraseña».";
  }
  return null;
}
