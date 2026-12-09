# Banco de pruebas W03 (interpretación de croquis)

Arnés de regresión de `/api/interpret` (PLAN.md A5). **El banco aún no existe**: faltan los
30 croquis del arquitecto (pregunta Q7 en `docs/DECISIONS.md`). Sin banco, la prueba
`tests/evals/w03.test.ts` se salta con el mensaje "BANCO W03 AUSENTE".

## Formato esperado

```
apps/web/evals/banco-w03/
  manifest.json          { "version": 1, "cases": [{ "id", "file", "recorded" }] }
  croquis/<id>.json      { "id", "strokes": [{ "id", "points": [{x,y}] }], "doc": Doc, "transcript"?, "selected_id"?, "expected_ops": Op[] }
  respuestas/<id>.json   { "output": <salida de propose_interpretation>, "usage": { "inputTokens", "outputTokens" }, "model"? }
```

- Coordenadas en mm. `doc` sigue la forma de `Doc` de `@arquiagent/plan-core`.
- `respuestas/` es la salida del modelo grabada una vez (costo único). La regresión normal
  corre con esas grabaciones y no gasta nada. Re-grabar con la API real es un paso manual
  aparte y nunca corre en CI.

## Metas (A5)

- Aceptación sin editar: al menos 85 % (un croquis es aceptado si `status = proposal` y sus ops
  son iguales a `expected_ops`).
- p95 de latencia menor que 3 000 ms.
- Costo medio menor que USD 0,01 por intención.

Lógica: `metrics.ts`. Carga: `loader.ts`. Formato: `format.ts`.
