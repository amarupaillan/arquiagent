# Plan maestro de ArquiAgent

> **En pausa (2026-12-11).** Manda la decisión D50, "Versión simple primero" (`DECISIONS.md`). Este plan grande queda como referencia. No empieces nada de aquí sin que el dueño lo pida.

> Base de trabajo de toda la plataforma. Cada área dice qué hace, cómo funciona, qué datos usa, qué expone y cómo se acepta.
> Los paquetes de trabajo para los agentes están en `raven/BRIEFS.md`. Las cuentas y claves están en `docs/SETUP.md`. Las tablas están en `docs/DATA_MODEL.md`.
> Estado: 2026-12-10. Partimos desde cero: no hay AutoCAD ni material previo de Techline.

## Índice de áreas

| # | Área | Hito |
|---|---|---|
| A0 | Fundaciones del repo | 0 |
| A1 | Identidad, roles y permisos | 1 |
| A2 | Proyectos, revisiones y archivos | 1 |
| A3 | Modelo del plano (`plan-core`) y operaciones | 1 |
| A4 | Lienzo del iPad: tinta, navegación y voz | 1 |
| A5 | Interpretación con IA (ciclo en tiempo real) | 1 |
| A6 | Motor CAD: importar, exportar y plotear | 1 |
| A7 | Levantamiento: cortes, perfiles y requerimientos | 2 |
| A8 | Catálogo de equipos y assets | 2 |
| A9 | Maqueta 3D: generación | 3 |
| A10 | Visor 3D y edición de la maqueta | 3 |
| A11 | Render en GPU | 4 |
| A12 | `arquiagent-mcp`: el dominio para los agentes | 2 |
| A13 | Agentes en Raven | 2–4 |
| A14 | Cola de trabajos, costos y observabilidad | 1–4 |
| A15 | Seguridad y privacidad | 1 |
| A16 | Panel del operador | 1–4 |
| A17 | Entrega al cliente (post MVP) | 5 |

## Decisión de diseño central

**La fuente de verdad del plano es nuestro modelo semántico, no el archivo DXF.**

Un DXF solo guarda líneas, arcos y textos. No sabe qué es un muro ni qué es una puerta. ArquiAgent guarda **entidades semánticas** (muro con eje y espesor, vano alojado en un muro, cenefa, equipo) en Postgres, y desde ahí deriva todo lo demás:

```
                       ┌────────► SVG en el iPad (instantáneo, en el cliente)
modelo semántico ──────┼────────► DXF / DWG / PDF (CADCraft, en segundo plano)
(entidades + ops)      ├────────► escena 3D GLB (Sculta)
                       └────────► lista de equipos y cotización
```

Consecuencias:
- Aceptar una propuesta es aplicar operaciones en TypeScript. No hay viaje a un servidor CAD, así que la respuesta es inmediata.
- CADCraft se usa para lo que hace bien: leer un DXF que llega de afuera y escribir un DXF/DWG/PDF limpio.
- El 3D sale del mismo modelo, por eso el muro del plano y el muro de la maqueta nunca difieren.

---

## A0 — Fundaciones del repo

**Objetivo:** que cualquier agente pueda clonar, instalar, probar y desplegar sin preguntar.

**Cómo funciona**
- Monorepo con `pnpm` workspaces (TypeScript) y `uv` workspaces (Python). Orquestación de tareas con Turborepo.
- Node 22 LTS, Python 3.12, TypeScript estricto, ESLint + Prettier, Ruff + mypy.
- Tests: Vitest (TS), pytest (Python), Playwright (flujo del iPad emulando un puntero tipo lápiz).
- CI en GitHub Actions: lint, tipos, tests y construcción de imágenes Docker. Las imágenes van a GHCR.
- Entornos: `local` (Supabase CLI + Docker Compose), `prod` (Vercel + Supabase + VPS). No hay staging en el piloto.
- Ramas: `main` protegida. Todo cambio entra por PR con revisión humana.
- Versiones fijadas en `versions.lock.md`: CADCraft, Sculta, Blender, Raven e imagen de Runpod.

**Aceptación:** `pnpm i && pnpm test` y `uv sync && uv run pytest` pasan en una máquina limpia; el CI está en verde.

---

## A1 — Identidad, roles y permisos

**Objetivo:** entrar con email y contraseña, y que cada rol vea solo lo suyo.

**Cómo funciona**
- Supabase Auth con email y contraseña. Sin registro abierto: el operador invita a los usuarios.
- Roles: `admin` (dueño), `operator`, `architect`, `viewer`. Se guardan en `membership`.
- Toda tabla lleva `org_id` y tiene políticas RLS. El piloto tiene una sola organización, pero el modelo ya queda listo.
- Los servicios del VPS usan la clave `service_role` y nunca se exponen al navegador.
- Sesión persistente en el iPad (el arquitecto no debe volver a escribir la contraseña cada día).

**Pantallas:** iniciar sesión, recuperar contraseña, usuarios (solo admin).

