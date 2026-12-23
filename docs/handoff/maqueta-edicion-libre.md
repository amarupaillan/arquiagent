# Traspaso: `maqueta-edicion-libre`

Escrito el 2026-12-23, 00:10, para seguir en Claude Code Cloud. **El código está a medio camino (WIP): compila en papel, pero todavía no se corrió la mayoría de las pruebas.** En el iMac la instalación de dependencias tardó más de 40 minutos por el disco y se cortó una vez por red.

## Objetivo

Que el asistente de la maqueta y el panel Propiedades puedan cambiar cualquier pieza por dentro, en lenguaje natural o a mano, sin una lista cerrada de cambios. La rama `maqueta-materiales-pisos` (MacBook) hace los materiales, las terminaciones y los pisos. El contrato entre las dos es [`docs/partes/componentes-editables.md`](../partes/componentes-editables.md).

## Lo que pidió Amaru

- 23:09. El asistente debe poder modificar **cualquier** componente en lenguaje natural, no con reglas preestablecidas: modelo de componentes abierto (tipo, medidas, material, acabado, variantes); la IA propone datos validados y la geometría se regenera; si algo no se puede dibujar, se aproxima y se dice. Se mantiene propuesta → Está bien / Deshacer, versión, y sincronía con el plano 2D y la librería. Por texto y voz. El modelo más barato que lo haga bien, con el costo por cambio anotado. Prueba obligatoria: repisa sólida de acero inoxidable → rejilla con las mismas medidas, más 5 casos de cocina industrial.
- 23:12. «De tres repisas pasa a cuatro», «lavamanos de cobre», «la primera repisa rejilla, la segunda acero inoxidable, la última solo ganchitos para poner bandeja». Un componente es un árbol de partes editables.
- 23:14. Falla real del chat: «Gris claro, pero con palmetas de 20x20» → «Pintura gris claro en el piso.»; «No aparece» → «No le entendí…»; «Puedes poner un pavimento porcelanato gris oscuro con palmeta 20x20.» → «Porcelanato gris 60 × 60 en el piso.»; «No, que sea el formato 20x20» → «¿Cuál de estas?» sin opciones a la vista; «Ok» → «No le entendí…». Aplicar a los componentes: parámetros libres, nunca aplicar algo a medias sin decirlo, memoria de la conversación, opciones siempre visibles. Con una prueba de ese estilo sobre una repisa.
- 23:16. Etiquetas en la librería (certificado de marca, propio, generado por la IA); buscar primero en la librería al armar la maqueta y guardar lo nuevo sin duplicar; lo certificado no se modifica y se ofrece otro modelo o una copia propia; editar algo propio guarda una variante. **La migración se escribe y no se aplica.**
- 23:46. «En las propiedades tienen que dividirse los componentes dentro de los componentes. Una repisa va a tener distintos componentes, las bandejas, los pilares, todas las uniones, esas cosas también se tienen que poder editar. (…) si es un muro, va a tener grosor, material, pintura, revestimiento, va a tener las ventanas, si es que hay ventanas o no, desagüe si hay desagüe, ventilación si hay ventilación, y va a depender del componente... no un modelo de machine learning, sino quizás un algoritmo simple.» Fichas de muro, repisa/estantería, mesón, lavaplatos, campana y una genérica. Desagüe y ventilación solo como propiedades marcables (ubicación y diámetro). Los equipos de marca, en solo lectura.
- 23:47. «Una mesa va a tener muchos componentes. Va a tener las patas, la repisa, quizás hay hendiduras también. Si es, por ejemplo, la freidora, eso pasa a equipos y no lo puedo editar. Pero van a haber distintos tipos de freidoras. Entonces, si aprieto la freidora, me van a aparecer las opciones también, de freidoras aparte.» Ficha de mesa, y lista de otros modelos del mismo tipo para cambiar con un toque manteniendo la posición.
- 00:05. Mover el trabajo a la nube conservando ramas y cambios pendientes, sin merges.

**Reglas suyas:** solo esta rama; sin PR ni merge a `main` hasta que lo diga; no aplicar migraciones ni tocar la base real; preguntar antes de instalar algo del sistema; subagentes Opus y una revisión independiente antes de terminar. El reporte final se puede leer en una llamada: abre con dos líneas (qué funciona, qué falta de Amaru).

