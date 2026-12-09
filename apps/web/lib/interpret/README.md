# lib/interpret

Interpretación de croquis (PLAN.md A5), usada por `POST /api/interpret`.

- `geometry.ts`, `preclassify.ts`: simplificación Ramer-Douglas-Peucker y clasificación sin IA (línea, rectángulo,
  arco, cruz, zigzag, cerrado). Además dice con qué muro se cruza cada trazo.
- `context.ts`, `prompt.ts`: contexto compacto (entidades dentro del recorte) y prompt del modelo.
- `model-output.ts`: esquema de la salida del modelo (ops de `@arquiagent/ops-schema`, `confidence`, `question`, `reading`).
- `adjust.ts`: ajuste de geometría (anclas, ángulos 0/45/90°, redondeo a 10 mm). El modelo decide QUÉ; el código decide DÓNDE.
- `pipeline.ts`: flujo de 7 pasos. Valida con `apply` de plan-core, reintenta una vez con el error como pista y
  devuelve propuesta, pregunta o nota. Nunca aplica cambios al plano.
- `store.ts`: intención y propuesta. En memoria hasta que exista la base (W09).
- `http.ts`: handler de la ruta. Valida la entrada con zod.

Pendientes: `docs/pendientes/w13-decisiones.md`.
