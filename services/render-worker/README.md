# services/render-worker

El render realista: recibe una escena, la calcula con Blender Cycles y devuelve la foto. El mismo programa corre en Modal (con tarjeta gráfica) y en el computador de la app (solo con el procesador, como respaldo).

| Archivo | Qué hace |
|---|---|
| `src/render_worker/bundle.py` | Lee lo que llega y rechaza lo que no se entiende, lo que pesa demasiado y todo 3D que pida abrir otro archivo |
| `src/render_worker/pictures.py` | El tamaño de una imagen sin abrirla |
| `src/render_worker/scene.py` | Arma la escena en Blender, mide la luz y saca la foto |
| `src/render_worker/door.py` | La puerta web: recibe pedidos y dice cómo van. No conoce Modal, así se prueba sin cuenta |
| `src/render_worker/cli.py` | La misma foto, en este computador |
| `tools/equipment.py` | Dibuja equipos genéricos desde sus medidas (`tools/README.md`) |
| `modal_app.py` | Lo que se publica en Modal: tarjeta, límites y llave |

Tiene su propio entorno (Python 3.13), porque cada versión de Blender como módulo sirve para una sola versión de Python.

## Probar en este computador

```bash
cd services/render-worker
uv sync                # baja Blender como módulo, cerca de 800 MB
uv run pytest
```

Con `RENDER_ENGINE=local` en `apps/web/.env.local`, la app ya lo usa: hasta 1280 píxeles por lado, sin costo, de a uno y con un máximo de 10 minutos.

## Conectar Modal

Lo hace el dueño: abre una cuenta, pone una tarjeta y puede gastar.

1. **Cuenta** en [modal.com](https://modal.com), con medio de pago.
2. **Tope de la cuenta.** En *Settings → Usage & billing*, el presupuesto del espacio de trabajo (*workspace budget*): USD 10. Va antes de publicar. Es el que corta de verdad; el de la app avisa antes y no manda.
3. **Entrar y publicar**, desde esta carpeta:

   ```bash
   uv sync --group modal
   uv run --group modal modal setup      # abre el navegador para entrar
   uv run --group modal modal deploy modal_app.py
   ```

   Al terminar escribe una dirección `https://….modal.run`.
4. **Llave de la puerta** (*proxy auth token*). En *Settings → Proxy auth tokens* se crea una. Son dos textos: uno empieza con `wk-` y el otro con `ws-`. El segundo se muestra una sola vez.
5. **En `apps/web/.env.local`**, que no va a git:

   ```
   RENDER_ENGINE=modal
   MODAL_RENDER_URL=https://….modal.run
   MODAL_KEY=wk-…
   MODAL_SECRET=ws-…
   RENDER_MONTHLY_CAP_USD=10
   ```

6. **Comprobar sin gastar.** Con la llave contesta `{"ok":true,…}`; sin ella tiene que contestar 401. Ninguna de las dos prende la tarjeta gráfica.

   ```bash
   curl -H "Modal-Key: $MODAL_KEY" -H "Modal-Secret: $MODAL_SECRET" "$MODAL_RENDER_URL/health"
   curl -i "$MODAL_RENDER_URL/health"
   ```

7. Reiniciar la app y mandar un solo render de tamaño Normal. Comparar lo que anotó la app con lo que cobró Modal, y corregir `docs/RENDER_GPU.md`.

Para apagarlo: `uv run --group modal modal app stop arquiagent-render`.

## Límites de lo que puede costar un pedido

Una tarjeta a la vez, cada pedido se calcula una sola vez aunque Modal lo parta de nuevo (`once.py`), 180 s para partir, 420 s para calcular, 20 s de espera antes de apagarse, y 4 núcleos con 16 GB como máximo. `apps/web/lib/renders/engine.ts` calcula con esos números lo más caro posible, y una prueba compara los segundos. Si cambia algo de eso, se cambia también ahí y se publica de nuevo: antes de cada foto la app compara con lo publicado, y si no calza no la manda. Lo que corta todo es el tope de la cuenta en Modal.
