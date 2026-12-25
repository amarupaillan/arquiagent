# Encargo 12 · Que los modelos sean expertos (objetivo de Amaru, 2026-12-24)

Palabras de Amaru: "Debemos hacer un knowledge base de cada parte del software y que realmente sean expertos. Ese es el objetivo ahora." Hoy los modelos "son guaguas, no saben nada".

## Lo que falló en su prueba (plano grande de Plano A, en su Mac)

| En el plano | Lo que leyó la app |
|---|---|
| Sillas | Equipos |
| Islas flotantes (barra de ensaladas) | Una pared |
| Una ventana | No la reconoció |
| Plantas | No las reconoció |

Estos cuatro casos son la primera prueba: cada uno queda como caso fijo, con su recorte de la hoja y la respuesta correcta.

## A. Leer por capas y por zonas, con progreso · Lector + Rendimiento

1. El plano se lee en pasadas separadas, en este orden: **estructura** (muros, vanos, ventanas) → **equipos** → **mobiliario y lo demás** (sillas, mesas, islas, plantas). Cada pasada recibe solo su guía y lo ya leído por las anteriores.
2. Cada pasada va **por zonas** del plano (recortes con borde compartido), no la hoja completa de una vez. Lo que cruza dos zonas se une con código, no con el modelo.
3. **Pantalla de carga con progreso real:** qué pasada va, qué zona, cuánto lleva encontrado ("Muros: 42 · Equipos: zona 3 de 8"). El plano se va dibujando a medida que llega cada capa.
4. Lo que no se reconoce **se pregunta** (regla 4 de `CONTEXT.md`); no se convierte en equipo ni en muro por descarte. Tiene que existir el tipo "mobiliario" y "vegetación" o equivalente en el esquema antes de usarlo (primero `ops-schema`).
5. Lector es dueño de las pasadas y las guías; Rendimiento, de los recortes, la memoria (Mac de 8 GB, iPad) y la pantalla de progreso. Acuerden el contrato entre los dos en `contratos/` antes de programar.
6. Medir antes y después en Plano A y Plano B, con el mismo método de los 9 de 10, sumando los cuatro casos de arriba. Informar también el tiempo total y el costo por plano.

## B. Bases de conocimiento, una por parte del software · cada chat la suya

Viven en `knowledge/` con el formato y las reglas de `knowledge/INDEX.md` (dato con fuente; lo de oficio, "por confirmar con el arquitecto"; máximo 150 líneas por guía; las elige el código).

| Guía | Dueño | Contenido mínimo |
|---|---|---|
| `leer-plano-estructura` | Lector | Cómo se dibujan muros, vanos, puertas, ventanas, ejes, cotas; qué NO es muro (islas, mesones, barras) |
| `leer-plano-equipos` | Lector + Catálogo | Símbolos y códigos de equipos de cocina; cómo distinguir equipo de mueble |
| `leer-plano-mobiliario` | Lector | Sillas, mesas, barras de autoservicio, plantas, artefactos sanitarios |
| `equipos-de-cocina` | Catálogo | Familias, medidas típicas con fuente, conexiones, qué dato trae una ficha |
| `maqueta` | Maqueta y componentes | Cómo se describe y se edita la maqueta: materiales, alturas, piezas, palabras del arquitecto |
| `componentes` | Maqueta y componentes | Cómo se arma una pieza a medida (repisa, mesón, campana): partes, uniones, espesores |
| `instalaciones` | Instalaciones | Agua, desagüe, gas, electricidad, extracción: símbolos y reglas con su artículo |
| `foto-final` | Render | Luz, cámara, materiales para la foto |

**Asistente** es dueño del mecanismo: que **todos** los modelos del software reciban su guía según la tarea (hoy solo `apps/web/lib/understand/knowledge.ts`), y revisar el prompt general de cada llamada a la IA. Entrega una tabla: llamada → modelo → guías que recibe. Cada guía nueva entra con casos de prueba que fallan sin ella y pasan con ella; si no mejora una medición, no entra.

## C. Librería: originales bloqueados, propios libres · Catálogo

1. Cada pieza de la librería lleva una marca clara: **original de marca (no editable)** o **propio (editable)**. Hoy hay equipos de marca que se pueden editar: eso es el defecto a corregir. La app lo hace cumplir en código, no solo en la etiqueta.
2. Revisar la librería completa y etiquetar. Lo dudoso queda como "por confirmar" y bloqueado.
3. Traer equipos **originales** de cualquier marca, ojalá en **Revit (RFA) o DWG**, con el scraper y los créditos de Firecrawl (Amaru lo pidió así el 24 dic; anotar en `estado.md` cuántos créditos se gastan). Cada uno con fuente, fecha y permiso registrado. La app abre el formato tal como llega.
4. Sigue pendiente: carga por carpeta de los 151 DWG y abrir Revit.

## D. Diseñador de componentes · chat nuevo "Maqueta y componentes"

Pedido: para una pieza a medida (ej. una estantería con cosas muy específicas) se abre un **diseñador de componentes**, "literalmente un Blender": edición muy libre, y la IA ayuda a partir de una descripción.

1. Primero un documento corto de diseño con lo que ya existe (`scene-core/src/component`, etapa 3 del plan maestro) y qué falta; sin construir un Blender entero: partir por piezas hechas de partes (cajas, tableros, tubos, patas) que se mueven, estiran, copian y unen, con medidas exactas en mm.
2. La IA emite operaciones del esquema, nunca edita directo; se ve la propuesta y se acepta.
3. Tiene que funcionar con lápiz y dedos en el iPad.
4. Solo se abre sobre piezas propias; un original de marca no entra al diseñador.
