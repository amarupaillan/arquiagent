# Traspaso: render-modal-realista

Estado al 2026-12-23, 00:50 (Chile). Parte de `main` en `16c03b5`. El encargo con sus criterios (AC-1 a AC-9) está en `docs/partes/render-realista.md`.

## Pedidos de Amaru (por voz, 2026-12-22, 23:35 a 23:38, retransmitidos por T3 Code)

> "el render actualmente es solamente una vista de ángulo de la maqueta. Entonces lo que necesitamos es que el render en verdad sea realista y cargue las texturas correctas... sin que se renderice en la máquina local del iPad."

> "mi papá empieza a poner las texturas... que la barra de la derecha aparezca acero inoxidable, aunque no se refleje en la maqueta tan HD 4K, pero que se entienda y que después, cuando aparezca render, te haga confirmar y que todo esté correcto y ahí te manda el render... techo, luces, esas cosas actualmente no están funcionando bien... hacer funcionar el sistema de modal."

Decidió no comprar equipos y usar Modal. El 2026-12-23 decidió seguir en Claude Code Cloud, conservando ramas y cambios pendientes, sin merges.

## Objetivo

1. Propiedades dice el material y el acabado de cada parte, por su nombre.
2. Techo (altura, tipo, mostrar u ocultar) y luces editables (tipo, posición, temperatura), usadas en el render.
3. Pantalla de confirmación con piezas, materiales, techo, luces, cámara y tamaño. Solo "Confirmar" lo manda.
4. Render realista en Modal, con costo y tiempo medidos. La foto vuelve a Renders con su plano y su versión.
5. Estado del render en la app, sin bloquear el iPad.

## Reglas vigentes del encargo

- Solo esta rama. Sin PR ni merge a `main` hasta que Amaru diga. El push autorizado es el de esta rama.
- Modal: no crear cuentas, no poner tarjetas ni gastar. Todo listo y probado en local con un respaldo, y decirle exactamente qué falta.
- No instalar cosas del sistema sin preguntar. No aplicar migraciones (esta parte no necesita ninguna). No tocar la app en vivo (puerto 3000) ni la demo del 3461.
- No leer archivos `.env*`. Las variables se documentan en el README.
- Otras ramas en paralelo, que no se reescriben: `maqueta-materiales-pisos` (catálogo de 57 materiales, `plan.finishes`, `plan.zones`), `maqueta-edicion-libre` y `lapiz-marcar-seleccion`. Los ids de material son texto.
- Una revisión independiente antes de terminar, y otra de seguridad por la llave, el gasto y las rutas nuevas.
- El informe final abre con dos líneas de resultado: puede leerse en una llamada.

## Hecho

| Qué | Dónde | Comprobado |
|---|---|---|
| Luces en el plano, con deshacer | `packages/ops-schema`, `plan-contract`, `plan-core/src/lights.ts` | Pruebas |
| Luminarias, luz real y las supuestas | `packages/scene-core/src/lamps.ts` | Pruebas |
| De qué es cada parte, y dónde se cambia | `packages/scene-core/src/described.ts` | Pruebas |
| Propiedades: materiales, forma del techo y luces | `apps/web/components/scene/made.ts`, `made-of.tsx` | Pruebas y navegador |
| Techo que se muestra y se esconde | `components/scene/desk-scene.tsx`, `packages/scene-view` | Navegador |
| Lista para confirmar, estado y pantalla Renders | `components/renders`, `render-view.tsx` | Navegador, también en tamaño de iPad |
| Pedidos, tope, motores y rutas | `apps/web/lib/renders`, `app/api/planos/[id]/renders` | Pruebas; un render completo desde la app |
| Exportador de la escena | `packages/scene-render/src/bundle.ts`, `glb.ts` | Pruebas y renders |
| Render con Blender Cycles 5.3.1 | `services/render-worker/src/render_worker` | Pruebas y fotos en el MacBook |
| Publicación en Modal | `services/render-worker/modal_app.py`, `door.py` | La puerta, con pruebas y sin Modal. **Nunca se ha publicado** |

Render de punta a punta en el MacBook M2, solo con el procesador: 1280 × 1042 en 6 min 9 s.

Otro en Claude Code Cloud (Linux, 4 núcleos, con otras tareas a la vez), pedido desde la pantalla en modo demostración: 1280 × 1072 en 10 min 20 s. Quedó en Renders con su plano y su versión.

Hubo una revisión independiente y otra de seguridad. Lo que encontraron está corregido. Quedan dos cosas aceptadas: el tope supone una sola app andando, y una cuenta puede usar todo el tope del mes.

## Falta

