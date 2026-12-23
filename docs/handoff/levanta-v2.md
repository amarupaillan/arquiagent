# Levanta v2 · Traspaso

2026-12-23. Para quien siga este trabajo en Claude Code Cloud. El plan completo está en [`docs/levanta-v2/plan.md`](../levanta-v2/plan.md); la sección 10 resume lo comprobado.

**En una frase:** las partes están conectadas en `levanta-v2-integracion` y una pieza inventada las recorre todas; nada se ha probado con fotos reales, con COLMAP real, en un teléfono ni contra el Supabase del proyecto.

**2026-12-23, tarde:** `levanta-v2-integracion` quedó al día con `claude/nifty-sagan-v4eh6o` (9f8155e). La migración cambió de número, de `20261222160000` a `20261223160000`, y la decisión de Levanta pasó de D59 a **D61**, porque los dos estaban repetidos. Su paquete va después de la etapa 0. La guía para el primer celular de verdad está en [`prueba-real.md`](../levanta-v2/prueba-real.md).

## Las ramas

**Para seguir, partir de `levanta-v2-integracion`**, que une las siete y agrega la conexión. Las siete salen de `main` en `16c03b5`. Están en GitHub sin PR ni merge.

| Rama | Commit | Qué trae | Estado | Falta |
|---|---|---|---|---|
| `levanta-v2-plan` | el de este archivo | Plan, encargos, `packages/scan-contract` | Listo | – |
| `levanta-v2-escala` | `ed27e09` | `packages/scale-engine` | Revisada y corregida | Medidas de una pieza real |
| `levanta-v2-formato` | `09aa51f` | Lector v2 en `apps/web` (Levantamientos) | Revisada y corregida | Aviso en el DXF fuera de la hoja «Lámina» |
| `levanta-v2-sculta` | `5d334ad` | `packages/scan-model`: geometría → Opus 5.6 → Sculta | Revisada y corregida. Una llamada real a Opus con la cocina inventada | Fotos reales; probar una corrección escrita con el modelo real |
| `levanta-v2-base-de-datos` | `eed338d` | Migración `20261223160000_levanta_scan.sql` | Revisada y corregida. **Sin aplicar** | Permiso para aplicarla; probar contra Storage real la regla que deja subir el GLB |
| `levanta-v2-reconstruccion` | `ed560a9` | `services/model-worker` | Revisada y corregida | COLMAP real y fotos reales; bajar los avisos de más |
| `levanta-v2-captura` | `7968ab5` | `apps/levanta` (Expo SDK 58). Sale de `levanta-v2-escala` y la incluye | Revisada y corregida. Subida apagada | Abrirla en iPhone y Android; conectar la subida |

Las correcciones de la revisión las comprobó el orquestador con las pruebas y leyendo los cambios principales; no hubo una segunda revisión independiente.

**Límite conocido de la reconstrucción.** En 448 piezas inventadas que no se usaron para ajustar, ninguna equivocada salió sin aviso. Avisa de más: 1 de cada 4 piezas buenas sin espejos, y casi todas las que tienen espejos. Entre las piezas de ajuste queda una equivocada sin aviso (`L mixed 106`).

## Cómo unirlas

Ya están unidas en `levanta-v2-integracion`. Se unieron en este orden: plan, escala, formato, sculta, base de datos, reconstrucción, captura. Una a la vez.

- **Único choque: `versions.lock.md`.** `levanta-v2-captura` y `levanta-v2-reconstruccion` agregan una tabla al final. Se resuelve dejando **las dos** tablas, solo quitando las marcas del conflicto.
- `levanta-v2-reconstruccion` no trae `cfeb454` (ids solo en minúscula en `scan-contract`). Llega sola al unir `levanta-v2-plan` primero.
- Todas juntas, en una copia temporal con `main`, pasaron tipos, lint y pruebas. Después solo cambiaron documentos y una exclusión de `ruff`.

## Cómo quedaron conectadas

