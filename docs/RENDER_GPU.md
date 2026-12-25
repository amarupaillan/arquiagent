# Sistema de render en GPU en la nube

> **Lo que rige hoy (2026-12-23).** El render realista va de a uno, cuando la persona lo confirma, y usa Modal (D45). No hay lotes, ni Runpod, ni `render_batch`. Lo que está más abajo desde "Diseño anterior" es el plan de lotes, en pausa (D50).

## Cómo funciona hoy

1. En el modo Render, **Render realista** abre una lista: piezas con sus materiales, techo, luces, cámara, tamaño y costo máximo. Cada línea lleva a corregirse. No se ha mandado nada.
2. **Confirmar y mandar** envía la versión del plano, las terminaciones, la cámara y el tamaño. El plano sale de la base, no de la pantalla.
3. El servidor (`apps/web/lib/renders`) aparta del tope lo más que puede costar, arma la escena (`packages/scene-render/src/bundle.ts`) y la manda.
4. `services/render-worker` la calcula con Blender Cycles.
5. La foto queda en la pantalla Renders con su plano, su versión y su maqueta. Mientras tanto se puede seguir trabajando o cerrar el iPad.

El paquete lleva formas (GLB), texturas, luces, cámara y materiales. No lleva el nombre del plano ni el del cliente, ni el texto de las piezas. En Modal el resultado queda guardado hasta 7 días.

## Por qué Blender Cycles

- Sigue la luz de forma física: rebotes, reflejos del acero, vidrio y luz del día por la ventana.
- Usa la curva AgX, sin LUTs ni estilo encima, y nada lo dibuja una IA: lo que sale es lo que hay en el plano.
- Abre los 3D de la librería y no cobra licencia.
- El mismo programa corre en Modal y en el computador, así que se prueba entero sin gastar.

Se descartó antes en el Mac por lento, no por calidad. En la nube eso cambia.

## Costo y tiempo

| Dónde | Tamaño | Tiempo | Costo | Estado |
|---|---|---|---|---|
| MacBook M2, solo procesador | 1280 × 1042, 160 rayos | 6 min 9 s | nada | **Medido** desde la app, de punta a punta |
| MacBook M2, solo procesador | 640 × 520, 96 rayos | 37 s | nada | **Medido** |
| Modal, T4 | 1920 × 1200, 1024 rayos | 4 min 28 s | USD 0,065 | **Medido**, con el cobro de Modal |
| Modal, T4 | 1920 × 1200, 128 rayos | 49 s | USD 0,015 | **Medido**, con el cobro de Modal |

Lo que se aparta por render es USD 0,20: 820 segundos de una T4 con 4 núcleos y 16 GB, a USD 0,00024 por segundo. Son 180 para partir, 420 para calcular y 20 antes de apagarse, más otra partida de 200. Un 4K debería demorar unos 4 minutos (**calculado**); falta medirlo.

