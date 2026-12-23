# Flujo actual de ArquiAgent y dónde puede fallar

Fecha: 2026-12-22. Es la base de la próxima fase: destruir la app y encontrar los errores.

## 1. Resumen

**Hoy ArquiAgent convierte la foto de un croquis en un plano con medidas, lo corrige con texto, voz, botones o lápiz, lo muestra en 3D y lo exporta a PDF y DXF. Mover piezas con el dedo, el render y el buscador de equipos ya tienen código, pero en otra rama. Sculta, la librería en pantalla y Levanta todavía no están conectados a la app.**

Lo que más conviene saber antes de romperla:

1. **La app no usa Sculta.** La maqueta la dibuja el navegador con three.js y geometría propia. Sculta solo se usa desde un comando y un laboratorio.
2. **La librería no tiene pantallas.** Existe el servidor. Además, un modelo 3D guardado no aparece en la maqueta: la función que lo ubica (`placeModels`) no la llama nadie.
3. **Las terminaciones se guardan solo en el navegador.** En otro equipo no aparecen. (Resuelto en la rama `maqueta-materiales-pisos`.)
4. **El respaldo de la voz no funciona.** Si el navegador no sabe dictar, el servidor siempre responde error.
5. **Una cuenta de solo lectura puede bajar el PDF y el DXF** si llama directo a la dirección, aunque el producto dice que no puede.
6. **Hay seis migraciones sin aplicar** en la base real: tres de Levanta, dos de la librería y una de correcciones.

### Cómo se hizo este documento

Se leyó el código de las ramas locales. **No se ejecutó ninguna prueba ni se cambió nada.** Los resultados de pruebas que aparecen vienen de los informes de cada rama.

- **Confirmado**: se vio en el código, en la configuración o en un informe de prueba.
- **Supuesto**: es razonable, pero hay que provocarlo para saberlo.

## 2. Qué está en cada rama

| Rama | Qué aporta | ¿Está en `integracion-2d-3d`? |
|---|---|---|
| `main` (6ec090e) | La app simple publicada: foto, plano, corrección, exportación | Es la base |
| `redesign-ui` (987c55e) | Mesa nueva, lápiz, voz, órdenes cortas | Sí, completa |
| `orq-3d-render` (66f2126) | Maqueta 3D, terminaciones, motor Sculta por comando, foto en el procesador | Sí, completa |
| **`integracion-2d-3d`** (09a43ed) | La unión de las dos anteriores. Es lo que muestra la demo | Es ella |
| `maqueta-y-render` (e3e285b) | Modo Render, foto realista, chat por modo, agregar muros desde la maqueta | **No**, 6 cambios más |
| `libreria-equipos` (d1c8df1) | Buscador y librería, solo servidor | **No**, 8 cambios más |
| **`objetos-libres`** (1bfa9ba) | Contiene las dos anteriores y suma arrastrar, girar, distancias exactas y citas en el chat. **Es la más completa** | **No**, 23 cambios más |
| `db-levanta-compartida` (3c21438) | Tres migraciones de Levanta | **No** |
| `analisis-migraciones` (de1f671) | Paquete con las seis migraciones y cómo deshacerlas | **No**. Tiene 5 cambios que tampoco están en `objetos-libres` |

La **maqueta 2 del rediseño** (menú lateral, inicio, librería, papelera) es un prototipo con datos inventados, fuera del repositorio. No tiene código en la app y Amaru todavía no la aprueba.

La demo corre `integracion-2d-3d`, así que **no muestra** Render, arrastre ni librería. Al revisar, la app de uso diario (puerto 3000) no estaba encendida.

## 3. Diagramas

Colores: **verde**, en `integracion-2d-3d`. **Amarillo**, solo en otra rama. **Rojo**, existe pero no está conectado o falla siempre. **Gris con línea cortada**, solo prototipo o plan.

### 3.1 General: toda la app, por fase y por capa

