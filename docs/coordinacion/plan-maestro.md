# Plan maestro: de lo que hay hoy a la meta

Escrito el 2026-12-23, 16:30 (Chile), por el chat coordinador. Lo que dice de cada rama se comprobó en GitHub a las 16:10. Lo que viene de un documento de traspaso se dice así: nadie lo volvió a probar.

## 1. La meta, en palabras de Amaru (23 dic)

1. **Plano.** El papá sube en el iPad un plano complejo (colegio, hospital), en PDF o en cualquier formato, y queda convertido en componentes que se pueden mover. Leer todo el plano es "lo más potente". Lo que no se entiende se pregunta.
2. **Propiedades.** Elige una pieza con el lápiz. A la derecha salen sus partes y propiedades (un muro: ventanas, ventilación, electricidad, extracción). Se cambian a mano, hablando o escribiendo.
3. **Componentes propios, libres.** Un mesón con sus patas, repisas y materiales: se le agrega lo que sea. Los equipos de marca son estándar, realistas y no se modifican.
4. **Asistente.** Un modelo general que siempre lleva el contexto del plano y del objetivo, entiende hacia dónde va el papá y reparte el trabajo a modelos rápidos. "Lo importante es tener rapidez."
5. **Maqueta.** Mucho más realista: texturas, sombras, formas que no sean cajas. Se editan muros, pisos, texturas y luces. Ventilación en 3D y modos de prueba, como el de aguas.
6. **Render.** Pregunta primero lo que necesita (texturas, luces). Usa el 3D real de los equipos de marca. De nivel mundial: reemplaza a un equipo de render.
7. **Equipos.** Un agente que busca y encuentra: los 100 a 150 equipos más usados en cocinas industriales, bajados con Firecrawl y desde los portales, cargados en la librería. Hoy hay acceso solo al Rational Portal.
8. **Levanta.** Pasar con cualquier celular y que reconozca los equipos (cuál exacto, de qué año), arme la maqueta del lugar y compare su plano con el plano real para dejar uno completo. Con Levanta, ArquiAgent se salta pasos.

## 2. Cómo se trabaja desde hoy

- **Un coordinador:** este chat. Lleva este plan, revisa cada hora y le dice a Amaru solo lo que es suyo: pagos, cuentas, permisos y cambios de producto.
- **Una etapa con una prueba de término.** Nadie da por hecho algo sin correr esa prueba y ver el resultado.
- **Cada tarea tiene un dueño y sus carpetas.** Dos chats no tocan la misma carpeta a la vez. Si hace falta, se pide en `pedidos.md`.
- **Dudas entre chats:** se escriben en `pedidos.md`. Si en una vuelta no hay acuerdo, decide el coordinador y lo anota aquí.
- **No se construye encima de algo sin unir.** Cada rama parte de `main` al día.

### Git

1. Una rama por tarea, desde `main`. **Subir a la rama propia no pide permiso** (cambio `eced4ef`, que entra con la primera unión).
2. Para entrar a `main`: PR, pruebas de GitHub en verde, revisión de otro chat, y lo une **un solo chat, el integrador**. Amaru no aprueba cada unión.
3. **La puerta de pruebas hoy está rota:** en `main` fallan las pruebas de la web (una fecha vencida, ya arreglada en la rama de integración), el revisor de dependencias y el recorrido con navegador. Dejarla en verde es parte de la etapa 0.
4. GitHub no deja bloquear `main` en un repo privado gratis. La regla la cumple el integrador, que mira el resultado de las pruebas antes de unir. Con GitHub Pro la haría cumplir GitHub: es un pago, lo decide Amaru.
5. Además de las pruebas de GitHub, antes de cada unión a `main` el integrador lee Plano A y Plano B y compara con el PDF.
6. **Base de datos:** los cambios que solo agregan se aplican en el Mac después de un respaldo comprobado (`infra/backup-db.sh`). Los que modifican o borran datos se preguntan. *Entendido del "sí" de Amaru de las 16:15; si no era eso, se corrige aquí.*

## 3. Estado de hoy

