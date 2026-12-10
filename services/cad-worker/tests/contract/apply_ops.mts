// Comprobación de contrato (W31): las operaciones que propone el importador de PDF deben pasar
// el esquema zod de `packages/ops-schema` y aplicarse sin error sobre `packages/plan-core`.
// Lee un arreglo JSON de operaciones por stdin y escribe un resumen JSON por stdout.
// Código de salida: 0 si todo aplica; 1 si una op no valida, si la entrada está mal formada o si
// `apply` falla. En los tres casos stdout trae una línea JSON con `ok: false` y el motivo.
// Se ejecuta con: node --experimental-strip-types apply_ops.mts < ops.json
import { readFileSync } from "node:fs";

import { apply, emptyDoc } from "../../../../packages/plan-core/src/index.ts";
import { Op } from "../../../../packages/ops-schema/src/index.ts";

// Conserva la estructura del error: un PlanError ({ code, message, opIndex }) se serializa tal cual;
// una excepción (p. ej. un ZodError) se resume en { name, message }.
function fail(error: unknown): void {
  const detail = error instanceof Error ? { name: error.name, message: error.message } : error;
  process.stdout.write(JSON.stringify({ ok: false, error: detail }));
  process.exitCode = 1;
}

try {
  const raw: unknown[] = JSON.parse(readFileSync(0, "utf8"));
  const ops = raw.map((item) => Op.parse(item));
  const result = apply(emptyDoc(), ops);
  if (!result.ok) {
    fail(result.error);
  } else {
    const doc = result.value;
    process.stdout.write(
      JSON.stringify({
        ok: true,
        walls: Object.keys(doc.walls).length,
        openings: Object.keys(doc.openings).length,
      }),
    );
    process.exitCode = 0;
  }
} catch (error) {
  fail(error);
}