1. Conectar Modal y mandar el primer render: medir costo y tiempo reales, comprobar el 401 sin llave y que cancelar corta el cobro.
2. Probar en el iPad de verdad.
3. Que el dueño apruebe D60.
4. Más fotos: vidrio de cerca y un 3D real de la librería.
5. La tarjeta gráfica del Mac (Metal): pasó más de 3 minutos compilando y no se ha visto terminar.

## Para la sesión que conecte Modal

- Otra sesión avisó (2026-12-23) que el dueño agregó `MODAL_TOKEN_ID` y `MODAL_TOKEN_SECRET` al entorno Default de la nube, y que la cuenta tiene USD 1 de crédito. La sesión que escribió esto partió antes y no las ve. Nunca se imprimen ni se copian.
- Publicar o mandar un render gasta: se le pregunta antes al dueño.
- Con la tarjeta de hoy (L40S), un pedido puede costar hasta unos USD 0,55. Para gastar menos en la prueba, poner una más barata en `GPU` y bajar `MOST_SECONDS` y `RENDER_SECONDS` en `modal_app.py`, y cambiar a la vez el precio y los segundos de `apps/web/lib/renders/engine.ts`. Con `RENDER_MONTHLY_CAP_USD=1` la app respeta el crédito.
- Esas dos variables sirven para publicar. La app necesita además `MODAL_RENDER_URL` y la llave de la puerta (`MODAL_KEY`, `MODAL_SECRET`), que son otras.
- Comprobar que la red del entorno deja salir a Modal (`api.modal.com` y la dirección `.modal.run`).

## Al unir con `maqueta-materiales-pisos`

Esa rama guarda las terminaciones en el plano (`plan.finishes`, `plan.zones`) y las lee con `sceneOf(plan)`. Va a chocar en `workspace.tsx`, `desk-scene.tsx`, `finishes.ts` y `materials.ts`.

- `useFinishes(planId)` pasa a ser `sceneOf(plan)`. Se usa en `made-of.tsx`.
- `putFinish`, `takeFinish` y `SceneHandle.finish` pasan a ser una orden del plano con `finish.set`. La lista `steps` sobra: el deshacer es el del plano.
- El servidor puede leer `sceneOf(plan)` en vez de recibir `scene`: así tampoco las terminaciones vienen de la pantalla.
- El exportador ya lee cualquier id de material en texto. Si un material nuevo tiene fotografía, se agrega en `PHOTOGRAPHED` (`bundle.ts`).

## Decisiones tomadas

- **Motor: Blender Cycles**, el mismo programa en Modal y en el computador. Sigue la luz de forma física, acepta los GLB de la librería y no cobra licencia. Curva AgX sin estilo encima: sin LUTs.
- **La escena se arma en el servidor, no en el iPad.** El iPad manda versión, terminaciones, cámara y tamaño; el plano sale de la base. Es menos trabajo para el iPad y nadie puede mandar otro plano. Se aparta de la letra del pedido ("el iPad exporta la escena"): hay que decírselo a Amaru.
- **No se pasa solo de Modal al computador**: uno cuesta y el otro lo deja lento.
- **El tope aparta lo más caro posible antes de mandar** y después lo cambia por el costo aproximado. USD 10 al mes si no se dice otro. Si la app se cae, cuenta lo más caro; si se cancela, el tiempo desde que se mandó.
- **Luces en el plano**, no en la maqueta: tienen versión y deshacer. Un plano sin luces no lleva el campo. Uno con luces no lo abre una versión anterior de la app.
- Un recinto con una luz propia, aunque esté apagada, ya no tiene luces supuestas.
- El vacío sobre un cielo falso no se modela, y las luces no salen en el PDF ni en el DXF.

## Cómo probar

```bash
pnpm install --frozen-lockfile
pnpm --filter "./packages/*" typecheck && pnpm --filter "./packages/*" test
cd services/render-worker
uv sync                      # baja Blender como módulo, cerca de 800 MB
uv run pytest
PYTHONPATH=src uv run python -m render_worker.cli escena.bundle --out foto.jpg \
  --sky ../../apps/web/public/estudio/patio.hdr --device cpu --seconds 60
```

`escena.bundle` sale de `node packages/scene-render/src/bundle-cli.ts`, que recibe por la entrada estándar un JSON con `plan`, `scene`, `camera`, `width`, `height`, `surfaces` (la carpeta `apps/web/public/estudio`) y `models`.

## Lo que se le pide a Amaru

Paso a paso en `services/render-worker/README.md`: cuenta en modal.com, tope de la cuenta, publicar, llave y las variables en `apps/web/.env.local`.