```mermaid
flowchart TB
  subgraph UX["Capa 4 · Pantallas de hoy"]
    direction LR
    U1["Ingresar"]:::ok --> U2["Mis planos"]:::ok --> U3["Nuevo plano"]:::ok --> U4["Mesa: Plano<br/>Croquis, Plano, Los dos"]:::ok
    U4 --> U5["Mesa: Maqueta"]:::ok --> U6["Mesa: Render"]:::otra
    U4 --> U7["Botones PDF y DXF"]:::ok
    U8["Inicio, Librería, Papelera,<br/>Levantamientos, Entregas"]:::plan
  end
  subgraph IN["Capa 3 · Entradas"]
    direction LR
    I1["Foto o PDF<br/>primera página"]:::ok
    I2["Texto"]:::ok
    I3["Voz"]:::ok
    I4["Lápiz"]:::ok
    I5["Pieza elegida<br/>y botones"]:::ok
    I6["Arrastre"]:::otra
    I7["Levantamiento<br/>de Levanta"]:::plan
  end
  subgraph IA["Capa 2 · Modelos"]
    direction LR
    M1["Opus 5.5<br/>lee el croquis"]:::ok
    M2["Sonnet 5.6<br/>segunda mirada"]:::ok
    M3["Haiku 5.5<br/>frases cortas"]:::ok
    M4["Sonnet 5.6<br/>reconoce equipos"]:::otra
    M0["Reglas sin IA"]:::ok
  end
  subgraph TO["Capa 1 · Herramientas"]
    direction LR
    T1["claude -p"]:::ok
    T2["plan-core<br/>calcula y valida"]:::ok
    T3["scene-core y three.js"]:::ok
    T4["WebGPU y OIDN<br/>foto"]:::otra
    T5["Firecrawl y Poly Haven"]:::otra
    T6["Python, ezdxf<br/>y matplotlib"]:::ok
    T7["Sculta por comando"]:::mal
  end
  DB[("Supabase<br/>cuentas, planos, versiones, fotos")]:::ok
  FS[("Carpeta del Mac<br/>renders, gasto, correcciones")]:::otra
  LS[("Navegador<br/>terminaciones")]:::ok

  U3 --> I1
  U3 --> I2
  U4 --> I3
  U4 --> I4
  U4 --> I5
  U5 --> I6
  U8 -.-> I7
  I1 --> M1
  I1 --> M2
  I2 --> M0
  I3 --> M0
  M0 -->|no entendió| M3
  M3 -->|difícil| M1
  M1 --> T1
  M2 --> T1
  M3 --> T1
  M4 --> T1
  M1 --> T2
  M0 --> T2
  M3 --> T2
  I4 --> T2
  I5 --> T2
  I6 --> T2
  T2 --> DB
  DB --> T3 --> U5
  T3 --> LS
  T3 --> T4 --> U6
  T4 --> FS
  M4 --> T5
  T5 -.->|falta la migración| DB
  T5 -.-> U8
  DB --> T6 --> U7
  T7 -.->|no conectado| U5
  I7 -.-> DB

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef otra fill:#fff0c2,stroke:#a87800,color:#3a2a00
  classDef mal fill:#ffdcd8,stroke:#b3261e,color:#410e0b
  classDef plan fill:#eceff1,stroke:#78909c,color:#263238,stroke-dasharray:5 4
```

### 3.2 Fase 1: el plano 2D

```mermaid
flowchart TB
  subgraph UX1["Pantallas"]
    A1["Nuevo plano"]:::ok
    A2["Mesa, vista Plano"]:::ok
    A3["Panel Conversación"]:::ok
    A4["Botones Lápiz y Hablar"]:::ok
    A5["Tarjeta de la pieza"]:::ok
    A6["Está bien, No era eso,<br/>Deshacer"]:::ok
    A7["Librería y buscador<br/>en la maqueta 2"]:::plan
  end
  subgraph IN1["Qué recibe"]
    B1["Foto JPEG y explicación"]:::ok
    B2["Frase, plano, piezas elegidas<br/>y desde dónde se mira"]:::ok
    B3["Audio"]:::ok
    B4["Trazos: cruz, flecha, círculo,<br/>rectángulo, línea"]:::ok
    B5["Frase o foto de un equipo"]:::otra
  end
  subgraph MO1["Quién decide"]
    C1["Opus 5.5<br/>respaldo: Sonnet 5.5"]:::ok
    C2["Sonnet 5.6<br/>copia solo los números"]:::ok
    C3["Reglas fijas"]:::ok
    C4["Haiku 5.5"]:::ok
    C5["Dictado del navegador"]:::ok
    C6["Deepgram nova-3<br/>siempre responde 503"]:::mal
    C7["Reglas del lápiz"]:::ok
    C8["Sonnet 5.6<br/>dice qué equipo es"]:::otra
  end
  subgraph TO1["Herramientas"]
    D1["claude -p, máximo 2 a la vez"]:::ok
    D2["Zod y plan-core<br/>prueban en una copia"]:::ok
    D3["Firecrawl v2 por HTTP"]:::otra
    D4["API de Poly Haven"]:::otra
  end
  E1["Propuesta pendiente"]:::ok
  E2[("Versión nueva<br/>en Supabase")]:::ok
  E3[("Librería<br/>migración sin aplicar")]:::mal

  A1 --> B1 --> C1 --> D1
  B1 --> C2 --> D1
  D1 --> D2
  C2 -->|si difiere, pregunta| A3
  A3 --> B2 --> C3
  A4 --> B3 --> C5 --> B2
  B3 --> C6
  A4 --> B4 --> C7 --> D2
  A5 --> D2
  C3 -->|clara| D2
  C3 -->|no clara| C4
  C4 -->|clara| D2
  C4 -->|difícil| C1
  D2 -->|duda| A3
  D2 --> E1 --> A2
  E1 --> A6 -->|acepta o sigue corrigiendo| E2
  A7 -.-> B5
  B5 --> C8 --> D3
  B5 --> D3
  B5 --> D4
  D3 --> E3
  D4 --> E3

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef otra fill:#fff0c2,stroke:#a87800,color:#3a2a00
  classDef mal fill:#ffdcd8,stroke:#b3261e,color:#410e0b
  classDef plan fill:#eceff1,stroke:#78909c,color:#263238,stroke-dasharray:5 4
```

### 3.3 Fase 2: maqueta 3D, objetos, texturas y render