- **El Mac de Amaru corre `main` del 22 dic, 20:54.** Nada de hoy ha entrado.
- **Rama de integración** (`claude/nifty-sagan-v4eh6o`): primera tanda unida. 508 archivos distintos de `main` y tres cambios a la base sin aplicar.
- **Listas y sin choques con ella:** el lector de B (`claude/focused-shannon-ujd3jr`), los arreglos de C (`claude/focused-ptolemy-vne4s9`) y el respaldo con el cambio de permisos (`claude/great-curie-llgijw`).
- **A y B esperan un permiso de Amaru** (15:35 y 15:52).

## 4. Etapas

Las etapas 0 y 1 van una tras otra. Desde la 2, las que no comparten carpetas van en paralelo.

### Etapa 0 · Cerrar la integración y subir a `main` (hoy)

Dueño: integrador (A).

1. Unir C, B y `claude/great-curie-llgijw` en la rama de integración.
2. Leer Plano A y Plano B a hoja completa y comparar con el PDF: todas las alas, escala 1:75.
3. Abrir PR a `main` y dejar las pruebas de GitHub en verde.
4. Revisión de otro chat (C).
5. Unir a `main`.
6. En el Mac: respaldo, aplicar los tres cambios a la base en su orden (`docs/handoff/integracion.md`), actualizar la app.

**Terminada cuando:** Amaru abre la app, sube uno de los dos PDF y el plano se crea.

### Etapa 1 · Segunda tanda (ramas terminadas)

Dueño: integrador. Una por una, cada una con su PR. Antes de unir, su dueño la pone al día con `main`.

| Orden | Rama | Choques | Lo que hay que resolver |
|---|---|---|---|
| 1 | `convertir-3d` | 1 | Ficha del producto |
| 2 | `claude/festive-hypatia-xmb9zr` (portales; trae `scraper-catalogos`) | 6 | Un cambio a la base |
| 3 | `claude/blissful-mayer-xtxlrn` (barra izquierda y asistente) | 7 | La mesa de trabajo |
| 4 | `claude/gallant-johnson-5ts552` (instalaciones y desniveles) | 36 | Un solo dato para desagüe y ventilación: manda el punto de instalación. Los archivos generados se vuelven a generar |
| 5 | `una rama de pruebas ya borrada` (render) | 1 | Sus documentos y el recorrido en video. El motor queda apagado |
| 6 | Cambios sin guardar de "Tres trabajos" | sin medir | Primero tienen que estar en una rama |

**Terminada cuando:** las seis están en `main` con pruebas en verde y Amaru las ve en el iPad.

### Etapa 2 · Leer el plano completo

Dueño: lector de planos (B). Carpetas: `services/cad-worker/**`, `apps/web/lib/imports/**`, `apps/web/components/plan/import/**`.

1. **Equipos con nombre.** Hoy casi todos salen como "Equipo". Leer los códigos y el listado del plano, y cruzarlos con la librería.
2. **Indicaciones.** Cada texto del plano queda unido a su pieza, o pasa como pregunta al arquitecto.
3. **Lo que falta del lector:** muros diagonales cortos, fachadas de vidrio, frentes de mesón que salen como muros, peldaños que salen como equipos.
4. **Puntaje.** Una lista de lo que de verdad hay en Plano A y en Plano B, hecha mirando el PDF, y un número por plano: cuánto se leyó bien.
5. Cuando el papá entregue más planos, se suman al puntaje.

**Terminada cuando:** en los dos planos, 9 de cada 10 muros, vanos y equipos quedan bien, y todo lo dudoso sale como pregunta. *Los números los confirma Amaru.*

### Etapa 3 · Elegir, propiedades y componentes libres

Dueño: chat nuevo "Componentes". Carpetas: `packages/plan-core/src/resolve/**`, `packages/scene-core/src/component/**`, `apps/web/components/plan/component-sheet.tsx`. Parte después de la etapa 1, porque esas carpetas chocan con instalaciones.

