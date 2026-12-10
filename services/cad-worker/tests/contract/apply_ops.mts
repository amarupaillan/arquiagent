// Comprobación de contrato (W31): las operaciones que propone el importador de PDF deben pasar
// el esquema zod de `packages/ops-schema` y aplicarse sin error sobre `packages/plan-core`.
// Lee un arreglo JSON de operaciones por stdin y escribe un resumen JSON por stdout.
// Código de salida: 0 si `apply` tiene éxito; 1 si `apply` falla o si una op no valida (excepción).
// Se ejecuta con: node --experimental-strip-types apply_ops.mts < ops.json
import { readFileSync } from "node:fs";

import { apply, emptyDoc } from "../../../../packages/plan-core/src/index.ts";
import { Op } from "../../../../packages/ops-schema/src/index.ts";

const raw: unknown[] = JSON.parse(readFileSync(0, "utf8"));
const ops = raw.map((item) => Op.parse(item));
const result = apply(emptyDoc(), ops);
if (!result.ok) {
  process.stdout.write(JSON.stringify({ ok: false, error: result.error }));
  process.exitCode = 1;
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