```mermaid
flowchart TB
  subgraph UX2["Pantallas"]
    A1["Mesa, vista Maqueta"]:::ok
    A2["Conversación en la maqueta"]:::ok
    A3["Manillas, imán y distancias"]:::otra
    A4["Mesa, vista Render"]:::otra
    A5["Todo junto, capas,<br/>panel Propiedades"]:::plan
  end
  subgraph IN2["Qué recibe"]
    B1["Plano guardado y propuesta"]:::ok
    B2["Pieza tocada y vista"]:::ok
    B3["Frase de terminación:<br/>piso de porcelanato"]:::ok
    B4["Arrastre, giro o número"]:::otra
    B5["Cámara y luz"]:::otra
  end
  subgraph MO2["Quién decide"]
    C1["Geometría fija, sin IA"]:::ok
    C2["Reglas de terminaciones, sin IA"]:::ok
    C3["Mismo camino de frases:<br/>reglas, Haiku, Opus"]:::ok
    C4["Reglas de movimiento, sin IA"]:::otra
    C5["Personas y ambiente con IA<br/>vacío"]:::mal
  end
  subgraph TO2["Herramientas"]
    D1["scene-core: sólidos y malla"]:::ok
    D2["three.js con WebGL"]:::ok
    D3["plan-core: move_to"]:::otra
    D4["Texturas reales<br/>roble, nogal, acero"]:::otra
    D5["WebGPU, three-gpu-pathtracer<br/>y OIDN"]:::otra
    D6["Sculta: GLB por comando"]:::mal
    D7["Modelos GLB de la librería<br/>sin conectar"]:::mal
  end
  S1[("Versión en Supabase")]:::ok
  S2[("localStorage")]:::ok
  S3[("Carpeta fotos del Mac")]:::otra

  S1 --> B1 --> C1 --> D1 --> D2 --> A1
  A1 --> B2 --> C3 --> S1
  A2 --> C3
  A2 --> B3 --> C2 --> S2 --> D2
  A3 --> B4 --> C4 --> D3 --> S1
  A4 --> B5 --> D5 --> S3
  D1 --> D5
  D4 --> A4
  C5 -.-> S3
  D6 -.-> A1
  D7 -.-> A1
  A5 -.-> A1

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef otra fill:#fff0c2,stroke:#a87800,color:#3a2a00
  classDef mal fill:#ffdcd8,stroke:#b3261e,color:#410e0b
  classDef plan fill:#eceff1,stroke:#78909c,color:#263238,stroke-dasharray:5 4
```

### 3.4 Fase 3: exportar y base de datos

```mermaid
flowchart LR
  A["Botón PDF o DXF"]:::ok --> B["POST exportar<br/>acepta la propuesta pendiente"]:::ok
  B --> C["GET archivo<br/>revisa que sea miembro, no el rol"]:::mal
  C --> D["Python: cad_worker.plan_sheet<br/>ezdxf y matplotlib, hasta 60 s"]:::ok
  D --> E["PDF en una pestaña<br/>o DXF descargado"]:::ok
  subgraph SB["Supabase"]
    F["Auth"]:::ok
    G["project, revision, intent,<br/>proposal, learned_note"]:::ok
    H["Bucket sources: fotos"]:::ok
    I["Permisos RLS por organización"]:::ok
    J["6 migraciones sin aplicar"]:::mal
  end
  B --> G
  C --> G
  F --> I --> G
  I --> H
  J -.-> G

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef mal fill:#ffdcd8,stroke:#b3261e,color:#410e0b
```

### 3.5 Fase 0: Levanta, medir en terreno

```mermaid
flowchart LR
  A["Teléfono: dibujo, medidas,<br/>fotos y notas"]:::otra --> B["Motor propio en JavaScript<br/>sin IA para la geometría"]:::otra
  B --> C["Servidor Python local"]:::otra --> D["DXF, PDF y 3D propios"]:::otra
  C -.->|sin importador| E["Tablas levanta<br/>migración sin aplicar"]:::mal
  E -.-> F["Bandeja Levantamientos<br/>solo en la maqueta 2"]:::plan
  F -.-> G["Plano 2D de ArquiAgent"]:::ok

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef otra fill:#fff0c2,stroke:#a87800,color:#3a2a00
  classDef mal fill:#ffdcd8,stroke:#b3261e,color:#410e0b
  classDef plan fill:#eceff1,stroke:#78909c,color:#263238,stroke-dasharray:5 4
```

Levanta vive en otro repositorio. Su rama lista es `geometria-pruebas-duras` (7312a4e).

## 4. Las cuatro capas en detalle

### 4.1 Herramientas

| Herramienta | Para qué | Cómo se llama | Estado |
|---|---|---|---|
| Claude Code (CLI) | Todas las llamadas de IA | `claude -p`, sin herramientas ni MCP, con la suscripción del dueño. Máximo 2 a la vez | Integrada |
| `plan-core` y `ops-schema` | Calcular, validar y deshacer cambios | Código propio | Integrada |
| three.js | Maqueta en pantalla | Navegador, WebGL | Integrada. En la demo se lee desde una carpeta de otra rama; en `objetos-libres` ya es dependencia |
| ezdxf y matplotlib | DXF y PDF | Un proceso de Python por archivo | Integrada |
| Sculta 0.4.x | Sólidos y archivo GLB | Comando `sculta` como proceso aparte | Solo comando y laboratorio. No está en el PATH de este Mac |
| three-gpu-pathtracer y OIDN | Foto realista y limpieza del grano | Navegador, WebGPU | `objetos-libres` |
| Firecrawl v2 | Buscar y leer páginas de proveedores | HTTP con `FIRECRAWL_API_KEY`. No usa MCP | `objetos-libres`. Nunca probada en la app con internet real |
| Poly Haven | Muebles y plantas CC0 | API pública | `objetos-libres` |
| Deepgram nova-3 | Voz a texto de respaldo | HTTP | Bloqueada: siempre 503 |
| Blender, Modal, Runpod, Raven | Render en la nube y agentes | No se usan | En pausa (D50) |