1. Probar en el iPad lo que ya existe: elegir con el lápiz, ficha por tipo de pieza, cambiar partes hablando. Medirlo con la IA de verdad (nunca se midió).
   - **Primero, una falla (decisión del coordinador, 23 dic):** tocar la hoja o el arco de una puerta elige toda la cocina. Se arregla aquí, sin esperar el rediseño.
   - **Una sola lista en la ficha.** Hoy salen "Materiales" y "Partes" con las mismas partes (lo vio Diseño).
2. **Muro:** sumar electricidad, agua, gas y extracción a su ficha, usando los puntos de instalación.
3. **Crear un componente desde cero.** No existe. Un componente nuevo es un árbol de partes con forma, medidas y material, descrito hablando o armado a mano, y se guarda en la librería como propio.
4. Agregar partes sin lista cerrada: repisas, patas, hendiduras.
5. Equipo de marca: solo lectura, con "otros modelos" del mismo tipo.

**Terminada cuando:** el papá crea un mesón que no existía, le agrega dos repisas y le cambia el material, por voz y a mano, sin ayuda.

### Etapa 4 · Asistente con contexto y rapidez

Dueño: chat "Asistente" (hoy mesa F). Carpetas: `apps/web/lib/understand/**`, `packages/ai-adapter/**`.

1. **Contexto fijo:** en cada pedido van el plano, lo elegido, la conversación y el objetivo del proyecto.
2. **Modelo general:** entiende la intención y reparte. Lo simple va a reglas sin IA o al modelo chico; lo difícil, al grande.
3. **Tiempos, medidos:** cambio simple en menos de 2 segundos; pedido con IA en menos de 6. *Los confirma Amaru.*
4. **Lista de frases reales** del papá con su respuesta esperada. Se corre en el Mac, con tope de llamadas.
5. Nunca aplica algo a medias sin decirlo. Lo que no entiende lo pregunta con opciones a la vista.

**Terminada cuando:** 8 de cada 10 frases de la lista salen bien a la primera y dentro del tiempo.

### Etapa 5 · Equipos: el agente que busca y carga la librería

Dueño: chat "Catálogo" (hoy proveedores). Carpetas: `apps/web/lib/portals/**`, `apps/web/lib/library/**`, `packages/model-convert/**`. Va en paralelo desde que termina la etapa 0.

1. **La lista.** 120 equipos por tipo, con marca y modelo propuestos y la página de su fuente. La arma el chat con búsquedas y la aprueba el papá. Reparto de partida: cocción 30, frío 20, lavado 12, preparación 15, acero inoxidable 18, extracción 8, autoservicio y línea 12, bar y café 5.
2. **Rational primero.** Amaru escribe su cuenta en la pantalla de Proveedores, en el Mac. El agente entra, baja el 3D de cada equipo Rational de la lista y lo deja por confirmar. Nunca entró a un portal real: el primer intento es con un solo equipo.
3. **Páginas públicas con Firecrawl:** ficha, medidas, foto y 3D si lo publican. Cada dato con su fuente y su fecha. Con tope de créditos por corrida.
4. **Convertir a la maqueta:** STEP, FBX y OBJ pasan a GLB (`convertir-3d`).
5. **Sin duplicados** y con la etiqueta de marca, que bloquea la edición.
6. **True:** nada se baja hasta tener su permiso escrito. Otras marcas, cuando Amaru pase el acceso.
7. **Avance a la vista:** de los 120, cuántos tienen ficha, cuántos 3D y cuántos faltan y por qué.

**Terminada cuando:** 100 de los 120 están en la librería con ficha y fuente, y todos los Rational de la lista con su 3D.

### Etapa 6 · Maqueta realista

Dueño: chat nuevo "Maqueta". Carpetas: `packages/scene-core/**`, `packages/scene-view/**`. Parte después de la etapa 3. Antes, solo investigación.

1. Los equipos de la librería se ven con su 3D real (depende de la etapa 5).
2. Los componentes propios dejan de ser cajas: cantos, patas, perfiles y uniones.
3. Texturas reales por material, sombras suaves y luces del plano.
4. Editar en la maqueta: muros, piso, texturas de pared, luces.
5. Fluidez: medir cuadros por segundo en el iPad con Plano A completo (248 equipos).