**Aceptación:** un `viewer` no puede aceptar propuestas ni ver costos; un test automático lo comprueba contra RLS.

---

## A2 — Proyectos, revisiones y archivos

**Objetivo:** un proyecto con historia completa y sin sobrescribir nada.

**Cómo funciona**
- `project`: cliente, nombre, dirección, estado (`plano`, `levantamiento`, `maqueta`, `render`, `entregado`).
- `revision`: foto inmutable de un documento. Tres tipos: `plan`, `survey` y `scene`. Cada una apunta a su padre.
- Una revisión guarda el **documento completo** en JSON (`doc`) más la lista de operaciones que la produjo desde su padre (`ops`). Así se puede mostrar el historial, comparar dos revisiones y deshacer.
- Estados de una revisión: `draft` → `ready` (el arquitecto dice "listo") → `approved` (aprobación explícita). Solo una revisión `approved` alimenta la fase siguiente.
- **Derivados obsoletos:** si se aprueba una revisión nueva del plano, la maqueta y los renders que apuntaban a la anterior quedan con `stale = true`.
- Archivos en Supabase Storage, en buckets privados: `sources` (planos subidos), `exports` (DXF, PDF), `scenes` (GLB), `renders`, `assets`, `snapshots` (recortes enviados a la IA). El acceso siempre es por URL firmada.

**Punto de partida de un proyecto (tres caminos)**
1. **En blanco:** el arquitecto define la escala y dibuja los muros.
2. **Calco de imagen o PDF:** se sube una foto, un escaneo o un PDF. Queda como fondo. Se calibra la escala marcando dos puntos y escribiendo la distancia real.
3. **DXF/DWG importado:** A6 lo convierte en un calco vectorial y propone muros semánticos.

**Aceptación:** crear proyecto, hacer 3 revisiones, volver a la primera y comparar; ningún dato se pierde.

---

## A3 — Modelo del plano (`packages/plan-core`) y operaciones (`packages/ops-schema`)

**Objetivo:** un núcleo geométrico determinista, compartido por el navegador y el servidor.

**Entidades (unidades en mm, origen y ejes del proyecto)**

| Entidad | Campos principales |
|---|---|
| `wall` | `id`, `a:{x,y}`, `b:{x,y}` (eje), `thickness`, `height?`, `kind: existing\|new\|demolish` |
| `opening` | `id`, `wall_id`, `offset` (desde `a`), `width`, `type: door\|window\|pass`, `swing?`, `sill?`, `head?` |
| `soffit` (cenefa) | `id`, `polygon[]`, `drop` (cuánto baja del cielo), `depth` |
| `equipment` | `id`, `catalog_id?`, `label`, `footprint:{w,d}`, `position`, `rotation`, `provisional` |
| `dimension` | `id`, `from_ref`, `to_ref`, `offset`, `value_override?` |
| `room` | `id`, `name`, `boundary_wall_ids[]` (se calcula) |
| `note` | `id`, `position`, `text`, `stroke_ids[]` |
| `underlay` | `id`, `kind: image\|pdf\|dxf`, `url`, `transform`, `opacity` |

**Operaciones (contrato único, validado con Zod y exportado a JSON Schema)**

```ts
type Op =
  | { op: "wall.add"; a: Pt; b: Pt; thickness: number; kind?: WallKind }
  | { op: "wall.delete"; id: Id } | { op: "wall.mark_demolish"; id: Id }
  | { op: "wall.move"; id: Id; delta: Vec } | { op: "wall.set"; id: Id; patch: Partial<Wall> }
  | { op: "opening.add"; wall_id: Id; offset: number; width: number; type: OpeningType; swing?: Swing }
  | { op: "opening.set"; id: Id; patch: Partial<Opening> } | { op: "opening.delete"; id: Id }
  | { op: "soffit.add"; polygon: Pt[]; drop: number; depth?: number }
  | { op: "equipment.place"; label: string; catalog_id?: Id; position: Pt; rotation: number; footprint?: Size }
  | { op: "equipment.move"; id: Id; position: Pt; rotation?: number } | { op: "equipment.remove"; id: Id }
  | { op: "dim.add"; from: Ref; to: Ref } | { op: "dim.set"; id: Id; value: number; anchor: "from"|"to"|"center" }
  | { op: "note.add"; position: Pt; text: string }
  // levantamiento (A7) y escena (A10) extienden esta unión
```

**Reglas de `plan-core` (cada una con su test)**
- `apply(doc, ops) → doc'` es puro y determinista. `invert(ops)` genera el deshacer.
- Los extremos de muros se unen si quedan a menos de la tolerancia (por defecto 20 mm). Los cruces en T y en L se resuelven al dibujar.
- Un vano no puede salirse de su muro ni solaparse con otro.
- `dim.set` mueve geometría: cambia la distancia real y arrastra lo que depende. Si la cota no cierra, devuelve un error con explicación.
- Mover un muro arrastra sus vanos y los muros conectados.
- Un muro marcado `demolish` se dibuja con línea de trazos y no se exporta al 3D.
- Detección de recintos (`room`) y cálculo de áreas.
- `validate(doc)` devuelve advertencias: equipo que choca con un muro, pasillo menor que el mínimo configurado, puerta bloqueada.
- `render(doc) → SVG` con capas: calco, muros (con relleno), vanos, cenefas, equipos, cotas, notas.