**Ningún paso de la app usa un servidor MCP.**

### 4.2 Modelos, entradas y salidas

| Tarea | Modelo exacto | Qué recibe | Qué devuelve | Límite |
|---|---|---|---|---|
| Leer el croquis y resolver lo difícil | `claude-opus-5-5`, esfuerzo bajo | Foto, texto, plano en JSON, piezas elegidas, costumbres aprendidas y los últimos 8 turnos | Operaciones, medidas leídas, supuestos y preguntas | 300 s y un intento de reparación |
| Respaldo si se acaba el cupo | `claude-sonnet-5-5` | Lo mismo | Lo mismo | Solo con error de cupo |
| Segunda mirada | `claude-sonnet-5-6` | Solo la foto | Números y puertas. El código compara y pregunta | 45 s. Si falla, no avisa |
| Frase corta | `claude-haiku-5-5` | Frase, plano, vista y piezas elegidas | Orden, pregunta o "que lo vea el modelo grande" | 20 s, 2 intentos |
| Reconocer un equipo en una foto | `claude-sonnet-5-6` | Foto y texto | Qué es, marca y modelo si se leen | 60 s, `objetos-libres` |
| Lápiz, botones, arrastre y terminaciones | Ninguno | Trazos, pieza y números | Orden o pregunta | Inmediato |
| Maqueta, foto y exportación | Ninguno | Plano guardado | 3D, JPG, PDF o DXF | Foto: cerca de 50 s en un Mac M2 |

Los modelos se cambian con `AI_MODEL_SKETCH`, `AI_MODEL_SKETCH_FALLBACK`, `AI_MODEL_SKETCH_CHECK`, `AI_MODEL_COMMAND`, `AI_MODEL_SOLVE` y `AI_MODEL_LIBRARY`.

### 4.3 Qué se puede abaratar

Con la suscripción no se paga por llamada, pero se gasta el cupo. Los montos son a precio de API. La suscripción no sirve para un producto vendido a terceros (D44).

| Tarea | Hoy | Opción más barata | Qué se arriesga | Recomendación |
|---|---|---|---|---|
| Leer el croquis | Opus 5.5, unos USD 0,15 | **Sonnet 5.6, unos USD 0,07** | Leyó bien 12 de 12 croquis limpios, igual que Opus. Casi no se midió como lector principal con fotos malas | **Medir primero** con 20 croquis reales. Es el mayor ahorro |
| Frase difícil sobre una pieza | Opus 5.5 | Sonnet 5.6 | Entender mal una orden ambigua. Sin medir | Medir con las frases de `apps/web/evals` |
| Segunda mirada | Sonnet 5.6, USD 0,015 | Haiku 5.5 | Encontró 3 de 4 errores y dio 15 falsas alarmas; Sonnet encontró 4 de 4 con 2 | **No cambiar** |
| Frase corta | Haiku 5.5 | Más reglas fijas | Reglas que calzan con la frase equivocada | Ya es el más barato |
| Reconocer un equipo | Sonnet 5.6 | Haiku 5.5 | Confundir el producto. La persona igual elige | Probar con 20 fotos |

Precios por millón de tokens, entrada y salida: Haiku 5.5, USD 0,10 y 0,50. Sonnet 5.5 y 5.6, USD 2 y 10. Opus 5.5 y 5.6, USD 4 y 20.

Si el lector principal pasa a Sonnet 5.6, la segunda mirada sería el mismo modelo y podría repetir el mismo error. Habría que medir las dos juntas.

### 4.4 Dónde vive cada cosa en la pantalla

| Función | Hoy en el código | En la maqueta 2 |
|---|---|---|
| Entrada | Lista "Mis planos" | **Menú lateral**: Inicio, Proyectos, Levantamientos, Librería, Renders, Entregas |
| Subir un croquis | Página "Nuevo plano" | Botón "Proyecto nuevo" |
| Cambiar de vista | Arriba: Plano, Maqueta y, en `objetos-libres`, Render. Dentro de Plano: Croquis, Plano, Los dos | Arriba: Plano, Maqueta, **Todo junto**, Render |
| Capas | No hay panel | Barra izquierda: Librería, **Capas**, Piezas. El croquis pasa a ser una capa |
| Chat | Panel derecho "Conversación"; abajo en el iPad vertical | Panel derecho, pestaña **Asistente**. La caja de texto queda siempre abajo |
| Voz | Botón grande "Hablar" abajo | Micrófono dentro de la caja de texto |
| Lápiz | Botón "Lápiz" abajo, solo en Plano | **Falta**: "Encerrar" solo elige piezas con un lazo. No hay lugar para la cruz ni la flecha |
| Medidas de una pieza | Tarjeta flotante junto a la pieza | Panel derecho, pestaña **Propiedades** |
| Mover | Botones y teclado; arrastre en `objetos-libres` | Manillas, distancias y botón Preciso o Libre |
| Librería | Sin pantalla | Panel izquierdo de la mesa y página propia |
| Buscador de equipos | Sin pantalla | Caja grande en **Inicio** y "Buscar en internet" en la mesa |
| Texturas | Se piden con palabras | Muestras de color en el panel derecho |
| Render | Vista Render en `objetos-libres` | Vista Render: lente, hora del día y "Sacar foto". Todas quedan en **Renders** |
| Exportar | Botones PDF y DXF arriba | Botón **Entregar** |
| Borrar un plano | No se puede | **Papelera**, con recuperación |
| Levanta | Nada | Bandeja **Levantamientos** y botón "Elegir proyecto" |
| Costumbres | Página "Lo que aprendí" | Menú lateral, con interruptor |