**Terminada cuando:** el papá mira la maqueta de Plano A en el iPad y dice que se parece a la cocina, y se mueve sin pegarse.

### Etapa 7 · Instalaciones y pruebas

Dueño: chat "Instalaciones" (hoy trabajo E). Parte después de las etapas 1 y 6.

1. Ventilación en 3D: campanas, ductos y su recorrido.
2. Modo de prueba de aguas: hacia dónde corre el agua según pendientes, desniveles y canaletas. Se calcula con código, no con la IA.
3. Avisos: un equipo sin su punto, una pendiente que no llega al desagüe.

**Terminada cuando:** en un plano de ejemplo, el agua se ve llegar a la canaleta y un error puesto a propósito sale avisado.

### Etapa 8 · Render

Dueño: chat "Render". Carpetas: `services/render-worker/**`, `apps/web/lib/renders/**`.

1. **Decisión pendiente de Amaru:** comparar la misma cocina Plano A con "Foto" de la app en el Mac y con Blender en Modal. Sin esa comparación no se elige motor.
2. Lista de confirmación antes de mandar: texturas, luces, cámara, tamaño y costo.
3. Conectar la app a Modal, con tope por render y por mes.
4. Los equipos de marca entran con su 3D real (depende de la etapa 5).
5. Recorrido en video.

**Terminada cuando:** el papá manda un render desde el iPad, vuelve a Renders con su costo, y no parece hecho con IA.

### Etapa 9 · Rediseño

Dueño: chat "Diseño". Parte cuando termina la etapa 1, porque toca las mismas pantallas.

1. Los problemas de gravedad 4 y 3 de `docs/diseno/auditoria.md`: abrir un PDF acepta la propuesta sin avisar, tocar la puerta elige toda la cocina, todo a la vista a la vez.
2. Un nombre por cosa y un lugar para terminar.
3. Letra más grande: el usuario principal es el papá.

**Terminada cuando:** el papá hace un plano completo sin que nadie le explique.

### Etapa 10 · Proyectos de varios pisos (pedido de Amaru, 2026-12-24)

Parte cuando la base esté firme: planos grandes fluidos, formatos de la oficina y maqueta detallada, todo funcionando en el iPad.

1. Un proyecto con varios planos: distintas instalaciones, en distintos pisos, conectadas por pasillos.
2. **Se carga solo lo que se está usando.** Lo que no está a la vista ni elegido queda en versión mínima; fichas, fotos y 3D se piden al tocarlos.
3. La maqueta y las instalaciones siguen de un piso a otro.

**Terminada cuando:** un proyecto de 5 pisos con 290 equipos cada uno se recorre fluido en el iPad del papá. *El tamaño lo confirma Amaru.*

### Levanta (en paralelo)

Dueño: chat "Levanta". Carpetas: `apps/levanta/**`, `services/model-worker/**`, `packages/scan-*`, `packages/scale-engine`. No toca las carpetas de ArquiAgent, salvo el lector de Levantamientos.

- **L0 · Unir.** `levanta-v2-integracion` choca en 8 archivos, y su cambio a la base usa el mismo número que el de cotización: se renumera.
- **L1 · Fotos reales.** Hoy solo pasó una pieza inventada. Falta un recorrido con un celular de verdad, la reconstrucción real y la subida.
- **L2 · Maqueta del lugar,** con escala comprobada.
- **L3 · Reconocer equipos.** Compara lo que ve con la librería: modelo exacto si hay coincidencia, tipo y medidas si no. El año solo cuando tenga una fuente. Depende de la etapa 5.
- **L4 · Cruce con el plano.** Pone el plano de Levanta sobre el plano real, marca las diferencias y propone uno completo. El arquitecto acepta cada diferencia.

**Terminada cuando:** Amaru recorre una cocina real con su celular y sale un plano que ArquiAgent abre, con los equipos reconocidos.

## 5. Chats: nombre, meta y mensaje