## Hecho

| Qué | Dónde | Estado |
|---|---|---|
| Esquema de partes y orden `set_component` | `ops-schema/src/component.ts`, `plan-contract/src/commands.ts` | con commit |
| Cambio de una pieza por partes, con bloqueo de marca | `plan-core/src/resolve/component.ts`, `part-names.ts`, `edit-words.ts` | escrito, pruebas sin correr |
| Ficha por tipo de pieza (mesa, estantería, lavafondos, campana, muro, genérica) | `plan-core/src/piece-form.ts` | escrito, sin pruebas |
| Geometría por partes: rejilla con varillas reales, ganchos, correderas | `scene-core/src/component/**`, `parts.ts` | en curso (subagente) |
| Intérprete con IA: lee la frase, comprueba partes y números, reintenta | `apps/web/lib/understand/component*.ts`, enganchado en `route.ts` y en la ruta `orden` | escrito, pruebas sin correr |
| Memoria, «ok» y opciones visibles | `apps/web/components/plan/workspace.tsx` | escrito, sin probar |
| Etiquetas, componentes propios y búsqueda en la librería | `apps/web/lib/library/**`, `supabase/migrations/20261222160000_library_tags.sql` (**sin aplicar**), `docs/partes/libreria-etiquetas.md` | en curso (subagente) |
| Panel Propiedades con el árbol y «Otros modelos» | `apps/web/components/plan/properties.tsx` | recién encargado (subagente) |

## Falta

1. Instalar, y pasar `tsc`, `vitest`, `eslint` y `prettier` en `ops-schema`, `plan-contract`, `plan-core`, `scene-core` y `apps/web`. En `plan-core/tests/part.test.ts` queda una expectativa con el texto antiguo de los productos de marca.
2. Regenerar lo derivado del esquema: `op.schema.json`, los esquemas de `plan-contract` y los modelos de Python (`packages/ops-schema/python`, necesita `uv`).
3. Geometría: uniones (`joint`), hendiduras (`shape.cut`) y bocas de desagüe y ventilación en los muros.
4. El asistente todavía no edita los nodos del muro: `component-talk.ts` descarta las frases de muros. Falta dejar pasar desagüe, ventilación, revestimiento y construcción.
5. Terminar el panel Propiedades.
6. Medir Haiku, Sonnet y Opus con al menos 6 casos (la repisa a rejilla y cinco más) y anotar el costo por cambio.
7. Actualizar `componentes-editables.md` (fichas, muros, `cut`, uniones), `ESTADO.md` y `LEARNINGS.md`.
8. Probar en modo demostración, revisión independiente con Opus, arreglos y reporte.

## Decisiones

- Árbol de tres niveles: pieza → grupo (`shelf`) → parte (`shelf_2`). Se guarda solo lo que se aparta de lo normal. Los niveles se cuentan desde abajo.
- `catalog_id` marca un producto real y lo bloquea (`isLocked`). Lo propio y lo generado usa `library_id`.
- El panel y el asistente producen la misma orden, `set_component`. El servidor recalcula siempre las operaciones.
- El texto de lo que cambió sale de los datos, nunca de lo que dice la IA. Lo que no se pudo va en `missing` y se muestra.
- La IA empieza por Haiku (`AI_MODEL_COMMAND`); el reintento puede ir a otro modelo con `AI_MODEL_COMMAND_RETRY`.
- Desagües, ventilaciones y hendiduras son partes agregadas con `shape`: no hay un esquema aparte. Al agregarlas quedan marcadas como supuestas.

## Cómo probar

```sh
pnpm install --frozen-lockfile
(cd packages/plan-core && pnpm vitest run tests/component.test.ts tests/part.test.ts)
(cd packages/scene-core && pnpm vitest run)
(cd apps/web && pnpm vitest run tests/understand tests/library && pnpm typecheck)
ARQUIAGENT_DEMO=1 ARQUIAGENT_DEMO_AI=real pnpm --filter @arquiagent/web dev
```

Sin `apps/web/.env.local` la app corre en modo demostración. Con `ARQUIAGENT_DEMO_AI=real` usa la IA de verdad; sin eso, los cambios de piezas por frase no se entienden, porque los lee la IA.