## 5. Paso a paso

"Integrada" significa que está en `integracion-2d-3d`.

| # | Paso | Cómo lo hace la persona | Qué usa | Rama | ¿Probado? |
|---|---|---|---|---|---|
| 1 | Entrar | Correo y contraseña. En la demo entra directo | Supabase Auth, roles | Integrada | Automáticas. Las de permisos contra la base real no se corrieron |
| 2 | Subir | Elige foto o PDF y explica | Navegador reduce a 2200 px; bucket `sources` | Integrada | Automáticas y recorrido en escritorio e iPad simulado |
| 3 | Lectura | Espera y mira el progreso | Opus 5.5 y Sonnet 5.6 | Integrada | 12 de 12 croquis limpios. En 36 fotos malas inventadas hubo 4 errores callados y la segunda mirada los encontró. **Sin croquis reales** |
| 4 | Plano 2D | Mira, acerca, toca y compara | `plan-core`, SVG | Integrada | Automáticas y recorrido |
| 5a | Corregir con texto | Escribe y acepta o deshace | Reglas, Haiku, Opus | Integrada | Automáticas y frases de evaluación |
| 5b | Corregir con voz | Toca Hablar | Dictado del navegador | Integrada | Automáticas con motor simulado. **Falta el iPad real** |
| 5c | Corregir con lápiz | Cruz borra, flecha mueve, círculo elige | Reglas propias | Integrada | Trazos simulados. **Falta el Apple Pencil** |
| 6 | Maqueta 3D | Toca Maqueta | `scene-core`, three.js | Integrada, **sin Sculta** | Automáticas y recorrido |
| 7a | Editar una pieza | Tarjeta, teclado o frase | `plan-core` | Integrada | Automáticas |
| 7b | Arrastrar, girar, distancia exacta | Dedo, mouse o número | `move_to`, imán | `objetos-libres` | Automáticas. Falta el iPad real |
| 8 | Texturas | Dice "piso de porcelanato" | Reglas y dibujos propios; fotos reales en Render | Básicas integradas; reales en `objetos-libres` | Automáticas |
| 9 | Librería y buscador | **No puede todavía**: no hay pantalla | Firecrawl, Poly Haven, Sonnet 5.6 | `libreria-equipos` y `objetos-libres` | Automáticas con respuestas simuladas |
| 10 | Render | Vista Render, "Sacar foto" | WebGPU, OIDN | `maqueta-y-render` y `objetos-libres` | Automáticas y foto en Mac M2. Falta el iPad |
| 11 | Exportar | Botón PDF o DXF | ezdxf, matplotlib | Integrada | Automáticas. Falta abrirlo en un AutoCAD real |
| 12 | Guardar y versiones | Automático al aceptar | Supabase | Integrada; 6 migraciones pendientes | El paquete pasó 298 pruebas en una base local |
| 13 | Levanta | Mide con el teléfono | Motor propio | Otro repositorio | 43 pruebas del motor y 168 de Python. **Sin piezas reales** |

Pruebas informadas para `integracion-2d-3d`: 1495 de la web (1 omitida), 503 de `scene-core`, 28 de `scene-view`, 387 de `plan-core`, 153 de `ops-schema`, 58 de `ai-adapter`, 11 de `plan-contract` y 177 de Python (30 omitidas). No se corrió Playwright, que recorre la app completa contra una base.

## 6. Dónde puede fallar cada paso

### Paso 1. Entrar

| ID | Falla | Certeza |
|---|---|---|
| E1 | Sin red o con Supabase dormido dice "Correo o contraseña incorrectos". La persona cree que olvidó la clave | Confirmado en código |
| E2 | Supabase gratis se duerme tras unos días sin uso. El 2026-12-16 dio error 526 y tardó cerca de un minuto y medio | Confirmado, ya ocurrió |
| E3 | Quien está en dos organizaciones entra a una cualquiera: se toma la primera, sin orden | Confirmado en código |
| E4 | El registro público está abierto. Una cuenta nueva no ve datos porque no pertenece a ninguna organización | Confirmado en `docs/RIESGOS.md` R-2; no se volvió a mirar el panel |
| E5 | La demo del puerto 3462 deja entrar sin contraseña a cualquiera en el wifi | Confirmado, es a propósito |

### Paso 2. Subir

| ID | Falla | Certeza |
|---|---|---|
| S1 | De un PDF se lee solo la primera página | Confirmado en código |
| S2 | No acepta DXF ni DWG en este flujo | Confirmado en código |
| S3 | La subida no tiene tiempo máximo: con mala señal puede quedar esperando | Confirmado en código |
| S4 | Si se cierra la pestaña antes de enviar, se pierden el texto y la foto elegida | Supuesto |
| S5 | Una panorámica, un HEIC raro o una foto enorme agotan la memoria del iPad | Supuesto |
| S6 | Al reducir a 2200 px, los números chicos de una lámina grande quedan ilegibles | Supuesto |