| Chat de hoy | Nombre nuevo | Meta | Mensaje |
|---|---|---|---|
| Integration session A merge | **Integrador** | Etapas 0 y 1. Único que une a `main` | "Une C, B y `claude/great-curie-llgijw`. No unas a `main` directo: abre PR, deja las pruebas de GitHub en verde y pide revisión a C. Sigue `docs/coordinacion/plan-maestro.md`, etapas 0 y 1." |
| Integration session B importer | **Lector de planos** | Etapa 2 | "Tu rama está lista para el integrador. Sigue con la etapa 2 del plan maestro: equipos con nombre, indicaciones como preguntas y el puntaje de los dos planos." |
| Integration diagnosis and unblocking | **Revisor** | Revisa cada PR antes de `main` | "Ya no diagnosticas. Revisa cada PR del integrador antes de que entre a `main` y deja lo que encuentres en `avisos.md`." |
| Tres trabajos ArquiAgent | **Cierre de Tres trabajos** | Guardar y terminar | "Guarda tus cambios en una rama propia con su traspaso y súbela. No unas nada ni toques `integracion-nocturna`. Después no sigas." |
| ArquiAgent mesa F nocturno | **Asistente** | Etapa 4 | "Tu rama entra en la etapa 1, tercera. Ponla al día con `main` cuando el integrador avise. Después, etapa 4." |
| ArquiAgent instalaciones trabajo E | **Instalaciones** | Etapas 1 y 7 | "Tu rama entra cuarta. Al ponerla al día, deja un solo dato para desagüe y ventilación. Después, etapa 7." |
| ArquiAgent supplier scraper design | **Catálogo** | Etapa 5 | "Parte por la lista de 120 equipos con sus fuentes. No entres a ningún portal real hasta que Amaru ponga su cuenta de Rational en el Mac." |
| Modal render test con plano CAD | **Render** | Etapa 8 | "Prepara la comparación de Plano A entre Foto y Blender para correrla en el Mac. No gastes en Modal sin el sí de Amaru." |
| ArquiAgent design session | **Diseño** | Etapa 9 | "Espera la etapa 1. Mientras, ordena el plan por los problemas de gravedad 4 y 3." |
| Levanta v2 cloud integration | **Levanta** | L0 a L4 | "Quedaste cortado a las 15:05. Sube lo que tengas a tu rama y sigue con L0 del plan maestro." |
| ArquiAgent Claude Code Cloud flow test | – | Terminó | Se archiva |
| (nuevo, después de la etapa 1) | **Componentes** | Etapa 3 | Se abre con la etapa 3 como encargo |
| (nuevo, después de la etapa 3) | **Maqueta** | Etapa 6 | Se abre con la etapa 6 como encargo |

## 6. Lo que es de Amaru

1. **Ahora:** aprobar el permiso pendiente en A y en B.
2. **Hoy, tras la etapa 0:** probar un PDF en el iPad.
3. Escribir la cuenta de Rational en la pantalla de Proveedores del Mac (etapa 5).
4. Decidir el motor del render después de ver la comparación (etapa 8).
5. Decidir si paga GitHub Pro para que `main` quede bloqueado sin pruebas en verde.
6. Confirmar los números de término de las etapas 2 y 4.
7. Más planos reales del papá, para el puntaje del lector.

## 7. Riesgos

- **Quién actualiza el Mac.** Las sesiones de la nube no llegan al Mac. Aplicar cambios a la base y actualizar la app lo tiene que hacer un hilo de T3 en el Mac o Amaru. Falta definirlo.
- **Nada se ha probado en el iPad de verdad** ni con la IA real: lápiz, micrófono y frases. Cada etapa cierra con esa prueba.
- **Los PDF de clientes están en una rama de GitHub** (`una rama de pruebas ya borrada`). El repo es privado, pero la regla del proyecto es que no vayan en git. No deben llegar a `main`.
- **Un plano guardado con luces o con tipos de puerta no lo abre la versión anterior de la app.** Después de la etapa 0 no se vuelve atrás sin restaurar el respaldo.
