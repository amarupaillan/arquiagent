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
4. **Identidad de org y proyecto.** `/api/interpret` y `/api/transcribe` toman `org_id` y `project_id` del
   cuerpo o de la query. En producción deben salir de la sesión (W09, RLS). **Decidir** antes de exponer la ruta.

## Decisiones del dueño

5. **Clave de voz.** El encargo menciona `DEEPGRAM_API_KEY`, pero `.env.example` ya define `STT_API_KEY` con
   `STT_PROVIDER=deepgram`. Se usó `STT_API_KEY` y no se agregó otra variable. **Confirmar el nombre.**
6. **Precio de Deepgram.** No está verificado. Se agregó `STT_USD_PER_MINUTE` vacío en `.env.example`. Sin precio,
   cada transcripción se guarda con `usd = 0` y proveedor `deepgram(precio-pendiente)`. **Definir el precio real.**
7. **Modelo de Deepgram.** Se usa `nova-3` por defecto. **Verificar** que atienda español (`language=es`).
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
- El ajuste de geometría se valida otra vez con `plan-core`. Si el resultado ajustado no valida, se conserva la
  propuesta sin ajustar, ya validada.

## Fuera de W13 (no implementado)

- Aprendizaje por aceptación (`accepted`, `edited`, `rejected`) de A5. Requiere persistencia.
- Medición de p95 real y de costo real con croquis. Sin banco no hay números.
- Panel de métricas y tope de presupuesto (`budget`, A14).
