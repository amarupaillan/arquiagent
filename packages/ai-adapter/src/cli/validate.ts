import Ajv, { type ValidateFunction } from "ajv";

/**
 * Valida la salida de un CLI contra el JSON Schema pedido. Sin `strict`: los esquemas vienen
 * de Zod y pueden traer palabras clave que Ajv no conoce; eso no debe bloquear la validación.
 */
const ajv = new Ajv({ strict: false, allErrors: false });
const compiled = new WeakMap<object, ValidateFunction>();

export function outputMatchesSchema(schema: Record<string, unknown>, data: unknown): boolean {
  let validate = compiled.get(schema);
  if (!validate) {
    validate = ajv.compile(withoutDollarSchema(schema));
    compiled.set(schema, validate);
  }
  return validate(data) === true;
}

export function withoutDollarSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...schema };
  delete copy.$schema;
  return copy;
}