**Aceptación:** más de 100 tests de geometría; `apply` seguido de `invert` devuelve el documento original byte a byte.

---

## A4 — Lienzo del iPad: tinta, navegación y voz

**Objetivo:** que dibujar se sienta como papel y que nada espere a la red.

**Cómo funciona**
- Ruta `/p/[projectId]/plan`, a pantalla completa. Se instala como PWA en la pantalla de inicio del iPad (sin barra de Safari).
- Tres capas apiladas: (1) plano en SVG desde `plan-core`, (2) propuesta fantasma, (3) tinta en `<canvas>`.
- **Entrada:** Pointer Events. `pointerType === "pen"` dibuja; `"touch"` navega (un dedo desplaza, dos dedos hacen zoom). Con esto se rechaza la palma. Se usan `getCoalescedEvents()` y `getPredictedEvents()` para bajar la latencia. `touch-action: none` en el lienzo.
- **Trazo:** se guardan los puntos crudos (x, y, presión, inclinación, tiempo) en coordenadas del plano. Se dibuja con `perfect-freehand`.
- **Herramientas (barra mínima, botones grandes):** lápiz, borrador de tinta, seleccionar, deshacer, rehacer, micrófono, "Interpretar", capas, historial.
- **Disparo de la interpretación:** 900 ms sin actividad tras levantar el lápiz, o el botón "Interpretar". Los trazos cercanos en espacio y tiempo se agrupan en una intención.
- **Voz:** mantener presionado el micrófono. Se graba con `MediaRecorder`, se envía a `/api/transcribe` y el texto aparece editable. La frase se une a los trazos recientes, o va sola si hay un elemento seleccionado ("esta pared más gruesa").
- **Selección:** tocar un elemento lo resalta y muestra sus datos. Sirve de contexto para la voz.
- **Propuesta:** se dibuja en color distinto. Los botones ✓ ✎ ✗ aparecen junto a ella. ✎ abre las propiedades editables (espesor, ancho, tipo).
- **Sin conexión:** la tinta nunca se pierde. Se guarda en IndexedDB y se sincroniza al volver la red. La interpretación sí necesita red, y la app lo avisa.
- **Sincronización:** Supabase Realtime actualiza la vista si otro usuario o un agente crea una propuesta.

**Aceptación:** latencia visual del trazo imperceptible en el iPad del arquitecto; 5 minutos de dibujo sin trazos perdidos ni zoom accidental; todos los botones miden al menos 44 px.

---

## A5 — Interpretación con IA (ciclo en tiempo real)

**Objetivo:** de un trazo o una frase a una propuesta correcta en menos de 3 segundos.

**Flujo de `/api/interpret`**

```
1. El cliente envía la intención:
   · trazos vectoriales (simplificados con Ramer-Douglas-Peucker)
   · recorte PNG de 1024 px de la zona: plano + tinta, con los IDs cortos dibujados sobre cada elemento
   · transcripción de voz (si hay) y el elemento seleccionado (si hay)
2. Preclasificador geométrico (código, sin IA): detecta formas obvias
   (línea recta, cruz, arco, rectángulo, zigzag) y con qué entidad se cruzan.
3. Contexto: entidades dentro del recorte (id, tipo, geometría), escala, vocabulario de símbolos,
   las últimas 5 intenciones aceptadas, y el catálogo resumido (nombres de equipos).
4. Modelo mini de visión con salida estructurada (JSON Schema de ops-schema):
   { ops: Op[], confidence: 0..1, question?: { text, options[] }, reading?: "texto manuscrito leído" }
5. Validador determinista (plan-core): IDs existentes, límites, vanos dentro del muro, cotas que cierran.
   Si falla → un reintento con el error como pista → si vuelve a fallar, se devuelve una pregunta.
6. Ajuste geométrico (código): el modelo decide QUÉ; el código decide DÓNDE con precisión.
   Los extremos se ajustan a puntos, ejes y ángulos de 0/45/90°, y las medidas se redondean a 10 mm.
7. Se guarda intent + proposal (modelo, latencia, costo, tokens) y se responde.
```

**Reglas**
- El modelo **nunca calcula coordenadas finas**. Devuelve la intención ("muro nuevo siguiendo el trazo 3, espesor 150") y el código convierte el trazo en geometría ajustada.
- Si `confidence < 0,6` o hay dos lecturas posibles, se pregunta con opciones tocables.
- Lo que no se entiende se convierte en `note.add` con la tinta original. Nunca en geometría.
- Las medidas escritas a mano se leen y se devuelven en `reading` para que el arquitecto vea qué entendió.

