# Traspaso: render-modal-realista

Estado al 2026-12-23, 00:05 (Chile). Parte de `main` en `16c03b5`. El encargo con sus criterios (AC-1 a AC-9) está en `docs/partes/render-realista.md`.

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
| Luces en el plano: `Luminaire`, `light.add`, `light.set`, `light.delete`, deshacer y diferencias | `packages/ops-schema`, `plan-contract`, `plan-core/src/lights.ts` | Pruebas y tipos en verde |
| Luminarias: tipos, color por temperatura, luz real en lúmenes, las supuestas cuando nadie puso, y pasarlas al plano | `packages/scene-core/src/lamps.ts` | Pruebas en verde |
| De qué es cada parte, con nombre en español y dónde se cambia | `packages/scene-core/src/described.ts` | Pruebas en verde |
| Visor: `showCeiling`, luminarias encendidas con su color. Vista en vivo y foto rápida con las mismas luces | `packages/scene-view/src/viewer.ts`, `studio.ts` | Tipos, lint y pruebas; falta mirarlo en un navegador |
| Exportador de la escena (GLB, texturas, luces, cámara) | `packages/scene-render/src/bundle.ts`, `glb.ts`, `bundle-cli.ts` | Usado en renders de verdad; faltan sus pruebas |
| Programa de render con Blender Cycles 5.3.1 | `services/render-worker/src/render_worker` | 33 pruebas de lo que recibe; dos fotos en el procesador del MacBook |
| Publicación en Modal, con llave, tope de tiempo, sin reintentos y una tarjeta a la vez | `services/render-worker/modal_app.py` | Solo que carga. **Nunca se ha publicado ni corrido en Modal** |
| Servidor: pedidos, seguimiento, tope mensual, motores Modal y local, rutas | `apps/web/lib/renders`, `apps/web/app/api/planos/[id]/renders` | **Recién escrito: sin tipos, pruebas ni uso** |

Mediciones en el MacBook M2, solo con el procesador y con otros trabajos corriendo a la vez: cocina completa de 720 × 480 en 107 s, cortada por tiempo, con 866 MB de memoria. Preparar la escena demora entre 4 y 10 s y pesa 11 MB. No hay medición en Modal.

## Falta

1. Servidor: revisar tipos y lint; probar pedido, repetido, dos a la vez, tope, cancelar, reinicio, otra organización, sin sesión y sin permiso. El patrón está en `apps/web/tests/photos/photos.test.ts`.
2. Pantallas: materiales, techo y luces en `components/plan/properties.tsx`; botón "Mostrar techo" en `desk-scene.tsx` (hay que exponerlo en `MaquetaHandle`); confirmación y estado en `render-view.tsx`; renders en curso en la página Renders. Dejar "Foto" como "Foto rápida". "Saca una foto" por voz abre la confirmación si hay motor.
3. Las terminaciones viven en `localStorage` (`components/scene/finishes.ts`). Propiedades y la confirmación tienen que leerlas por un solo punto, para cambiarlo por `sceneOf(plan)` cuando llegue la rama de materiales.
4. Pruebas de `bundle.ts` y `glb.ts`; una de la maqueta con productos de la librería.
5. Mirar más fotos: con ventana, luces cálidas, vidrio y un 3D de la librería. Comparar el brillo (`MIDDLE`, recién bajado de 0,62 a 0,57).
6. La tarjeta gráfica del Mac (Metal): el primer uso pasó más de 3 minutos compilando y no se ha visto terminar. Por eso el respaldo usa el procesador.
7. Documentos: `RENDER_GPU.md` (dice que Runpod es el principal; D45 ya eligió Modal), `DECISIONS.md` (decisión nueva, propuesta), `ESTADO.md`, `versions.lock.md`, README de `render-worker`, y las variables de abajo.
8. Lint, tipos, pruebas, `build`, el semgrep de `Security`, un recorrido en modo demostración en otro puerto y con su propia carpeta, y las dos revisiones.

## Decisiones tomadas

- **Motor: Blender Cycles**, el mismo programa en Modal y en el computador. Sigue la luz de forma física, acepta los GLB de la librería y no cobra licencia. Curva AgX sin estilo encima: sin LUTs.
- **La escena se arma en el servidor, no en el iPad.** El iPad manda versión, terminaciones, cámara y tamaño; el plano sale de la base. Es menos trabajo para el iPad y nadie puede mandar otro plano. Se aparta de la letra del pedido ("el iPad exporta la escena"): hay que decírselo a Amaru.
- **No se pasa solo de Modal al computador**: uno cuesta y el otro lo deja lento.
- **El tope aparta lo más caro posible antes de mandar** y después lo cambia por el costo aproximado. USD 10 al mes si no se dice otro. Si la app se cae, cuenta lo más caro.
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

1. Una cuenta en modal.com con medio de pago.
2. El tope de la cuenta (*workspace budget*) en modal.com/settings/usage, por ejemplo USD 10. Es el que corta de verdad; el de la app es el primero.
3. `modal deploy modal_app.py` desde `services/render-worker`, que entrega una dirección `https://….modal.run`.
4. Un *proxy auth token* en modal.com/settings/proxy-auth-tokens.
5. En `apps/web/.env.local`, nunca en git: `RENDER_ENGINE=modal`, `MODAL_RENDER_URL`, `MODAL_KEY`, `MODAL_SECRET` y, si quiere otro tope, `RENDER_MONTHLY_CAP_USD`.
