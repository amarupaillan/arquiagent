/** Metros con coma, como se anotan en el croquis: 5,20. Con milímetros sueltos, tres decimales. */
export function metres(mm: number): string {
  const digits = Math.abs(mm / 10 - Math.round(mm / 10)) < 0.05 ? 2 : 3;
  return (mm / 1000).toFixed(digits).replace(".", ",");
}

export const squareMetres = (value: number): string => `${value.toFixed(1).replace(".", ",")} m²`;

/** Una distancia como se dice en obra: "8 mm", "10 cm", "1,20 m". */
export function distanceText(mm: number): string {
  const value = Math.round(Math.abs(mm));
  if (value < 10) return `${value} mm`;
  if (value < 1000) return `${String(value / 10).replace(".", ",")} cm`;
  return `${metres(value)} m`;
}
