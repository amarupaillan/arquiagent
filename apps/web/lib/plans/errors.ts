/** Error con un mensaje que la persona puede leer y el código HTTP que corresponde. */
export class PlanError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PlanError";
    this.status = status;
    this.code = code;
  }
}

/** La base no esconde un plano en la papelera: lo tiene que decir la app. */
export const inTrash = (): PlanError =>
  new PlanError(409, "TRASHED", "Este plano está en la papelera. Recupérelo para seguir con él.");

export const isInTrash = (error: unknown): error is PlanError =>
  error instanceof PlanError && error.code === "TRASHED";