**Aprendizaje sin reentrenar**
- Cada propuesta guarda su resultado: `accepted`, `edited` (y qué se cambió) o `rejected`.
- Las correcciones del arquitecto alimentan ejemplos en el prompt (los 10 mejores ejemplos por gesto).
- Panel de métricas: tasa de aceptación por gesto, latencia p50 y p95, costo por intención.

**Modelos (a través de `packages/ai-adapter`)**

| Tarea | Por defecto | Alternativas a medir en el spike S3 |
|---|---|---|
| Interpretar trazo + imagen | `claude-haiku-5-5` | Gemini Flash, GPT mini |
| Reintento difícil o baja confianza | `claude-sonnet-5-5` | — |
| Transcribir voz | proveedor de voz a texto (ver SETUP) | Web Speech de Safari |

**Aceptación:** con 30 croquis reales, al menos 85% de propuestas aceptadas sin editar; p95 menor que 3 s; costo menor que USD 0,01 por intención.

---

## A6 — Motor CAD: importar, exportar y plotear (`services/cad-worker`)

**Objetivo:** entrar y salir del mundo CAD sin que sea la fuente de verdad.

**Importar un DXF o DWG**
1. El operador sube el archivo. Se crea un trabajo `cad.import`.
2. `cad-worker` lo abre con CADCraft sin interfaz, lee las entidades y registra lo que no pudo leer (`readNotes`).
3. Se genera un **calco vectorial** (SVG por capas) que queda como `underlay`.
4. El agente `arquiagent-cad` detecta muros candidatos (pares de líneas paralelas con separación de 80 a 400 mm), puertas (arcos junto a un hueco) y cotas, y crea una **propuesta de importación**.
5. El arquitecto revisa y acepta por partes. Lo que no se reconoce queda en el calco.

**Exportar**
- `plan doc → DXF` con capas propias de ArquiAgent, ya que no hay un estándar previo de Techline:
  `A-MURO`, `A-MURO-DEMOLER`, `A-MURO-NUEVO`, `A-VANO`, `A-CENEFA`, `E-EQUIPO`, `A-COTA`, `A-TEXTO`, `A-RECINTO`; e instalaciones y desniveles (`docs/partes/instalaciones-y-desniveles.md`):
  `I-AGUA-FRIA`, `I-AGUA-CALIENTE`, `I-DESAGUE`, `I-GAS`, `I-ELECTRICIDAD`, `I-EXTRACCION`, `A-NIVEL`.
- Los equipos van como bloques con atributos (etiqueta, marca, modelo).
- Cada entidad lleva su `stable_id` en XDATA, para poder reimportar sin perder identidad.
- Formatos: DXF 2018, DWG 2018 y **PDF a escala** (1:50 o 1:100) con viñeta.
- **Validación independiente:** `ezdxf` relee el DXF y compara cantidad de entidades, capas, unidades y cada cota contra el modelo. Si algo difiere, el trabajo falla y avisa.

**Sin AutoCAD:** la prueba de aceptación ya no es "abre limpio en AutoCAD". Es: pasa la validación de `ezdxf`, se ve igual que el SVG de la app (comparación de imágenes) y abre sin errores en dos visores gratuitos (por ejemplo LibreCAD y un visor web de DWG). Si un cliente o contratista necesita AutoCAD real, se prueba con su archivo.

**Plan B:** si CADCraft falla en el spike S1, la exportación se hace con `ezdxf` puro y CADCraft queda solo para leer DWG.

**Aceptación:** exportar, reimportar y obtener el mismo documento (ida y vuelta exacta sobre nuestras entidades).

---

## A7 — Levantamiento: cortes, perfiles y requerimientos

**Objetivo:** capturar todo lo vertical y lo técnico que la planta no dice.

**Cómo funciona**
- Ruta `/p/[projectId]/levantamiento`. A la izquierda la planta; a la derecha el **panel de cortes**.
- El arquitecto traza una **línea de corte** en la planta. El sistema genera el perfil base (muros cortados, con su altura si se conoce) y él dibuja encima: línea de cielo, techo inclinado, cenefas, vigas, ductos.
- La IA convierte el dibujo en parámetros. Operaciones:
  - `level.set { floor, ceiling }` — altura de piso a cielo.
  - `roof.set { type: flat|shed|gable, pitch_deg?, ridge_axis?, eave_height }`.
  - `ceiling.zone { polygon, height }` — cielos a distinta altura.
  - `soffit.set { id, drop, depth }` — completa las cenefas de la planta.
  - `beam.add`, `duct.add { path, section, height }`.
  - `opening.set { sill, head }` — antepecho y dintel de ventanas y puertas.
  - `requirement.add { equipment_id, type: gas|water|drain|power|exhaust, spec, position? }`.
