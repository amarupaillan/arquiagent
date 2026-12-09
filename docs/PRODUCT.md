# Producto: flujos del arquitecto

Este documento describe qué vive el usuario. El cómo está en `ARCHITECTURE.md`.

## Principio: el mismo ciclo en todas las fases

En cada fase (plano, levantamiento, maqueta) la interacción es igual:

```
Arquitecto raya y/o habla
        ↓
IA mini interpreta (trazo + nota + voz + contexto del plano)
        ↓
Propuesta = operaciones estructuradas, dibujadas como fantasma sobre el plano o la vista 3D
        ↓
✓ aceptar · ✎ corregir · ✗ descartar · ↶ deshacer
        ↓
Nueva revisión (si se aceptó)
```

- La IA reacciona **al terminar un trazo o una frase**, no en cada movimiento del lápiz.
- La tinta, el zoom y el ajuste a puntos responden de inmediato en el dispositivo (sin pasar por la red).
- Si hay ambigüedad, la propuesta llega como **pregunta** con opciones ("¿Muro de 10 o 15 cm?").
- La voz usa dictado: botón de micrófono o mantener presionado. El texto transcrito queda visible y se puede editar.

## Fase 1 — Plano (2D)

**Entrada:** plano base DXF/DWG cargado por el operador.

**Flujo:**
1. El arquitecto abre el proyecto en el iPad. Ve el plano renderizado, con zoom y desplazamiento con dos dedos.
2. Raya con el Pencil sobre la capa de tinta. El dedo navega y el Pencil dibuja (rechazo de la palma con `pointerType === "pen"`).
3. Al levantar el lápiz y pasar unos 800 ms sin actividad (o al tocar "Interpretar"), se envía la intención.
4. Aparece la propuesta como fantasma y él acepta o corrige.
5. Cuando termina, marca la revisión como **Plano listo** y exporta el DXF limpio para AutoCAD.

### Vocabulario de símbolos v0 (validar con el arquitecto en el spike S3)

| Gesto | Significado | Operación |
|---|---|---|
| ✕ sobre un muro | Demoler muro | `wall.delete` |
| Línea doble (o línea con la nota "muro") | Muro nuevo | `wall.add` |
| Línea simple con grosor escrito ("15") | Muro de ese espesor | `wall.add {thickness}` |
| Arco desde el muro | Puerta (abre hacia el arco) | `opening.add {type: door}` |
| Dos rayas cortas paralelas en el muro | Ventana | `opening.add {type: window}` |
| Zigzag + "cenefa" / "cen" | Cenefa (cielo bajo) | `soffit.add` |
| Rectángulo + nombre ("horno", "campana") | Equipo del catálogo | `equipment.place` |
| Flecha desde un elemento | Mover / desplazar | `entity.move` |
| Número junto a una cota | Cambiar medida | `dim.set` |
| Nube / círculo + texto | Nota libre (queda como anotación si no se entiende) | `note.add` |
| Tachado de un equipo | Quitar equipo | `equipment.remove` |

Los textos manuscritos se leen con el modelo de visión. Lo que no se entiende queda como **nota** y se pregunta. Nunca se convierte en geometría por intuición.

**Salida:** revisión del plano con entidades de ID estable, más un DXF exportado (capas y bloques según la convención de Techline).

## Fase 2 — Levantamiento

**Entrada:** revisión **Plano listo**.

**Flujo:**
1. Vista de levantamiento: el plano en planta más un panel de **cortes y perfiles**.
2. El arquitecto traza una línea de corte en la planta y dibuja el perfil (techo plano, inclinado, a dos aguas, cenefas, ductos, alturas).
3. La IA convierte el perfil en **parámetros** (altura de cielo, pendiente, cota de cenefa, sección de ducto). Cada parámetro guarda su fuente ("dibujado en el corte A-A", "dicho por voz", "por defecto: provisional").
4. Marca equipos y requerimientos (gas, agua, desagüe, eléctrico, extracción) con símbolos o voz.
5. El **agente de assets** busca fichas y modelos para cada equipo (catálogo de Techline primero, después fabricantes vía Firecrawl).

**Salida:** revisión del levantamiento con parámetros 3D completos (o provisionales marcados) y equipos con ficha.

## Fase 3 — Maqueta (pre-final)

**Entrada:** plano + levantamiento aprobados.

**Flujo:**
1. Se genera la maqueta automáticamente: muros, vanos, cielo y cenefas desde los parámetros; equipos a escala exacta en su posición del plano.
2. La IA **completa la ambientación**: mobiliario, plantas, sillas, materiales y texturas. Todo lo inventado se marca `provisional` / `decor`.
3. El arquitecto ve la maqueta en un **visor 3D web** en el iPad (orbitar, recorrer, cámaras fijas).
4. Corrige con el mismo ciclo: raya sobre la vista ("esto más a la izquierda", "cambia este piso a porcelanato gris") o habla. La IA propone operaciones de escena (`scene.move`, `scene.swap`, `material.set`) y se regenera la previsualización.
5. Define las cámaras del render final (1 a 4 por proyecto).
6. Aprueba la maqueta → **Listo para render**.

No necesita abrir Blender. Blender solo corre por detrás para el render final.

## Fase 4 — Render final

1. Botón **Render** → se crean trabajos (uno por cámara) con costo estimado.
2. Quedan en cola para el próximo **lote programado** (por defecto martes 00:00, hora de Chile; configurable a diario).
3. Opción **Render urgente**: muestra el costo y pide confirmar antes de lanzar.
4. Al terminar, las imágenes quedan ligadas a la revisión de la escena y llega un aviso.

Detalle: `RENDER_GPU.md`.

## Fase 5 — Entrega (post MVP)

Del spec original (se mantiene): paquete con planta, renders, fichas, lista de equipos y cotización (estimado / oferta de proveedor / precio confirmado; CLP + IVA 19%; vigencia, exclusiones). Portal privado para el cliente con comentarios. CRM liviano. Retoque de imagen (Fabric.js). Todo por versión.

## Fuera de alcance del MVP

DWG nativo perfecto, colaboración en tiempo real, varias empresas, CRM completo, editor avanzado de retoque, compra automática de equipos y cumplimiento normativo (sigue bajo revisión profesional).