| Paso | Dónde | Estado |
|---|---|---|
| App → base | `apps/levanta/src/logic/scans.ts` | Escrito y **cerrado con llave**: `PHOTOS_APPROVED` en `src/platform/account.ts` |
| Base → worker | `services/model-worker/src/model_worker/jobs.py` | Escrito |
| Geometría → Opus y Sculta | `recognise.py` y `packages/scan-model/scripts/recognise.ts` | Escrito y **apagado**: `SCAN_AI=off`. Anota cada llamada en `cost_ledger` |
| Medida → tamaño real | `packages/scale-engine/src/survey.ts` | Lo reconocido se multiplica por el tamaño real |
| Resultado → ArquiAgent | `saveSize` en `scans.ts` | Escribe `scale_version` y `survey_version` (versión 2), que ya lee Levantamientos |

También: las fotos llevan solo la marca de que están derechas, y la app explica `HEIC_PHOTO`, `MIRRORED_PHOTO` y los trabajos caídos.

**Para prenderlo, en orden:** aplicar la migración; exponer el esquema `levanta` en Supabase; `PHOTOS_APPROVED = true` y las variables de la app; instalar COLMAP y correr el worker; si se aprueba la IA, `SCAN_AI=claude-cli`.

**Lo que sigue, solo diseñado:** reconocer equipos y cruzar con el plano real, en [`equipos-y-cruce.md`](../levanta-v2/equipos-y-cruce.md).

**Lo que falta conectar** está en la sección 10 del [plan](../levanta-v2/plan.md): hoja carta, GLB a tamaño real y confirmar equipos.

## Decisiones abiertas de Amaru

Subir estas ramas no aprueba ninguna.

1. **COLMAP:** instalar `pycolmap` 4.2.1 en su Mac. Gratis y recomendado. Modal queda apagado, de respaldo; no crear cuenta. Ver [`donde-corre.md`](../levanta-v2/donde-corre.md).
2. **Fotos e IA:** guardar las fotos y mandarlas a la IA. Propuesta: borrarlas al aprobar el levantamiento, salvo las que él elija. Hasta entonces, solo piezas inventadas o fotos públicas con licencia.
3. **Lista de 20 a 30 equipos,** marca y modelo: [`equipos-a-sembrar.md`](../levanta-v2/equipos-a-sembrar.md).
4. **Tocar esquinas dudosas** en las fotos, como paso extra. No está construido; conviene esperar a la primera pieza real.
5. **Aplicar la migración** `20261223160000`. Va después de `20261223120000` (planos DWFx y SVG) y, si ya está, de `20261223150000` (cuentas de proveedores).

Tomadas en el camino y que puede cambiar: con tamaño provisional no se pasa a plano; la voz parte prendida; la primera medida pregunta si el muro más largo daría menos de 1 m o más de 20 m.

## Lo que en la nube es distinto

- **Sculta no está en el repo.** Hay que tener la 0.4.6 e indicarla con `SCULTA_BIN`, apuntando a `bin/sculta.mjs`. Sin ella, las pruebas del 3D se **saltan**: un verde sin Sculta no prueba el 3D. Es GPL-3.0, siempre como proceso aparte.
- **Opus** se probó con la sesión de Claude del Mac de Amaru. En la nube puede no estar o cobrarse aparte.
- **COLMAP y un teléfono real** no se pueden probar ahí. Las pruebas de la cola necesitan `ARQUIAGENT_TEST_DATABASE_URL` con un PostgreSQL 17 de prueba; sin él se saltan.
- **Variables, solo por nombre:** `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_LEVANTA_UPLOADS` (apagada), `DATABASE_URL`, `SCAN_STORAGE_URL`, `SCAN_STORAGE_KEY`, `SCAN_AI` (apagada). Los valores no van en git.

## Comprobar

```sh
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
uv run ruff check . && uv run mypy
uv run pytest services/model-worker
uv run python services/model-worker/tests/many_rooms.py 52000 7 5   # cerca de 1 minuto
```

## Reglas que siguen

- Sin merge, sin aplicar migraciones y sin escribir en Supabase hasta que Amaru lo apruebe.
- Quien revisa una parte no es quien la escribió.
- Ninguna foto de clientes, clave ni `.env` en git.
- El código mide, Opus entiende: ningún número del modelo sale de la vista de la IA.
- Primero probar una pieza real; después, construir más.