- **Cada parámetro guarda su fuente:** `drawn` (corte A-A), `spoken`, `typed`, `catalog` o `default`. Los `default` son provisionales y se muestran en naranja.
- **Lista de pendientes:** el sistema muestra qué falta para poder generar la maqueta (por ejemplo: "falta la altura de cielo del recinto Cocina").
- El agente `arquiagent-levantamiento` (Raven) revisa la coherencia al terminar: una campana sin ducto, un equipo de gas sin punto de gas, un cielo más bajo que una puerta.

**Aceptación:** con un corte dibujado y tres frases, el levantamiento queda completo o con sus provisionales marcados; no se puede aprobar si hay pendientes bloqueantes.

---

## A8 — Catálogo de equipos y assets

**Objetivo:** que cada equipo, textura y modelo 3D tenga datos reales, fuente y licencia.

**Catálogo de equipos**
- Tabla `catalog_item`: categoría, marca, modelo, medidas (ancho, fondo, alto en mm), requerimientos, ficha PDF, fotos, modelo 3D y precio (con fuente y fecha).
- Partimos de cero, así que se carga de tres formas:
  1. **Manual** en el panel del operador.
  2. **Por URL:** el operador pega la página del producto y el agente `arquiagent-assets` usa Firecrawl para extraer los datos. Queda como borrador hasta que un humano lo confirma.
  3. **Por búsqueda:** "horno combinado 10 bandejas" → el agente busca en los sitios de proveedores permitidos y propone 3 opciones.
- **Lista de dominios permitidos** (`source_allowlist`): Firecrawl solo consulta sitios aprobados por el operador.
- Lo que Firecrawl no encuentra queda vacío. Nunca se rellena con un valor inventado.

**Assets**

| Tipo | Fuente principal | Cómo se obtiene | Licencia |
|---|---|---|---|
| Texturas PBR | Poly Haven, ambientCG | API pública, sin clave | CC0 |
| HDRI (iluminación) | Poly Haven | API pública | CC0 |
| Modelos 3D de equipos | Sitio del fabricante (BIM/3D), catálogo propio | Firecrawl encuentra el enlace; un humano confirma la licencia | La del fabricante |
| Modelos 3D de relleno (sillas, plantas) | Poly Haven Models, Sketchfab (solo descargables CC) | API | CC0 / CC-BY |
| Equipo sin modelo | Generado con Sculta a escala (caja con detalles) | Automático | Propio, marcado `provisional` |

- Tabla `asset`: tipo, URL de origen, licencia, autor, sha256, archivo en Storage, fecha.
- **Normalización:** todo modelo se convierte a GLB en metros, con el origen en la base y el frente hacia −Y, y se reduce a un máximo de triángulos. Lo hace `model-worker`.
- **Atribución:** si la licencia es CC-BY, el crédito se agrega solo a la entrega.

**Aceptación:** 10 equipos cargados por URL con medidas correctas verificadas a mano; ningún asset sin licencia registrada puede entrar a una maqueta aprobada.

---

## A9 — Maqueta 3D: generación (`services/model-worker`)

**Objetivo:** del plano y el levantamiento a una escena 3D fiel, sin intervención.

**Cómo funciona (dos capas)**

1. **Arquitectura, 100% determinista (código, sin IA).** Un generador traduce el modelo a `Sculta-Pipe`:
   - Muro = caja extruida sobre su eje; los vanos se restan con booleanos.
   - Piso por recinto; cielo según `level` y `ceiling.zone`; techo según `roof.set`.
   - Cenefas, vigas y ductos como sólidos.
   - Cada parte se llama igual que su `stable_id`, para poder seleccionarla en el visor.
   - Sculta corre con `--strict` (sólidos herméticos) y exporta `scene.glb`.
2. **Ambientación, con IA (agente `arquiagent-maqueta`).**
   - Equipos: si hay modelo 3D en el catálogo, se inserta en la posición y rotación del plano. Si no hay, el agente escribe Sculta-Pipe para una versión simple a escala exacta.
   - Materiales: asigna texturas por tipo de superficie (piso de cocina, muro lavable, acero inoxidable) desde la biblioteca.
   - Relleno: propone sillas, mesas, plantas, luminarias y vajilla en las zonas libres del salón. Usa `clearance()` de Sculta para no chocar con nada.
   - Todo lo que agrega la IA lleva `origin: "ai"` y `provisional: true`.

**Descripción de la escena (`scene doc`)**
```json
{
  "plan_revision_id": "...", "survey_revision_id": "...",
  "nodes": [{ "id": "eq_12", "kind": "equipment", "asset_id": "...", "transform": {...}, "origin": "plan" },
            { "id": "dec_3", "kind": "decor", "asset_id": "...", "transform": {...}, "origin": "ai", "provisional": true }],
  "materials": { "floor_kitchen": "asset:tex_41", "wall_*": "asset:tex_7" },
  "cameras": [{ "id": "cam_1", "name": "Vista desde el salón", "position": [...], "target": [...], "lens_mm": 24 }],
  "world": { "hdri": "asset:hdri_2", "strength": 1.0 }
}
```

**Salidas:** `scene.glb` (liviano, para el visor), `scene_full.glb` (con modelos de alta calidad, para el render), previsualización PNG de 4 vistas y un informe de validación.

