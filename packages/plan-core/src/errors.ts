/** Códigos estables de error de `apply` e `invert`. */
export type PlanErrorCode =
  | "INVALID_OP"
  | "INVALID_ENTITY"
  | "ID_EXISTS"
  | "NOT_FOUND"
  | "REF_IN_USE"
  | "ZERO_LENGTH"
  | "OPENING_OUT_OF_WALL"
  | "OPENING_OVERLAP"
  | "SOFFIT_DEGENERATE"
  | "DIM_DEGENERATE"
  | "DIM_REF_FIXED"
  | "DIM_CANNOT_CLOSE"
  | "UNDO_STALE";

export interface PlanError {
  code: PlanErrorCode;
  /** Explicación en español (Chile), apta para mostrar al arquitecto. */
  message: string;
  /** Índice de la operación que falló, si aplica. */
  opIndex?: number;
}

export type NoticeCode =
  /** La pieza ya no puede seguir a su muro: se soltó y quedó donde estaba. */
  | "DETACHED"
  /** Se fue su equipo: el punto sigue ahí, sin servir a nadie. */
  | "SERVICE_LOOSE"
  /** Se borró el muro en que estaba. */
  | "SERVICE_GONE"
  /** Su muro se acortó: quedó en la punta. */
  | "SERVICE_MOVED"
  /** Se fue la canaleta hacia la que caía el piso. */
  | "FLOOR_LEVELLED";

/** Algo que la persona debe saber de un cambio que sí se aplicó. */
export interface PlanNotice {
  code: NoticeCode;
  message: string;
  ids: string[];
}

/** `notices` solo viene cuando hay algo que avisar. */
export type Result<T> =
  { ok: true; value: T; notices?: PlanNotice[] } | { ok: false; error: PlanError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });

/**
 * Error interno que las funciones de aplicación lanzan y `apply` convierte en
 * `Result`. No escapa de la API pública: nunca se deja escapar una excepción.
 */
export class PlanFailure extends Error {
  readonly code: PlanErrorCode;

  constructor(code: PlanErrorCode, message: string) {
    super(message);
    this.name = "PlanFailure";
    this.code = code;
  }
}

export const fail = (code: PlanErrorCode, message: string): PlanFailure =>
  new PlanFailure(code, message);
