import { jsonError } from "./http.ts";

/**
 * Control de acceso (falla cerrado). La organización y el proyecto salen SIEMPRE de
 * la sesión verificada por el puerto, nunca del cuerpo ni de la query de la petición.
 *
 * El puerto con la sesión real es `auth/plan-port.ts`; lo usa `/api/transcribe`. `/api/interpret`,
 * de las pantallas en pausa, sigue con `services.auth` en null: responde 503 y no procesa nada.
 */
export interface AuthorizedScope {
  orgId: string;
  userId: string;
}

export type AuthDecision =
  { ok: true; scope: AuthorizedScope } | { ok: false; reason: "unauthenticated" | "forbidden" };

export interface AuthPort {
  /** Verifica la sesión de la petición y que el usuario pueda actuar sobre `projectId`. */
  authorize(request: Request, projectId: string): Promise<AuthDecision>;
}

export type GateResult = { ok: true; scope: AuthorizedScope } | { ok: false; response: Response };

/** Puerta de acceso para las rutas. Cualquier fallo del puerto se trata como denegado. */
export async function gate(
  auth: AuthPort | null,
  request: Request,
  projectId: string,
): Promise<GateResult> {
  if (!auth) {
    return {
      ok: false,
      response: jsonError(
        503,
        "AUTH_NOT_CONFIGURED",
        "El acceso no está configurado. La ruta queda cerrada.",
      ),
    };
  }
  let decision: AuthDecision;
  try {
    decision = await auth.authorize(request, projectId);
  } catch {
    return {
      ok: false,
      response: jsonError(503, "AUTH_UNAVAILABLE", "No se pudo verificar la sesión."),
    };
  }
  if (!decision.ok) {
    return decision.reason === "forbidden"
      ? { ok: false, response: jsonError(403, "FORBIDDEN", "No tienes acceso a este proyecto.") }
      : { ok: false, response: jsonError(401, "UNAUTHORIZED", "Inicia sesión para continuar.") };
  }
  return { ok: true, scope: decision.scope };
}