**Validación automática:** las dimensiones de la escena coinciden con el plano (tolerancia 1 mm); ningún equipo atraviesa un muro; todos los nodos tienen asset con licencia.

**Aceptación:** una cocina de prueba se genera en menos de 60 s; las medidas en 3D coinciden con el plano.

---

## A10 — Visor 3D y edición de la maqueta

**Objetivo:** que el arquitecto corrija la maqueta igual que corrige el plano, sin abrir Blender.

**Cómo funciona**
- Ruta `/p/[projectId]/maqueta`. Visor con react-three-fiber que carga `scene.glb`.
- Navegación táctil: un dedo orbita, dos dedos desplazan y hacen zoom. Modo "caminar" a 1,6 m de altura. Botones para saltar a cada cámara.
- **Tocar** un objeto lo selecciona y muestra qué es, de dónde viene y si es provisional.
- **Edición con el mismo ciclo:**
  1. El arquitecto pulsa "Anotar". La vista se congela (se guarda la cámara y un mapa de qué objeto hay en cada píxel).
  2. Raya encima con el Pencil, o habla: "esta mesa más a la izquierda", "piso gris oscuro", "quita esta planta".
  3. La IA recibe la captura, la tinta, la frase y la lista de objetos visibles, y devuelve operaciones de escena:
     `scene.move`, `scene.rotate`, `scene.swap { asset }`, `scene.delete`, `scene.add`, `material.set`, `camera.set`, `light.set`.
  4. El visor muestra el cambio como vista previa y él acepta o descarta.
- **Regla dura:** en la maqueta **no** se mueven muros ni equipos técnicos. Si el arquitecto lo pide, la app responde "eso se cambia en el plano" y ofrece llevarlo ahí. La decoración sí se mueve libremente.
- **Cámaras:** botón "Guardar esta vista como cámara". Máximo 4 por proyecto en el piloto.
- Aprobar la maqueta crea una revisión `scene` con estado `approved` y habilita el botón de render.

**Aceptación:** el arquitecto cambia 5 cosas de la maqueta solo con lápiz y voz; un cambio de muro pedido en 3D se deriva al plano.

---

## A11 — Render en GPU

El diseño completo está en `docs/RENDER_GPU.md`. Resumen operativo:

- **Dónde:** Runpod Serverless, Secure Cloud, RTX 4090. Imagen Docker propia con Blender fijado.
- **Cuándo:** lote programado (martes 00:00, America/Santiago) o render urgente con confirmación de costo.
- **Qué recibe:** `scene_full.glb` + `scene.json` + `assets.lock.json`.
- **Qué hace:** `build_scene.py` arma la escena en Blender (importa, asigna materiales PBR, HDRI, cámaras), renderiza con Cycles + OptiX + denoiser, y sube PNG y EXR.
- **Control:** tope por lote y por mes, tiempo máximo por trabajo, un reintento, sin pagar dos veces la misma imagen.
- **Calidades:** `borrador` (1280×720, 64 muestras), `final` (1920×1080, 256 muestras), `alta` (3840×2160, 512 muestras, solo con confirmación).

**Aceptación:** un lote de 4 imágenes termina solo, con el costo real registrado y bajo el tope.

---

## A12 — `arquiagent-mcp`: el dominio para los agentes

**Objetivo:** una sola puerta, con permisos, por la que los agentes leen y proponen.

**Cómo funciona**
- Servidor MCP en Python (FastMCP), con transporte HTTP y token. Corre en el VPS junto a Raven.
- Habla con Postgres usando un rol propio (`agent_role`) con permisos limitados por tabla.
- Todas las llamadas quedan en `agent_action_log` (agente, herramienta, argumentos, resultado, costo).

**Herramientas**

| Herramienta | Qué hace | Efecto |
|---|---|---|
| `project.list`, `project.get` | Datos del proyecto y su estado | Lectura |
| `revision.get`, `revision.diff` | Documento y diferencias (`diff` vía puente CLI de `plan-core`, D38) | Lectura |
| `plan.validate` | Corre las validaciones de `plan-core` por el puente CLI de Node (D38) | Lectura |
| `proposal.create` | Crea una propuesta pendiente (2D, levantamiento o escena) | **Escribe (pendiente)** |
| `question.ask` | Deja una pregunta para el humano en la app | Escribe |
| `catalog.search`, `catalog.get`, `catalog.draft_create` | Catálogo; solo crea borradores (D38) | Escribe (borrador) |
| `asset.search`, `asset.register` | Busca y registra con licencia obligatoria | Escribe |
| `scene.generate`, `scene.preview` | Lanza trabajos de `model-worker` | Trabajo |
| `cad.import` | Lanza trabajos de importación de `cad-worker` (`cad.export` lo lanza solo una persona, D38) | Trabajo |
| `render.estimate`, `render.enqueue`, `render.status` | Cola de render con topes (llega con W27; `render.dispatch_batch` no se expone a agentes, D38) | Trabajo con costo |
| `cost.summary` | Gasto del mes por fuente | Lectura |