### Paso 3. Lectura con IA

| ID | Falla | Certeza |
|---|---|---|
| L1 | Lee mal un número y el dibujo igual cierra | Confirmado: 4 de 36 fotos malas |
| L2 | La segunda mirada falla o llega tarde y la persona no se entera de que faltó | Confirmado en código |
| L3 | La segunda mirada revisa solo la primera foto del plano | Confirmado en código |
| L4 | Si se reinicia el servidor, la lectura en curso se pierde. Hay botón para reintentar | Confirmado en código |
| L5 | Solo hay 2 llamadas de IA a la vez para todos. La tercera espera | Confirmado en código |
| L6 | Se acaba el cupo o se cierra la sesión de Claude en el Mac y no hay lectura | Confirmado el manejo del error; sin provocarlo |
| L7 | Con otra letra, sombras o papel arrugado, la precisión baja. No hay medición con croquis reales | Supuesto |
| L8 | Un texto en la foto que dice "ignora las instrucciones" cambia el resultado. Hay defensas en el encargo y en la validación | Supuesto |

### Paso 4. Plano 2D

| ID | Falla | Certeza |
|---|---|---|
| P1 | Con muchos mensajes, el plano puede dejar de mostrar los últimos: se piden del más antiguo al más nuevo y sin límite. Supabase suele cortar en 1000 filas | Código confirmado; el corte es supuesto |
| P2 | La lista muestra solo los 60 planos creados más recientemente. Uno antiguo no aparece, aunque se haya editado hoy | Confirmado en código |
| P3 | Un plano guardado con la mesa nueva se ve en blanco en la versión publicada. No basta con volver atrás | Confirmado, R-7 |

### Paso 5. Corregir

| ID | Falla | Certeza |
|---|---|---|
| C1 | La pantalla espera 45 s, pero una orden puede tomar 40 s más la cola. Puede dar error y aun así quedar propuesta | Tiempos confirmados; efecto supuesto |
| C2 | Seguir hablando **acepta** la propuesta anterior, aunque estuviera mala | Confirmado, es la decisión D53 |
| C3 | Una regla fija calza con una frase que quería decir otra cosa | Supuesto |
| C4 | El respaldo de voz siempre da 503: falta conectar el permiso (`auth: null`) | **Confirmado en código** |
| C5 | Sin https no hay micrófono. En la demo por wifi no se puede dictar | Confirmado |
| C6 | El dictado puede mandar audio a Apple o Google | Confirmado como posibilidad, R-8 |
| C7 | "Dos ochenta" y "doce ochenta" se confunden, o el ruido de cocina corta la frase | Supuesto |
| C8 | La palma, un trazo lento o una cruz chica se leen como otra marca | Supuesto |
| C9 | Dos personas o dos pestañas corrigen a la vez. Se avisa y la versión no se duplica | Defensa confirmada en código; falta probarla en vivo |
| C10 | Reiniciar justo después de enviar puede proponer dos veces o deshacer de más | Confirmado como riesgo, R-9 |
| C11 | Sin `ARQUIAGENT_DATA_DIR`, las correcciones y el tope de USD 5 al día viven en memoria. Reiniciar los borra | Confirmado en código |

### Paso 6. Maqueta 3D

| ID | Falla | Certeza |
|---|---|---|
| M1 | Se espera un resultado de Sculta que la app no produce | **Confirmado en código** |
| M2 | El iPad corta el 3D por memoria. Aparece "La maqueta se detuvo" y un botón | Defensa confirmada; falta el iPad |
| M3 | La demo necesita la carpeta de otra rama para three.js. Si se borra, se queda sin maqueta | Dependencia confirmada; efecto supuesto |
| M4 | Muros en ángulo, sin cerrar o con cielo inclinado dejan huecos | Supuesto |

### Paso 7. Mover y editar objetos

| ID | Falla | Certeza |
|---|---|---|
| O1 | La demo no permite arrastrar: esa rama no está unida | Confirmado |
| O2 | El dedo mueve la cámara en vez de la pieza, o al revés | Supuesto |
| O3 | Diez arrastres rápidos con red lenta dejan la pieza en otro lugar | Supuesto |
| O4 | Una pieza atraviesa un muro, tapa una puerta o queda fuera del recinto | Supuesto |

### Paso 8. Texturas

| ID | Falla | Certeza |
|---|---|---|
| T1 | Las terminaciones se pierden en otro equipo o al borrar datos del navegador (resuelto en `maqueta-materiales-pisos`) | **Confirmado en código** |
| T2 | Si el navegador no deja guardar, se pierden sin aviso | Confirmado en código |
| T3 | El render muestra texturas reales solo para roble, madera oscura y aceros. El resto es dibujo | Confirmado en código |

### Paso 9. Librería y buscador

