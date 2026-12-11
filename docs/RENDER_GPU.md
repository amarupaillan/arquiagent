# Sistema de render en GPU en la nube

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

**Decisión:** Runpod Serverless con *Secure Cloud* y GPU RTX 4090 (o L40S si la escena no cabe en 24 GB).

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