**Lo que no existe a propósito:** `revision.approve`, `proposal.accept`, `delivery.publish`. Eso solo lo hace una persona desde la app.

**Aceptación:** un agente de prueba crea una propuesta y no logra aprobarla por ninguna vía.

---

## A13 — Agentes en Raven

El detalle de Raven está en `docs/RAVEN.md`. Aquí va el contrato de cada agente.

| Agente | Se activa cuando | Entrada | Salida | Herramientas | Modelo |
|---|---|---|---|---|---|
| `arquiagent-cad` | Se sube un DXF/DWG | Entidades crudas del archivo | Propuesta de importación (muros, vanos, cotas) | arquiagent-mcp, CADCraft MCP | Sonnet |
| `arquiagent-levantamiento` | Se marca el levantamiento como "listo" | Plano + levantamiento | Lista de incoherencias y preguntas | arquiagent-mcp | Sonnet |
| `arquiagent-assets` | Equipo sin ficha, URL pegada o búsqueda | Nombre, URL o consulta | Borradores de catálogo y assets con licencia | arquiagent-mcp, Firecrawl MCP | Haiku |
| `arquiagent-maqueta` | Se aprueba el levantamiento | Plano + levantamiento + catálogo | `scene doc` con ambientación propuesta | arquiagent-mcp, Sculta MCP | Opus |
| `arquiagent-render` | Cron del lote o render urgente | Trabajos en cola | Lote despachado, resultados verificados | arquiagent-mcp | Haiku |
| `arquiagent-qa` | Antes de cada aprobación | Revisión candidata | Informe: qué revisar antes de aprobar | arquiagent-mcp | Sonnet |

**Cómo se disparan:** la app inserta una fila en `agent_task`. Un proceso puente en el VPS (`raven-bridge`) la toma, abre una sesión en `raven serve`, entrega la tarea al agente y copia el progreso a la tabla. La app muestra ese progreso con Realtime.

**Cada agente tiene:** `soul.md` (identidad + las 7 reglas de `CONTEXT.md`), `config.json` (solo sus herramientas), un conjunto de casos de prueba en `raven/agents/<nombre>/evals/` y un límite de costo por tarea.

**Aceptación:** cada agente pasa sus casos de prueba; el progreso se ve en la app sin abrir Raven.

---

## A14 — Cola de trabajos, costos y observabilidad

**Cola**
- Sin Redis. Tabla `job` en Postgres con `SELECT … FOR UPDATE SKIP LOCKED`. Los workers del VPS consultan la tabla.
- Tipos: `cad.import`, `cad.export`, `scene.generate`, `scene.preview`, `asset.normalize`, `render.dispatch`.
- Cada trabajo tiene clave de idempotencia, intentos, latido (`heartbeat_at`) y tiempo máximo. Un trabajo sin latido se reintenta.

**Costos**
- `cost_ledger` recibe una fila por cada llamada a un modelo, a Firecrawl o a la GPU, con su `project_id`.
- Topes configurables en `budget`: por lote, por mes y por proyecto. Al 80% se avisa; al 100% se detiene lo automático.
- Panel: gasto del mes por fuente y por proyecto.

**Observabilidad**
- Registros estructurados en JSON en todos los servicios. Sentry para errores de la web y de los workers.
- Métricas del producto: tasa de aceptación por gesto, tiempo por fase, renders por proyecto, horas del arquitecto.
- Avisos por correo al operador: lote terminado, lote fallido, tope alcanzado.

**Aceptación:** matar un worker a mitad de un trabajo no pierde ni duplica nada; el panel de costos cuadra con las facturas.

---

## A15 — Seguridad y privacidad

- RLS en todas las tablas; tests que intentan leer datos de otra organización y deben fallar.
- Buckets privados y URL firmadas con vencimiento corto.
- El VPS no expone puertos de workers. Solo sale HTTPS para `raven serve` y `arquiagent-mcp`, detrás de Caddy con token. Acceso de administración por SSH con clave o por Tailscale.
- Secretos: variables de Vercel, archivo `.env` en el VPS con permisos 600, secretos de GitHub Actions. Nunca en el repo.
- Proveedores de IA: solo APIs comerciales que no entrenan con los datos. Los recortes enviados se guardan 30 días para depurar y luego se borran.
- GPU: Secure Cloud. El worker borra todo lo local al terminar.
- Firecrawl solo visita los dominios de la lista permitida.
- Respaldos: copia diaria de Postgres (Supabase) y copia semanal de Storage a un segundo lugar.
- Rotación de claves cada 90 días, o de inmediato si una clave se expone.

---

## A16 — Panel del operador (PC)

Rutas: `/admin/proyectos`, `/admin/catalogo`, `/admin/assets`, `/admin/renders`, `/admin/costos`, `/admin/agentes`, `/admin/usuarios`, `/admin/ajustes`.

