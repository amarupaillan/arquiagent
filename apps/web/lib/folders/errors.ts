import "server-only";

import { PlanError } from "../plans/errors";

/** Las tablas y la columna llegan con la migración 20261226120000: antes, la base no las conoce. */
export const isNotThere = (code: string | undefined): boolean =>
  code === "PGRST205" || code === "PGRST204" || code === "42P01" || code === "42703";

export function refusal(error: { code?: string }): PlanError {
  if (isNotThere(error.code)) {
    return new PlanError(503, "FOLDERS_NOT_READY", "Los proyectos todavía no están activados.");
  }
  if (error.code === "42501") {
    return new PlanError(403, "FORBIDDEN", "Su cuenta no puede cambiar esto.");
  }
  return new PlanError(
    503,
    "DB_UNAVAILABLE",
    "No pude hacerlo. Revise la conexión y pruebe de nuevo.",
  );
}
