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