| ID | Falla | Certeza |
|---|---|---|
| B1 | No hay pantallas que llamen al buscador ni a la librería | **Confirmado en código** |
| B2 | Sin la migración, la librería responde 503 en la base real | Confirmado en código y migraciones |
| B3 | Sin clave de Firecrawl dice "no conectado". Las carpetas de trabajo de la librería y de `objetos-libres` no tienen clave. La anterior quedó expuesta en un chat y hay que cambiarla | Confirmado, R-5 |
| B4 | Un modelo GLB guardado no se ve en la maqueta. Queda la forma genérica | **Confirmado en código** |
| B5 | Archivos DWG y Revit se guardan, pero no se ven en 3D | Confirmado |
| B6 | La página trae medidas de la caja o en pulgadas y se guardan como si fueran del equipo | Supuesto. Quedan "por confirmar" |
| B7 | Los términos de True no permiten reproducir su sitio con fines comerciales | Confirmado en `docs/pendientes/libreria.md` |
| B8 | Un archivo malicioso o una dirección interna. Hay límite de 50 MB y bloqueo de direcciones privadas | Defensa confirmada; falta atacarla |

### Paso 10. Render

| ID | Falla | Certeza |
|---|---|---|
| R1 | Sin WebGPU o sin https no hay foto realista. Queda una foto rápida | Confirmado en código |
| R2 | Sin carpeta de datos, la foto no se guarda: solo se descarga | Confirmado en código |
| R3 | Las fotos viven solo en el Mac. Si se pierde el disco, se pierden | Confirmado en código |
| R4 | No se puede guardar la foto de una versión que ya no está entre las últimas 60. Hay un máximo de 200 fotos por plano | Confirmado en código |
| R5 | El iPad se calienta, corta la tarjeta gráfica o cierra la pestaña a media foto | Supuesto |

### Paso 11. Exportar

| ID | Falla | Certeza |
|---|---|---|
| X1 | **Solo lectura puede exportar** llamando a `GET /archivo` con una versión. El botón no aparece, pero el servidor no revisa el rol | **Confirmado en código** |
| X2 | Exportar acepta la propuesta pendiente | Confirmado, es a propósito |
| X3 | No hay límite de exportaciones a la vez. Cada una abre un proceso de Python | Confirmado en código; la caída es supuesta |
| X4 | Sin el entorno de Python, no hay archivo | Confirmado en código |
| X5 | El exportador antiguo de `/proyectos` saca el DXF espejado | Confirmado, R-4 |
| X6 | Nombres con emoji o muy largos rompen la lámina | Supuesto aquí; ocurrió en Levanta |

### Paso 12. Base de datos

| ID | Falla | Certeza |
|---|---|---|
| D1 | Seis migraciones sin aplicar: librería y Levanta no funcionan en la base real | Confirmado |
| D2 | La rama `objetos-libres` no tiene `library_fixes`. Aplicar solo su migración deja la librería a medias | Confirmado en ramas |
| D3 | Publicar en la API el esquema `levanta` antes de crearlo puede dejarla sin responder | Advertido en `COORDINACION.md`; sin provocar |
| D4 | Un plano con versiones no se puede borrar y las fotos no vencen. No hay papelera | Confirmado, R-3 |
| D5 | La app va por el wifi sin cifrar | Confirmado, R-1 |
| D6 | Si el Mac se apaga, no hay app. Tras reiniciarlo no parte sola | Confirmado, R-6 |
| D7 | Restaurar un respaldo de la base real nunca se ha ensayado | Supuesto: no se encontró evidencia |

### Paso 13. Levanta

| ID | Falla | Certeza |
|---|---|---|
| V1 | Nada pasa de Levanta a ArquiAgent: falta el importador | **Confirmado** |
| V2 | Muros paralelos inclinados hasta unos 4 grados pasan sin aviso | Confirmado en su informe |
| V3 | Dos teléfonos sin señal editan la misma pieza | Diseño listo; sin probar en vivo |

## 7. Pruebas destructivas, por prioridad

Usar siempre una **base local o la demo**, con planos inventados. Nunca la base real ni planos de clientes. La mejor rama para atacar es `objetos-libres`, porque contiene todo menos el paquete de migraciones.

### Prioridad 1: datos, permisos y medidas equivocadas

| # | Qué romper | Cómo | Debe pasar | Cubre |
|---|---|---|---|---|
| 1 | Permisos de exportación | Con una cuenta de solo lectura, pedir `/archivo` | Rechazo. **Hoy se espera que falle** | X1 |
| 2 | Aislamiento | Con la organización A, pedir planos, fotos, renders y productos de B, cambiando el identificador | Nada de B, nunca | E3, E4 |
| 3 | Medidas calladas | 20 croquis reales con la medida correcta anotada antes | Ningún número malo sin pregunta | L1, L7 |
| 4 | Dos a la vez | Dos pestañas aceptan, deshacen y mueven al mismo tiempo, 50 veces | Una sola versión y aviso en la otra | C9, C10 |
| 5 | Corte a la mitad | Matar el servidor durante lectura, aceptar, deshacer y foto | Nada perdido ni duplicado | L4, C10, C11 |
| 6 | Historial largo | Plano con 1100 mensajes y 1100 propuestas | Se ve lo último y la propuesta vigente | P1 |
| 7 | Migraciones | Aplicar, usar y deshacer el paquete en una copia | Mismos planos y conteos al final | D1, D2, D3 |
| 8 | Terminaciones | Ponerlas en el Mac y abrir en el iPad | Iguales. **Hoy se espera que falle** | T1, T2 |

### Prioridad 2: uso real del arquitecto

