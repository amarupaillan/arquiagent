# Traspaso: `maqueta-edicion-libre`

Escrito el 2026-12-23. Empezó en el iMac y se terminó en la nube. **Funciona en pruebas y en la demostración; falta medirlo con la IA de verdad y probarlo en el iPad.**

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

| Qué | Dónde |
|---|---|
| Esquema de partes y orden `set_component` | `ops-schema/src/component.ts`, `plan-contract/src/commands.ts` |
| Cambio de una pieza, puerta, ventana o muro por partes, con bloqueo de marca | `plan-core/src/resolve/component.ts`, `part-names.ts`, `edit-words.ts` |
| Ficha por tipo de pieza, sin IA | `plan-core/src/piece-form.ts` |
| Geometría por partes: rejilla con varillas reales, ganchos, correderas, uniones, hendiduras, muros | `scene-core/src/component/**`, `parts.ts` |
| Asistente: lee la frase, comprueba partes y números, reintenta; también muros | `apps/web/lib/understand/component*.ts` |
| Memoria de la conversación, «ok» y opciones visibles | `apps/web/components/plan/workspace.tsx` |
| Etiquetas, componentes propios y búsqueda en la librería | `apps/web/lib/library/**`, `docs/partes/libreria-etiquetas.md` |
| Propiedades con el árbol de partes y «Otros modelos» | `apps/web/components/plan/component-sheet.tsx` |

Revisión independiente hecha: encontró 11 fallas y están arregladas. Las más serias: casillas que desaparecían al desmarcarlas, tubos dibujados fuera de la pieza, frases de pintura de muros que se quedaban sin respuesta y un producto de marca que se podía cambiar por otro camino.

Migración escrita y **sin aplicar**: `supabase/migrations/20261222170000_library_tags.sql`.

## Falta

1. Medir Haiku, Sonnet y Opus con la repisa a rejilla y cinco casos más, y anotar el costo por cambio. En la nube no hay claves: las pruebas usan respuestas fijas.
2. Probar en el iPad.
3. Unir con `maqueta-materiales-pisos`: ahí están el cobre y el resto de los materiales. Sin ella, «de cobre» queda guardado y se avisa que el catálogo todavía no lo tiene.
4. Las frases seguidas de Propiedades se juntan en un aviso largo, y corregir la medida de una hendidura dice otra vez «agregada».
5. Dibujar desagües y ventilaciones en el plano 2D y en el DXF, y distinguir las dos caras de un muro.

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
(cd packages/plan-core && pnpm vitest run)
(cd packages/scene-core && pnpm vitest run)
(cd apps/web && pnpm vitest run tests/understand tests/library tests/component-sheet.test.ts && pnpm typecheck)
ARQUIAGENT_DEMO=1 ARQUIAGENT_DEMO_AI=real pnpm --filter @arquiagent/web dev
```

Sin `apps/web/.env.local` la app corre en modo demostración. Con `ARQUIAGENT_DEMO_AI=real` usa la IA de verdad; sin eso, los cambios de piezas por frase no se entienden, porque los lee la IA.
