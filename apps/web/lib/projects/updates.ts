// Una escritura cuenta como hecha solo si RLS devolvió exactamente una fila.
// Sin `.select()`, un UPDATE bloqueado por RLS vuelve sin error y con 0 filas: eso NO es éxito.
export function updatedExactlyOne(rows: readonly unknown[] | null | undefined): boolean {
  return Array.isArray(rows) && rows.length === 1;
}