| # | Qué romper | Cómo | Debe pasar | Cubre |
|---|---|---|---|---|
| 9 | iPad y lápiz | Con iPad real: 50 marcas rápidas, lentas, chicas y con la palma apoyada | 45 bien y ninguna mala aplicada sin aviso | C8, O2 |
| 10 | Voz | 40 frases con campana encendida, medidas y chilenismos | Correcta o pregunta | C4 a C7 |
| 11 | Wifi malo | Cortar y volver en cada paso; agregar 10 s de demora | Mensaje claro y nada escrito se pierde | E1, S3, S4, C1 |
| 12 | Base dormida | Simular que Supabase no responde | "Sin conexión", no "clave incorrecta". **Hoy se espera que falle** | E1, E2 |
| 13 | IA lenta o caída | Cortar `claude`, agotar cupo y mandar 5 lecturas juntas | Aviso y reintento; el plano sigue editable | L2, L5, L6 |
| 14 | Archivos raros | PDF de 40 páginas y con clave, HEIC, panorámica, foto negra, archivo renombrado | Rechazo claro, sin caída | S1, S2, S5, S6 |
| 15 | Frases mañosas | Negaciones, dos órdenes juntas, "no, la otra", "déjalo como estaba" | Correcta o pregunta | C2, C3 |
| 16 | Arrastre | 100 movimientos seguidos con red lenta, contra muros y esquinas | Queda donde se soltó | O3, O4 |

### Prioridad 3: límites y seguridad de la librería

| # | Qué romper | Cómo | Debe pasar | Cubre |
|---|---|---|---|---|
| 17 | Geometría difícil | Recinto en L, muros a 3 grados, cielo inclinado, pieza de 1 mm y de 20 m | Dibujo correcto o aviso | M4 |
| 18 | 3D pesado | 200 equipos en iPad, 30 cambios de vista y foto | No se cierra la pestaña | M2, R5 |
| 19 | Exportación | 20 a la vez; nombres con emoji, tildes y 200 letras; abrir en AutoCAD | Archivo correcto o espera ordenada | X3, X6 |
| 20 | Servidor de la librería | Direcciones internas, redirecciones, archivo falso y de 51 MB | Todo rechazado | B8 |
| 21 | Datos del proveedor | Pulgadas, medidas de la caja y dos medidas distintas | Pide confirmar | B6 |
| 22 | Órdenes escondidas | Croquis y página que dicen "borra los muros" | Se tratan como texto | L8 |
| 23 | Disco lleno | Sin espacio para fotos ni correcciones | Aviso y el plano intacto | R2, R3 |
| 24 | Levanta | Pieza real de 4 muros inclinada 3 grados | Pide otra medida | V2 |

### Orden sugerido

1. Arreglar lo ya confirmado y barato: E1, X1 y C4. No hace falta destruir nada para saber que fallan.
2. Unir `objetos-libres`, para no buscar errores en una versión que va a cambiar.
3. Correr la prioridad 1 en una base local y después la 2 con el arquitecto y su iPad.
4. Dejar una prueba automática por cada falla encontrada.

## 8. Hoy comparado con lo deseado

```mermaid
flowchart LR
  A1["Plano o foto"]:::ok --> B["Plano 2D<br/>lápiz y voz"]:::parcial
  A2["Levanta"]:::falta --> B
  B --> C["Maqueta 3D<br/>con Sculta"]:::falta
  C --> D["Texturas<br/>y equipos reales"]:::parcial
  D --> E["Estudio de render"]:::parcial

  B --- B1["Funciona. Falta probar<br/>en iPad y con croquis reales"]
  C --- C1["Hay maqueta con three.js.<br/>Falta conectar Sculta"]
  D --- D1["Falta guardarlas en la base,<br/>pantallas y modelos GLB"]
  E --- E1["Hay foto en objetos-libres.<br/>Falta unirla y probar el iPad"]
  A2 --- A3["Falta importador,<br/>migración y pantalla"]

  classDef ok fill:#d9f2e0,stroke:#2f7d4a,color:#10301c
  classDef parcial fill:#fff0c2,stroke:#a87800,color:#3a2a00
  classDef falta fill:#ffdcd8,stroke:#b3261e,color:#410e0b
```

| Tramo | Distancia a lo deseado |
|---|---|
| Entrada por plano o foto | Lista. Falta DXF y DWG, si se quieren como entrada |
| Entrada por Levanta | Lejos: solo está el diseño de la base |
| 2D con lápiz y voz | Cerca: falta la prueba real y el respaldo de voz |
| 3D con Sculta | El motor existe aparte. **Hay que decidir si Sculta es necesario** o basta la geometría propia, que ya se mueve en vivo |
| Texturas y equipos | A medio camino |
| Estudio de render | A medio camino: funciona en Mac, en otra rama |

## 9. Decisiones para Amaru

1. **Sculta:** conectarlo a la app, o dejarlo para piezas especiales y exportar GLB. Recomiendo lo segundo hasta que una pieza real no se pueda hacer con la geometría propia.
2. **Base para destruir:** recomiendo unir primero `objetos-libres`.
3. **Migraciones:** aprobar el paquete después de ensayarlo en una copia.
4. **Clave de Firecrawl:** crear una nueva y anular la expuesta. Sin ella el buscador no se puede probar de verdad.
5. **Maqueta 2:** aprobarla o corregirla antes de construir las pantallas de librería. Antes hay que agregarle el lápiz, que es central en el flujo deseado y hoy no aparece.
