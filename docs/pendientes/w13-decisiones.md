# W13 · Decisiones pendientes

Etiqueta: **Decisiones pendientes**. Lo que sigue no lo pudo resolver el agente de W13 sin el dueño, o
depende de otro paquete. Ninguna de estas decisiones cambia `docs/DECISIONS.md`.

## Bloqueos y dependencias

1. **Banco de pruebas W03 ausente.** No existe rama `w03` en origin ni carpeta `apps/web/evals/banco-w03/`.
   Falta la pregunta Q7 (30 croquis del arquitecto). Mientras tanto, `tests/evals/w03.test.ts` se salta con el
   mensaje "BANCO W03 AUSENTE". Formato y runner listos en `apps/web/evals/w03/README.md`.
2. **Persistencia.** `interpret_intent`, `ai_proposal` y `cost_ledger` no existen en este repo (la migración
   viene de W09, rama `w09-db-rls`, PR #7, abierta). Hoy se usan almacenes en memoria detrás de las interfaces
   `InterpretStore` y `CostLedgerWriter`.
3. **Columnas de tokens y latencia en `cost_ledger`.** `docs/DATA_MODEL.md` solo tiene `usd`, `source`, `provider`
   y `ref`. Mientras tanto, tokens y latencia van en `ref` (JSON) y en la propuesta. **Decidir** si se agregan
   columnas explícitas `input_tokens`, `output_tokens`, `latency_ms` (requiere cambiar DATA_MODEL, no DECISIONS).
4. **Control de acceso. Resuelto para la voz el 2026-12-22:** `/api/transcribe` usa la sesión real (`lib/auth/plan-port.ts`); `/api/interpret` sigue cerrada. Antes las rutas `/api/interpret` y `/api/transcribe` quedan
   **cerradas (503 AUTH_NOT_CONFIGURED)** porque `services.auth` es null: no existe aún el mecanismo de sesión
   (email y contraseña, RLS de W09). La organización sale siempre de la sesión autorizada (`AuthPort` en
   `apps/web/lib/auth.ts`), nunca del cuerpo ni de la query. Decisión: (a) mantener fail-closed hasta W09, o
   (b) implementar un `AuthPort` provisional. Recomendado: (a). Sin decisión, no hay despliegue.
   Tests: `tests/auth.test.ts` y casos de 401, 403, 503 en `tests/interpret/http.test.ts` y `tests/transcribe.test.ts`.

## Decisiones del dueño

5. **Clave de voz. Resuelto el 2026-12-22 (D58): `STT_API_KEY`.** El encargo menciona `DEEPGRAM_API_KEY`, pero `.env.example` ya define `STT_API_KEY` con
   `STT_PROVIDER=deepgram`. Se usó `STT_API_KEY` y no se agregó otra variable. **Confirmar el nombre.**
6. **Precio de Deepgram.** No está verificado. Se agregó `STT_USD_PER_MINUTE` vacío en `.env.example`. Sin precio,
   cada transcripción se guarda con `usd = 0` y proveedor `deepgram(precio-pendiente)`. **Definir el precio real.**
7. **Modelo de Deepgram.** Se usa `nova-3` por defecto. **Verificar** que atienda español (`language=es`).
7b. **Entrenamiento y retención de Deepgram (bloqueante de despliegue).** Cada petición lleva `mip_opt_out=true`.
    Según la documentación de Deepgram (developers.deepgram.com/trust-security/your-data), eso excluye el audio
    del programa de mejora de modelos y da retención cero del audio y de la transcripción; la metadata y los
    registros de uso sí se conservan. Esto se confirmó desde la documentación, no con una cuenta real. Falta:
    confirmar que el plan contratado lo permite, firmar el acuerdo de tratamiento de datos, y decidir cómo se
    cumple la regla de PLAN.md A15 (recortes guardados 30 días para depurar). Hoy el código no guarda audio.
8. **Versión del SDK de Anthropic.** Se fijó `@anthropic-ai/sdk@1.18.0` (publicada 2026-12-07). Las 1.19.0 y 1.20.0
   salen del registro hace menos de la antigüedad mínima de pnpm. pnpm propuso agregar una excepción en
   `minimumReleaseAgeExclude`; **no se aceptó**. **Confirmar** si se quiere una excepción para usar una versión más nueva.
9. **Grabaciones reales.** `tests/fixtures/interpret/replies.json` es **sintético, escrito a mano**. No hubo ni
   habrá llamadas pagadas en W13. Grabar respuestas reales cuesta dinero: **aprobar** una grabación única con tope,
   y solo después con los croquis del W03.
10. **Vocabulario "cruz".** El preclasificador detecta una cruz como trazo que se cruza a sí mismo, o como dos
    trazos rectos que se cortan. **Confirmar** con el arquitecto (Q7) si "cruz" significa otra cosa.
11. **Tolerancias fijas.** Puntos: 20 mm (`DEFAULT_SNAP_TOLERANCE_MM` de plan-core). Ángulos: 5° a 0/45/90°.
    Rotación de equipos: 5°. Redondeo: 10 mm. Muro a trazo: 1.500 mm de distancia máxima. PLAN.md no fija estas
    cifras; **confirmar**.

## Decisiones de diseño tomadas (revisables)

- El preclasificador y el ajuste viven en `apps/web/lib/interpret/`, no en un paquete nuevo: el mapa de
  AGENTS.md no lista uno para geometría de croquis.
- Con confianza menor que 0,6 y sin pregunta del modelo, se pregunta con dos opciones construidas en código:
  "Aplicar la propuesta" y "Dejar como nota".
- El "reintento" de A5 usa `AI_MODEL_RETRY` (Sonnet 5.5, D19). Hay como máximo dos llamadas por intención.
- El ajuste de geometría se valida otra vez con `plan-core`. Si el resultado ajustado no valida, la propuesta
  pasa a nota con `adjust_error.code = ADJUST_FAILED`. Nunca se devuelven operaciones sin ajustar.
- Rejilla (decisión: rechazar, no emitir fuera de rejilla). Cada componente de un muro nuevo se redondea a
  10 mm (x = longitud·|cos|, y = longitud·|sin|), así que, si el ancla es de la rejilla, el extremo es de la rejilla y
  el ángulo 0/45/90° queda exacto. Un muro cuyo ancla existente del plano está fuera de la rejilla de 10 mm NO se
  emite: la propuesta pasa a nota con `adjust_error.code = ADJUST_OFF_GRID`. Los muros que se pegan a un extremo del
  mismo lote se anclan a él. Lo que sí es cierto: todo extremo de muro emitido está en la rejilla de 10 mm; lo que
  no está en la rejilla se rechaza.
  Precisión: solo el ancla existente fuera de rejilla se rechaza (ADJUST_OFF_GRID). Un extremo nuevo que no
  queda alineado a 0/45/90° se redondea a la rejilla de 10 mm sin aviso (`alignSegment` y `roundPt` en
  `adjust.ts`). **Decisión pendiente del dueño:** rechazar también esos extremos no alineables en vez de
  redondearlos. No se cambió en esta ronda.
- Ajuste sin validar: ningún fallo del ajuste vuelve a operaciones crudas. Si el ajuste no valida, la propuesta
  pasa a nota con `adjust_error.code = ADJUST_FAILED` y el mensaje de plan-core. En opciones de pregunta, la opción
  que no ajusta se descarta.
- project_id: UUID estricto (8-4-4-4-12 hexadecimal). Vacío, malformado o de más de 36 caracteres → 400 antes del
  control de acceso, sin llamar al proveedor ni a la voz.
- Idempotencia del libro: cada llamada lleva `request_id` (UUID). El libro hace upsert por `request_id`. En Postgres
  (W09) debe ser UNIQUE. El reintento de escritura usa la misma clave, así que un insert confirmado seguido de
  timeout deja una sola fila.
- Si el libro de costos falla en una llamada fallida (BAD_OUTPUT), también se lanza COST_LEDGER_FAILED con el costo real y el código original (`original_code` en la respuesta). No se oculta el fallo.
- Si el libro de costos falla tras una llamada exitosa: se reintenta una vez; si sigue fallando, se lanza
  `COST_LEDGER_FAILED` con el costo real. No se registra una fila de costo cero ni se reintenta la llamada.

## Fuera de W13 (no implementado)

- Credencial de Firecrawl MCP: la entrada `firecrawl-mcp` de `versions.lock.md` es preexistente en main y no se
  tocó. Revisar en su paquete de origen.

- Aprendizaje por aceptación (`accepted`, `edited`, `rejected`) de A5. Requiere persistencia.
- Medición de p95 real y de costo real con croquis. Sin banco no hay números.
- Panel de métricas y tope de presupuesto (`budget`, A14).

## Bloqueante de despliegue: costos que no quedaron en el libro

- Si el libro falla tras una llamada exitosa o fallida (modelo o voz), la respuesta es 500 COST_LEDGER_FAILED con
  `original_code` cuando el proveedor lo dio (en voz, STT, `original_code` es siempre null), y se emite un log estructurado `cost_ledger_failed` con: request_id,
  provider, model, purpose, input_tokens, output_tokens, usd, original_code. El log nunca lleva el prompt, el audio
  ni la transcripción, ni datos personales.
- Hasta que exista persistencia (W09), esos `usd` se conciliarán a mano desde el log. **Bloquea el despliegue**
  hasta que W09 persista el libro con UNIQUE(request_id).
