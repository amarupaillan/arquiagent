/** IVA de Chile: la cotización va en CLP + IVA 19% (CONTEXT.md). */
export const IVA = 0.19;
export const MAX_PRICE = 1_000_000_000;

/** $1.250.000, sin depender del idioma del servidor. */
export function pesos(amount: number): string {
  const digits = String(Math.abs(Math.round(amount))).replace(/\B(?=(\d{3})+$)/g, ".");
  return `${amount < 0 ? "-" : ""}$${digits}`;
}

/** Con signo, para lo que cambió: +$250.000. */
export const change = (amount: number): string => `${amount > 0 ? "+" : ""}${pesos(amount)}`;

/**
 * Lo que se escribe como precio: "1.250.000", "$ 1250000". `null`: vacío. `undefined`: no se
 * entiende. "1.5" y "1.250,50" no se adivinan: en pesos no hay decimales.
 */
export function readPesos(text: string): number | null | undefined {
  const clean = text.replace(/[\s$]/g, "");
  if (clean === "") return null;
  if (!/^(\d{1,3}(\.\d{3})+|\d+)$/.test(clean)) return undefined;
  const amount = Number(clean.replaceAll(".", ""));
  return amount <= MAX_PRICE ? amount : undefined;
}