- **Proyectos:** crear, subir plano base, ver estado por fase, exportar.
- **Catálogo:** alta manual, alta por URL, revisar borradores de los agentes.
- **Renders:** cola, lote próximo, costo estimado, historial, botón de render urgente.
- **Costos:** gasto y topes.
- **Agentes:** tareas en curso, preguntas pendientes, registro de acciones.
- **Ajustes:** vocabulario de símbolos, tolerancias, capas de exportación, horario del lote, lista de dominios permitidos.

---

## A17 — Entrega al cliente (post MVP)

Paquete por revisión aprobada: planta en PDF, renders, lista de equipos con fichas, requerimientos de instalación y cotización (estimado, oferta de proveedor o precio confirmado; CLP + IVA 19%; vigencia y exclusiones). Portal privado con comentarios ligados al plano o al render. Retoque simple de imágenes (logo, títulos, recorte). CRM liviano (empresas, contactos, oportunidades). Abrir el enlace no cuenta como aprobación.

---

## Orden de construcción

```
Hito 0  Fundaciones + spikes (S2 tinta, S3 interpretación, S4 Sculta, S5 Runpod, S6 Raven, S1 CADCraft, S7 Firecrawl)
Hito 1  A1 A2 A3 A4 A5 A6 + A14 (cola) + A16 (proyectos)          → plano listo en el iPad
Hito 2  A7 A8 A12 A13 (cad, levantamiento, assets)                → levantamiento completo
Hito 3  A9 A10 A13 (maqueta, qa)                                  → maqueta aprobada
Hito 4  A11 A13 (render) + A14 (costos)                           → render en lote
Hito 5  A17                                                       → entrega
```

---

## Actualización 2026-12-10: seis etapas y zona de entrenamiento

Ver el mapa mental en `docs/mapa-mental.html`.

### Las seis etapas del proyecto (reemplaza la división en "plano / levantamiento / maqueta")

| Etapa | Revisión | Qué se hace |
|---|---|---|
| 1. Plano base | `plan` (base) | Entrada desde **PDF vectorial** (se extraen líneas, textos y cotas reales con pdfplumber; D30), PDF escaneado o foto (fondo + escala calibrada) o DXF/DWG. La IA propone muros, vanos, recintos y cotas; el arquitecto acepta por partes. |
| 2. Plano de modificación | `plan` | Dibujo 2D sobre el base: demoler, muros nuevos, vanos, cenefas, cielos falsos, shafts, pilares, equipos. Capas existente/demoler/nuevo. |
| 3. Plano de levantamiento | `survey` | Alturas por recinto, caída de cenefas, antepechos y dinteles, materiales, puntos técnicos. Cada medida con fuente. |
| 4. Maqueta de levantamiento | `survey` (perfiles) | Cortes y perfiles: techo, vigas, ductos, cielos escalonados. Sculta genera un volumen gris para validar. |
| 5. Maqueta final | `scene` | Equipos 3D reales, materiales, ambientación, cámaras. Exportable a `.blend`/GLB. |
| 6. Render | `render_job` | Ver `RENDER_GPU.md`. |

### A18 — Zona de entrenamiento (`/entrenamiento`)

**Objetivo:** que el arquitecto enseñe a la IA desde su propio iPad, con un enlace, sin intermediarios.

- **Acceso:** enlace de invitación con rol `trainer` (solo puede usar la zona de entrenamiento). PWA instalable.
- **Croquis y significado:** lienzo con planos de práctica. El arquitecto dibuja y luego explica qué significa: caja de texto, voz o escritura a mano, más una categoría (muro, demoler, cenefa, puerta, equipo, techo…). Incluye ejercicios guiados ("dibuja una cenefa de 40 cm"). Cada ejemplo se guarda como `training_example` (trazos, imagen, significado, operaciones esperadas).
- **Letra y vocabulario:** escribir números y abreviaturas para que el sistema aprenda su letra; diccionario de términos (`glossary_term`); frases habituales por voz.
- **Assets 3D:** subir modelos de equipos (hornos, freidoras, campanas, mesones, refrigeración) con su ficha. Se normalizan a GLB y quedan en el catálogo como borrador.
- **Scraping de texturas y componentes:** lista de búsqueda (acero inoxidable, epóxico, porcelanato…), Firecrawl sobre proveedores permitidos y Poly Haven/ambientCG. Todo llega a una cola de aprobación humana.
- **Reglas del oficio:** dictar o escribir reglas ("toda campana lleva ducto"), guardadas en `domain_rule`; las usan los agentes de levantamiento y control de calidad.
- **Panel de avance:** ejemplos por gesto, porcentaje de acierto del intérprete sobre los ejemplos guardados, y qué falta enseñar.

**Tablas nuevas:** `training_example`, `glossary_term`, `domain_rule`, `scrape_request`. Todas con `org_id` y RLS.

**Aceptación:** el arquitecto, solo con el enlace y su iPad, registra 10 ejemplos con significado por voz, sube un modelo 3D y dicta 3 reglas.