**Por qué otra partida:** Modal puede quitar la máquina a medio camino y partir el pedido de nuevo, aunque diga `retries=0`; con tarjeta gráfica eso no se puede apagar ([documentación](https://modal.com/docs/guide/preemption)). `render_worker/once.py` anota cada pedido antes de calcular: la segunda vez se detiene y la foto queda como fallida. Lo que esto **no** asegura: si Modal quita la máquina dos veces, cada partida de más puede sumar hasta USD 0,05.

**Rayos por punto:** 128 en Normal y 4K, 64 en Borrador, siempre con limpieza de ruido. Medido con el procesador: 128 demoran 4 veces menos que 512 y solo pierden algo de detalle en los reflejos del vidrio. El Borrador sirve para mirar luz y cámara; en Modal ahorra poco, porque partir y apagarse se paga igual.

**Luz y acero** (`natural` en `services/render-worker`): acero cepillado calculado, paneles más suaves y sol por la ventana más grande. El sol es **supuesto**: el plano no dice dónde está el norte.

## Control del gasto

- **Tope mensual** de la app: USD 10, o lo que diga `RENDER_MONTHLY_CAP_USD`. Es uno para toda la app. Queda en `costs/renders.jsonl`.
- **Tope de la cuenta en Modal** (*workspace budget*): el que corta de verdad, pase lo que pase con un pedido. Se pone antes de publicar, en *Usage & Billing*.
- Antes de mandar se aparta lo más caro posible; al terminar se cambia por un costo aproximado, calculado con los segundos. No es la factura de Modal.
- El mismo pedido no se calcula dos veces, ni si se pierde la respuesta y se vuelve a mandar.
- Antes de mandar, la app comprueba que lo publicado en Modal tenga la tarjeta y los segundos con que saca la cuenta. Si no calzan, no manda la foto y lo dice.
- Si en 45 minutos no parte, la app lo saca de la cola: Modal intenta partir sin fin, y cada intento se paga. Así un pedido que no parte puede costar hasta unos USD 0,64 (45 minutos de tarjeta, **calculado**). Con la app apagada nadie lo saca: ahí solo corta el tope de la cuenta en Modal, y por eso va puesto antes de publicar.
- Si se cancela, cuenta el tiempo desde que se mandó. Si no se sabe qué pasó, cuenta lo más caro.
- Nunca pasa solo de Modal al computador ni al revés.
- El tope vive en el proceso de la app: supone una sola app andando.

Cómo se conecta: `services/render-worker/README.md`.

---

# Diseño anterior: lotes (en pausa)

## Objetivo

Renderizar la maqueta aprobada con Blender Cycles en GPU arrendada, pagando solo el tiempo de cómputo real, agrupando trabajos en lotes y sin exponer los planos de clientes.

## Proveedores evaluados (precios de referencia, diciembre 2026; verificar antes de presupuestar)

| Proveedor | Modelo de cobro | RTX 4090 aprox. | Pros | Contras | Uso |
|---|---|---|---|---|---|
| **Runpod Serverless** | Por segundo, escala a cero | USD 0,34–0,89/h según Community o Secure Cloud | Sin máquina encendida de más; imagen Docker propia; API simple; Secure Cloud para datos de clientes | Arranque en frío (descarga de imagen) | **Principal** |
| Runpod Pods | Por hora mientras la máquina está encendida | Igual | Control total | Hay que apagarla (riesgo de olvido) | Spike o depuración |
| Vast.ai | Mercado, por hora | USD 0,29–0,50/h (piso 0,13) | Lo más barato | Hosts de terceros de confianza variable; interrumpible | Solo escenas anonimizadas |
| Modal | Por segundo, serverless | L40S ≈ USD 1,95/h | Muy buena experiencia de desarrollo; USD 30/mes gratis | Más caro por hora | Alternativa |
| Granjas de render (GarageFarm, RebusFarm, iRender) | Por GHz-hora / OctaneBench-hora | Típico USD 15–80 por proyecto | Cero operación: se sube el .blend | Menos control; datos en un tercero | Respaldo si falla nuestro worker |

Fuentes: [Runpod pricing](https://www.runpod.io/gpu-prices), [Vast.ai vs Runpod vs Modal](https://vast.ai/article/gpu-cloud-comparison-vast-ai-vs-runpod-vs-modal), [tech-insider serverless GPU 2026](https://tech-insider.org/gpu-cloud-providers-serverless-gpu-pricing-modal-runpod-nebius-2026/), [Super Renders Farm: Blender cloud render farm](https://superrendersfarm.com/article/blender-cloud-render-farm), [iRender: pricing explained](https://irendering.net/cloud-render-farm-pricing/).

**Decisión de entonces, reemplazada por D45:** Runpod Serverless con *Secure Cloud* y GPU RTX 4090 (o L40S si la escena no cabe en 24 GB).

## Estimación de costo

- Imagen fija 1920×1080, Cycles con OptiX, unas 256 muestras + denoiser OIDN, en una RTX 4090: **~1–4 min por imagen** (medir en el spike S5).
- A USD 0,69/h → **USD 0,01–0,05 por imagen**, más el arranque en frío (1–3 min por lote si la imagen no está en caché).
- Ejemplo: 10 proyectos × 4 cámaras = 40 imágenes al mes ≈ **USD 2–5 al mes en GPU**. Cabe de sobra en el presupuesto.
- Lo que más pesa no es la GPU sino **repetir renders**. Por eso existen la idempotencia y el bloqueo de revisiones obsoletas.

## Por qué en lotes

El lote no cambia mucho la tarifa, pero:
1. Se paga **un solo arranque en frío**: un worker caliente procesa todos los trabajos seguidos.
2. Los assets comunes (HDRI, texturas) se descargan una vez por lote.
3. Hay un **tope de gasto por lote** fácil de auditar.

Programación por defecto: **martes 00:00 (America/Santiago)**, como pidió Techline. Es configurable a diario. Botón **Render urgente** con confirmación de costo para casos puntuales.

## Flujo

```
Maqueta aprobada (scene revision)
      │  "Render" (1 trabajo por cámara)
      ▼
render_job: draft ──estimate──► estimated ──humano aprueba──► queued
                                                                 │
        Scheduler del servidor (martes 00:00) ──► despacho del lote (lo hace el servidor, nunca un agente: D38)
                                                                 │
   1. Agrupa los trabajos queued → render_batch (cap_usd)
   2. Descarta trabajos cuya revisión ya no es la última aprobada (stale)
   3. Deduplica por idem_key = hash(scene_glb_sha + scene_json_sha + camera + settings)
   4. Sube el paquete a Storage → URLs firmadas
   5. Llama a Runpod /run (async) por trabajo, o uno solo con la lista
                                                                 ▼
   Runpod worker (Docker: Blender X.Y fijado + handler.py)
   · descarga paquete · build_scene.py (bpy): importa GLB, asigna materiales, HDRI, cámaras
   · render Cycles (OptiX) · sube PNG/EXR + log + tiempos · borra todo lo local
                                                                 ▼
   Webhook /api/renders/callback → status=done, real_cost=duración×tarifa → cost_ledger
   Raven-Oncall: reintenta 1 vez si falla por infraestructura; avisa si falla por escena
```

## Paquete de escena (contrato con el worker)

```
bundle/
├── scene.glb          # de Sculta: partes con nombre = stable_id
├── scene.json         # materiales por parte, cámaras, luces, HDRI, resolución, muestras, semilla
└── assets.lock.json   # texturas y modelos (id, URL firmada, sha256, licencia)
```

`scene.json` mínimo:

```json
{
  "revision_id": "rev_...",
  "units": "m",
  "render": { "engine": "CYCLES", "device": "OPTIX", "samples": 256, "denoise": "OIDN", "resolution": [1920, 1080] },
  "world": { "hdri": "polyhaven:studio_small_09", "strength": 1.0 },
  "materials": { "wall_*": "pbr:plaster_white", "floor_main": "ambientcg:Tiles074" },
  "cameras": [{ "id": "cam_1", "position": [0, 0, 1.6], "target": [3, 2, 1.2], "lens_mm": 24 }]
}
```

## Reglas de control de gasto (implementadas en arquiagent-mcp, no en prompts)

- Tope por lote (`cap_usd`, por defecto USD 10) y tope mensual (por defecto USD 50). Si un lote los supera, se detiene y pregunta.
- Tiempo máximo por trabajo (por defecto 20 min) → se cancela.
- Máximo 1 reintento automático y solo por errores de infraestructura.
- Idempotencia: un trabajo con `idem_key` ya renderizado no se vuelve a pagar.
- Se registra el costo real (duración × tarifa de Runpod) en `cost_ledger`.
- *Secure Cloud* obligatorio para planos sin anonimizar.

## Previsualizaciones (gratis, sin GPU arrendada)

- Sculta renderiza 4 vistas en milisegundos para revisar geometría.
- El visor three.js en el iPad sirve para recorrer la maqueta.
- Opcional: Blender en el VPS con CPU y pocas muestras para revisar el encuadre.
- Opcional a futuro: [Jolteon](https://github.com/wrong-nebula/jolteon) (MIT, renderer de la misma familia que Sculta, con backend Vulkan) como previsualización intermedia.

## Spike S5 (antes de construir)

1. Imagen Docker con Blender fijado + `handler.py` de Runpod.
2. Renderizar un GLB de cocina de prueba con 1 cámara.
3. Medir: arranque en frío, tiempo de render, VRAM, costo real por imagen.
4. Comparar Secure y Community Cloud, y 4090 contra L40S.
5. Resultado → `DECISIONS.md`.
