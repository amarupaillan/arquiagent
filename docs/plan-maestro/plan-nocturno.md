# Plan maestro nocturno

Escrito el 2026-12-23, 01:25 (Chile). Las ramas, los choques y las pruebas se comprobaron esta noche; donde algo es solo lo que dice otro documento, se indica.

**En corto**

- **7 sesiones:** 2 que ya existen (A y B) y 5 nuevas (C a G). Ninguna tiene más de 3 trabajos.
- **Hay más construido de lo que se creía.** Render, normas y cortes figuraban "por arrancar", pero están terminados y subidos. No hay que relanzarlos.
- **El trabajo principal de la noche es unir.** Hay 16 ramas pendientes, y varias cambian los mismos archivos.
- **Mañana se puede tener** una rama única con casi todo junto, para probar y aprobar. **No se puede prometer** el catálogo completo de las marcas con sus 3D, los renders en Modal ni los planos difíciles del papá: dependen de la sección 4.

## 1. Inventario real

`main` está en `16c03b5`, igual aquí y en GitHub. Todas las ramas pendientes salen de ese commit y ninguna está atrasada. Todas las que tienen trabajo están en GitHub; ninguna tiene commits solo en este Mac.

### Ramas pendientes

| Rama | Último commit | Estado | Pruebas de esta noche |
|---|---|---|---|
| `maqueta-materiales-pisos` | `8aba7cf`, 23-12 00:05 | Terminada | Solo las 5 de main |
| `render-modal-realista` | `d65d676`, 23-12 00:43 | Terminada; nunca publicada en Modal | **Todo en verde**: ya trae arreglada la prueba de fecha |
| `lapiz-marcar-seleccion` | `8da1ee5`, 23-12 00:55 | Terminada | Solo las 5 de main |
| `comparar-versiones` | `0028451`, 23-12 00:23 | Terminada | Solo las 5 de main |
| `cortes-elevaciones` | `8fed308`, 23-12 01:05 | Terminada; los planos de fabricación aún no sirven para fabricar | Solo las 5 de main |
| `revision-normas` | `01ad40d`, 23-12 01:05 | Terminada | Solo las 5 de main |
| `lista-equipos-cotizacion` | `bfb4402`, 23-12 00:23 | Terminada; los precios esperan una migración | Solo las 5 de main |
| `maqueta-edicion-libre` | `fee66f2`, 23-12 00:21 | **A medias** | **15 fallas propias** y 1 error de tipos (`groupOf` no se exporta), además de las 5 |
| `importar-pdf-cad` | `e57b215`, 23-12 00:23 | **A medias**: PDF y DXF; faltan los demás formatos | **1 falla propia** (`test_plan_import.py`) y otra que apareció una sola vez (`test_plan_sheet.py`, ancho del PDF), además de las 5 |
| `levanta-v2-plan` | `4490b95`, 23-12 00:23 | Terminada | Solo las 5 de main |
| `levanta-v2-escala` | `ed27e09`, 22-12 22:35 | Terminada | Solo las 5 de main |
| `levanta-v2-formato` | `09aa51f`, 22-12 22:44 | Terminada | Solo las 5 de main |
| `levanta-v2-sculta` | `5d334ad`, 22-12 23:07 | Terminada | Solo las 5 de main |
| `levanta-v2-base-de-datos` | `eed338d`, 22-12 22:40 | Terminada; migración sin aplicar | Solo las 5 de main |
| `levanta-v2-reconstruccion` | `ed560a9`, 22-12 23:36 | Terminada; sin COLMAP ni fotos reales | Solo las 5 de main; `model-worker`: 292 pasan y 3 se saltan |
| `levanta-v2-captura` | `7968ab5`, 22-12 23:40 | Terminada; nunca abierta en un teléfono | Solo las 5 de main |
| `instalaciones-capas` | `16c03b5` (igual a main) | **Vacía**, y solo en este Mac | – |

Cómo leer la tabla:

- Se corrió cada rama por separado en una copia temporal en este Mac: `typecheck`, `test` de todos los paquetes y `pytest` de `cad-worker` y del esquema. No se corrieron lint, build, Playwright ni semgrep.
- **"Solo las 5 de main"**: las únicas que fallan son las 5 de `costs-shared.test.ts`, que ya fallan en `main` desde medianoche.
- Pasar las pruebas no reemplaza probar en el iPad: ninguna de estas ramas se ha usado en uno de verdad.

### Diferencias con lo que se creía

| Se creía | Lo que hay |
|---|---|
| Faltaba arrancar render, normas y cortes | Terminados, con revisión independiente y subidos |
| Levanta esperaba que se subieran sus 7 ramas | Están las 7 en GitHub. La sesión B puede partir |
| El lápiz seguía en trabajo | Terminado en GitHub (`8da1ee5`). La sesión A tiene un cupo libre |
| Instalaciones por arrancar | La rama existe, pero vacía: el hilo se cortó a los 30 segundos |
| El buscador no servía | Encuentra equipos reales, de a uno. Nunca guardó ninguno: la librería tiene 0 productos de marca. No existe la carga de catálogos completos |

### Ramas que no necesitan nada

`redesign-ui`, `libreria-equipos`, `objetos-libres`, `orq-3d-render`, `maqueta-y-render`, `integracion-*`, `pantallas-*`, `analisis-migraciones`, `db-levanta-compartida`, `flujo-actual` y las `t3/*` ya están dentro de `main`. `w17-arquiagent-mcp` sigue en pausa (D50). Quedan tres actualizaciones de Dependabot sin revisar. No se borra nada esta noche.

### Tres problemas encontrados

1. **Tres migraciones con el mismo número.** `quote_line`, `library_tags` y `levanta_scan` se llaman las tres `20261222160000`. Aplicadas así, chocan. Ninguna está aplicada: la última en la base real es `20261222140000`. Números nuevos en la sección 3.
2. **Dos decisiones D59 distintas**, en `importar-pdf-cad` y en Levanta. Queda D59 para importar, D60 para render y D61 para Levanta.
3. **`main` está en rojo en GitHub** por una prueba de la maqueta que necesita Sculta, por dos de navegador sobre aceptar propuestas (el bug de D53) y por la revisión de seguridad, que según el hilo de integración son dos avisos medios de dependencias sin arreglo disponible. Desde el 23 se suman las 5 pruebas de fecha. Las ramas sin PR no pasan por la revisión de GitHub, así que las pruebas las corre cada sesión.

**Sobre el bug de D53.** Mirando el código, el servidor sí guarda la propuesta anterior cuando recibe el cambio. Hay dos caminos que no lo hacen: cuando una regla rápida contesta con una pregunta, y cuando la propuesta dejó una pregunta abierta, porque entonces todo lo que se escribe viaja como respuesta (`openQuestion` en `workspace.tsx`). Es una hipótesis; hay que confirmarla reproduciendo la falla.

## 2. Sesiones

| Sesión | Trabajos | Cuándo parte |
|---|---|---|
| **A** (nube, ya existe) | `maqueta-edicion-libre`, `importar-pdf-cad`, `planos-complejos` | Ahora |
| **B** (nube, ya existe) | Levanta v2: unir y conectar | Ahora |
| **C** Integración (nueva) | `arreglos-main`, `integracion-nocturna`, migraciones | Ahora. Es la que manda el ritmo |
| **D** Catálogo (nueva) | `equipos-nuevos`, `scraper-catalogos`, `convertir-3d` | Ahora |
| **E** Instalaciones (nueva) | `instalaciones-capas`, `desniveles` | Cuando C avise "base 1 lista" |
| **F** Mesa (nueva) | `barra-izquierda`, `vista-todo-en-uno`, `asistente-resuelve` | Cuando C avise "base 2 lista" |
| **G** Operación (nueva) | `respaldo-base`, `servicio-24-7`, `recorrido-completo` | Ahora; el tercero, al final |

"Base 1" y "base 2" son dos puntos de la rama `integracion-nocturna` (sección 3). Las sesiones no se hablan entre sí: el aviso es un commit en esa rama con el mensaje "base N lista", y se revisa con `git fetch`. E y F parten de ahí, y no de `main`, porque cambian los mismos archivos que las ramas pendientes. Es una excepción a la regla D27 y vale solo para esta noche. Conviene abrir A, B, C, D y G ahora, y E y F cuando corresponda. Varias sesiones a la vez comparten el límite de uso de la cuenta: si se agota, la prioridad es C, A, D, E, F, G, B.

### A. Entrada de planos y piezas editables

| | `importar-pdf-cad` | `maqueta-edicion-libre` | `planos-complejos` (nueva) |
|---|---|---|---|
| Objetivo | Que entre cualquier formato de plano con sus medidas | Cambiar cualquier pieza por dentro, hablando o a mano | Que un plano grande y enredado no rompa la lectura |
| Archivos | `services/cad-worker/.../plan_import/`, `components/plan/import/`, `lib/imports/`, `api/planos/importar/` | `ops-schema/component.ts`, `plan-core/resolve/component.ts`, `scene-core/component/`, `lib/understand/component*`, `properties.tsx` | `services/cad-worker/tests/cad_samples/`, `plan_import/` |
| Terminado | PDF vectorial, DXF, DWG, DWF y SVG entran con escala confirmada. IFC, SKP y RVT explican cómo exportar. Un archivo malo nunca crea un plano a medias | Los casos citados funcionan: repisa sólida a rejilla, tres repisas a cuatro, lavamanos de cobre, cada repisa distinta. Lo de marca no se edita y ofrece otros modelos | 6 planos inventados difíciles: varios recintos, muros en diagonal y curvos, mucho mobiliario, varias láminas, textos convertidos en líneas. Lo que no se lee se pregunta |
| Pruebas | `pytest` de `plan_import` y `cad_samples`, web, un recorrido en el navegador | Los 6 casos del traspaso y el costo por cambio | Muros y vanos contra la verdad de cada muestra; tiempo por plano |
| Depende de | – | – | `importar-pdf-cad`; los planos reales afinan, no bloquean |

### B. Levanta v2

- **Rama:** `levanta-v2-integracion`. **Archivos:** los de las 7 ramas, y las conexiones 1 a 9 de `docs/handoff/levanta-v2.md`.
- **Terminado:** las 7 unidas en una sola rama; un levantamiento inventado recorre app, base local, reconstrucción, 3D y Levantamientos; la subida de fotos sigue apagada.
- **Pruebas:** las del traspaso, con PostgreSQL local. Sin Sculta ni COLMAP hay pruebas que se saltan: hay que decir cuántas.
- **Depende de:** nada para partir. Las fotos reales esperan a Amaru.

### C. Integración

| | `arreglos-main` | `integracion-nocturna` | Migraciones (en la misma rama) |
|---|---|---|---|
| Objetivo | `main` en verde y sin el bug de D53 | Todo junto en una rama que Amaru pueda probar | Un solo paquete para pegar |
| Archivos | `tests/costs-shared.test.ts`, `workspace.tsx`, `answers.ts`, `e2e/sketch.spec.ts`, `scene-core/tests/review.test.ts` | Los de la sección 3 | `supabase/migrations/`, `supabase/paquete/`, `supabase/scripts/` |
| Terminado | Pasa con el reloj en cualquier día. Pedir otro cambio guarda el anterior, salvo que la frase conteste la pregunta. Sin Sculta, esa prueba se salta y lo dice | Base 1, base 2 y base 3 subidas, cada una con tipos, lint, pruebas y build en verde | Números únicos; se aplica dos veces en una base local vacía y se deshace |
| Pruebas | Una que reproduce el bug antes de arreglarlo; Playwright con Supabase local si hay Docker | Todas, después de cada unión | `supabase` completo |
| Depende de | – | Las ramas de A para la base 2 | Las tres ramas con migración |

### D. Catálogo de equipos

| | `equipos-nuevos` | `scraper-catalogos` | `convertir-3d` |
|---|---|---|---|
| Objetivo | Que existan las piezas que faltan | Llenar la librería por marca, no de a uno | Ver el 3D del fabricante en la maqueta |
| Archivos | `plan-core/src/kinds.ts`, `scene-core/src/equipment/`, `lib/library/kinds.ts` | `lib/library/catalog/` (nuevo), `suppliers.ts`, `infra/catalogo.ts` | `services/model-worker/` o un servicio nuevo, `lib/library/glb.ts` |
| Terminado | Abatidor, ablandador de agua, filtro, repisas (rejilla, lisa, de muro, de pie) y puertas (batiente, vaivén, corredera, cortina de lamas, de cámara) se piden hablando y se dibujan en plano y maqueta | Un comando recorre el catálogo de una marca, junta ficha, medidas, requisitos y fuente, se puede cortar y seguir, no duplica y respeta un tope de créditos | STEP, OBJ y FBX pasan a GLB. DWG 3D, si resulta. RFA queda como "no se puede" con su razón |
| Pruebas | Una por tipo: palabra, medidas, dibujo | Con páginas guardadas; después una prueba real de 5 equipos por marca autorizada | Un archivo libre por formato; medidas con 1 % de tolerancia |
| Depende de | – | Clave de Firecrawl; permiso por marca | – |

**Por qué el scraper no corre solo esta noche:** los términos de True no dejan reproducir su sitio con fines comerciales sin permiso escrito (`docs/partes/libreria-cuentas.md`), y los de Rational no se han leído. Rational y True tampoco mostraron abatidores en una búsqueda del 2026-12-22, así que esa marca falta. El comando queda construido y probado; la carga completa parte apenas Amaru autorice cada marca. Quedaban 6.057 créditos de Firecrawl.

### E. Instalaciones y pisos con desnivel

| | `instalaciones-capas` | `desniveles` |
|---|---|---|
| Objetivo | Desagüe, agua, gas, electricidad y extracción como capas del plano y la maqueta | Pisos a distinta altura, peldaños, rampas y pendientes a la canaleta |
| Archivos | `ops-schema/src/services.ts` (nuevo), `plan-core/src/services/`, `scene-core/src/services/`, una capa en `plan-canvas.tsx`, `properties.tsx` | `ops-schema` (zonas), `plan-core/src/levels.ts`, `scene-core/src/solids.ts` |
| Terminado | Cada capa se muestra y se esconde; un equipo dice qué necesita; se avisa lo que le falta; se edita hablando y en Propiedades; sale en PDF y DXF | "Ese sector está 15 cm más arriba" funciona en plano, maqueta y corte. Los equipos quedan apoyados en su piso |
| Pruebas | Una por requisito y por capa; deshacer; un plano antiguo abre igual | Equipo a caballo entre dos niveles pregunta; pendiente fuera de rango se rechaza |
| Depende de | Base 1 | Base 1 y `instalaciones-capas`; planos reales para la fase difícil |

### F. Mesa de trabajo

| | `barra-izquierda` | `vista-todo-en-uno` | `asistente-resuelve` |
|---|---|---|---|
| Objetivo | Capas, herramientas y secciones a la izquierda del editor | Croquis, plano y render o maqueta en una pantalla | Que nunca quede en "No le entendí" |
| Archivos | `components/plan/left-bar/` (nuevo), `workspace.tsx`, `desk.css` | `components/plan/all-in-one/` (nuevo), `workspace.tsx` | `lib/understand/`, `conversation.tsx` |
| Terminado | Todo se alcanza con el dedo en iPad horizontal y vertical; se recoge; cada botón dice su nombre | Elegir una pieza la destaca en las tres vistas; en vertical se apilan; el plano no se corta | Si las reglas no entienden, prueba la IA; si no alcanza, el modelo grande; si no se puede, propone lo más parecido o pregunta con opciones. Nunca aplica a medias |
| Pruebas | Componentes y navegador en 1180 × 820 y 820 × 1180 | Lo mismo, y fluidez con el plano del casino | 30 frases, incluidas las que fallaron al papá; costo por frase y tope diario |
| Depende de | Base 2 | `barra-izquierda` | Base 2 (usa el intérprete de piezas) |

### G. Operación

| | `respaldo-base` | `servicio-24-7` | `recorrido-completo` |
|---|---|---|---|
| Objetivo | Poder volver atrás | Que la app no dependa del MacBook | Probar todo como lo usará el papá |
| Archivos | `infra/backup-db.sh` | `infra/local-app.sh`, `infra/README.md` | `apps/web/e2e/`, `docs/pruebas/` |
| Terminado | La restauración de prueba funciona con una base local (hoy falla, R-7) | Parte sola al encender el equipo, vuelve si se cae, y una guía de pasos cortos para el iMac | Un recorrido automático de importar a cotizar, y una lista de 15 minutos para el iPad |
| Pruebas | Sacar, restaurar y comparar conteos | Reinicio simulado del servicio | El recorrido, en verde sobre la base 3 |
| Depende de | – | El iMac encendido, solo para instalar | Base 3 |

### La lista de Amaru, uno por uno

| Pidió | Quién | Qué esperar mañana, si la noche sale bien |
|---|---|---|
| Renders en Modal | Ya construido; falta la cuenta | Listo para conectar. El respaldo sin Modal corre en el Mac: 6 minutos una foto de 1280 px |
| Planos muy complejos | A | Con planos inventados. Los del papá, cuando lleguen |
| Scraper de Rational, True y abatidores | D | Comando listo; la carga depende del permiso |
| Ablandadores, repisas, puertas | D y A | Sí, como piezas genéricas editables |
| Componentes sin problemas | A y C | Para probar; el sí lo da el uso en el iPad |
| Que busque la manera de resolverlo | F | Sí, si la base 2 sale a tiempo |
| Todo en uno y barra izquierda | F | Sí, con la misma condición |
| Instalaciones | E | Primera versión |
| Lista de equipos, cotización, comparar, cortes, normas, materiales, lápiz | C los une | Sí |
| Levanta | B | Conectada con datos inventados; sin fotos reales |

## 3. Orden de integración

La sesión C une todo en `integracion-nocturna`, por etapas. **`main` no se toca.** Amaru prueba y aprueba cuatro paquetes, no dieciséis ramas.

| Etapa | Se une, en este orden | Choques previstos (archivos) |
|---|---|---|
| **Base 1** | 1. `arreglos-main` | sin medir, la rama no existe todavía |
| | 2. `maqueta-materiales-pisos` | 0 |
| | 3. `render-modal-realista` | **29** |
| | 4. `lapiz-marcar-seleccion` | 3 |
| | 5. `comparar-versiones` | 3 |
| | 6. `cortes-elevaciones` | 4 |
| | 7. `revision-normas` | 2 |
| | 8. `lista-equipos-cotizacion` | 4 |
| **Base 2** | 9. `maqueta-edicion-libre` | **10** |
| | 10. `importar-pdf-cad` | 4 |
| **Base 3** | 11. `equipos-nuevos`, `scraper-catalogos`, `convertir-3d` | probable en `scene-core/equipment` y `lib/library/kinds.ts` |
| | 12. `instalaciones-capas`, `desniveles` | pocos: parten de la base 1 |
| | 13. `barra-izquierda`, `vista-todo-en-uno`, `asistente-resuelve` | pocos: parten de la base 2 |
| **Levanta** | 14. `levanta-v2-integracion` | 8, casi todos en documentos y en `supabase/scripts` |

Los números de choques salen de simular las uniones en ese orden, contando los archivos en conflicto. Con ramas sin terminar pueden subir.

**Lo delicado**

- **Materiales con render (29).** Las dos agregan campos al plano (`finishes` y `zones`; `lights`) en el esquema, su versión en Python, `apply`, `diff` y `undo`. Van los dos. Los esquemas generados se regeneran, no se arreglan a mano. En la pantalla manda `sceneOf(plan)` de materiales; la receta está en `docs/handoff/render-modal-realista.md`.
- **Piezas editables (10).** `isLocked` queda una sola vez, en `ops-schema`. `workspace.tsx` y `viewer.ts` los tocan casi todas: después de cada unión se prueban lápiz, arrastre, materiales y vista de render.
- **Choques que Git no ve.** Cortes tiene que leer las partes editables (`componentOf`); la cotización y el comparador, los materiales guardados en el plano. Es trabajo de C después de unir.
- **Formato del plano.** Materiales, luces y partes agregan datos que la versión publicada no entiende. Publicar es de ida: primero un respaldo que se haya restaurado bien (R-7).

**Migraciones**

| Número nuevo | Qué es | Rama |
|---|---|---|
| `20261222160000` | Cotización (`quote_line`) | `lista-equipos-cotizacion` |
| `20261222161000` | Etiquetas de la librería | `maqueta-edicion-libre` |
| `20261222162000` | Escaneos de Levanta | `levanta-v2-base-de-datos` |
| `20261222163000` | Reservado para catálogo, si hace falta | sesión D |
| `20261222164000` | Reservado para instalaciones, si hace falta | sesión E |

Los paquetes para pegar comprueban cuántas migraciones hay: C los regenera después de renumerar.

**Para aprobar cada paquete, Amaru recibe** una dirección para probarlo, tres cosas que mirar y lo que quedó fuera. Con su "sí", se une a `main`. Orden: base 1, base 2, base 3, Levanta.

## 4. Lo que solo Amaru puede resolver

**Destraban más trabajo**

1. **Marcas:** ¿autoriza cargar Rational, y pide permiso escrito a True? Falta además qué marca de abatidores y de ablandadores usan.
2. **Clave de Firecrawl nueva** en el panel, y ponerla en el entorno de la nube y en el Mac. La actual quedó expuesta en un chat (R-5).
3. **Modal:** crear la cuenta, poner la tarjeta y el tope de 10 dólares en la cuenta. Son 7 pasos en `services/render-worker/README.md` de `render-modal-realista`. Con eso aprueba D60.
4. **2 o 3 planos reales difíciles** de su papá, en PDF o DWG, y uno con desniveles.

**Mañana**

5. Probar la base 1 en el iPad con el lápiz, y decir sí o no a unirla.
6. Pegar en Supabase el paquete de migraciones que deje C, después de un respaldo.
7. Contraseña de la base para el respaldo, escrita por él en su Mac.
8. Encender el iMac.
9. **Levanta:** permiso para guardar fotos y mandarlas a la IA, e instalar `pycolmap` en el Mac.

Sin las respuestas 1 a 4 las sesiones igual avanzan: solo quedan sin hacer la carga del catálogo, el primer render en Modal y la prueba con planos reales.

## 5. Textos para pegar

Un bloque por sesión. Cada uno se entiende solo.

### Sesión A (ya existe: actualización)

```text
ArquiAgent, sesión A. Siga con sus ramas; cambian dos cosas.

`lapiz-marcar-seleccion` está terminada: no la toque más, la une la sesión C. Queda un cupo.

1. `maqueta-edicion-libre`, primero, porque otras dos sesiones la esperan. Hoy tiene 15 pruebas en rojo y un error de tipos: component.ts importa `groupOf`, que plan-core no exporta. Parta por ahí. Después siga la lista "Falta" de docs/handoff/maqueta-edicion-libre.md: regenerar los esquemas y los modelos de Python, uniones, hendiduras, bocas en muros, y el panel Propiedades con el árbol de partes. Terminado: funcionan hablando y a mano "la repisa sólida, que sea rejilla", "de tres repisas pasa a cuatro", "lavamanos de cobre" y "la primera repisa rejilla, la segunda acero inoxidable, la última solo ganchitos". Un producto de marca no se edita y ofrece otros modelos. Un pedido imposible se dice y no se aplica a medias. Renombre su migración a 20261222161000: las otras dos ramas usaron el mismo número. Al terminar, súbala con un commit de mensaje "lista para la base 2"; haga lo mismo con importar-pdf-cad.

2. `importar-pdf-cad`. Hoy falla test_only_a_part_of_the_sheet_can_be_read; la del comando que se cortaba a los 110 segundos en el iMac pasó en el MacBook. Una prueba de test_plan_sheet.py (ancho del PDF, 296,93 en vez de 297 mm) falló una vez y después pasó: vea si es inestable. Ciérrelas y siga con los formatos: PDF vectorial, DXF, DWG, DWF, DWFx, SVG e imágenes. IFC, SKP y RVT se reconocen y se explica cómo exportar. Antes de sumar un paquete, revise su licencia y fije la versión exacta; nada AGPL. Un archivo dañado, enorme o con clave se rechaza con un mensaje claro y no deja un plano a medias. La lectura corre en un proceso aparte, con tope de tiempo y memoria. Terminado: el recorrido completo, desde "Nuevo plano" hasta el plano creado, visto en el navegador.

3. `planos-complejos`, desde `importar-pdf-cad` ya terminada. Haga 6 planos inventados difíciles con su verdad anotada: varios recintos, muros diagonales y curvos, mucho mobiliario, varias láminas, textos convertidos en líneas, cotas que no cierran. Mida muros y vanos correctos y tiempo por plano, y mejore el lector. Lo que no se pueda leer se pregunta; no se adivina. Si llegan planos reales, no los suba a git.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión B (ya existe: ya puede partir)

```text
ArquiAgent, sesión B: Levanta v2. Las 7 ramas `levanta-v2-*` ya están en GitHub: puede partir.

Un solo trabajo, en la rama `levanta-v2-integracion`, desde main. Siga docs/handoff/levanta-v2.md (rama levanta-v2-plan).

1. Una las 7 en este orden: plan, escala, formato, sculta, base-de-datos, reconstruccion, captura. Entre ellas el único choque es versions.lock.md: van las dos tablas. Cambie su decisión D59 a D61 y su migración a 20261222162000, con su paquete.
2. Conecte las partes, puntos 1 a 9 de "Cómo conectarlas". La subida de fotos sigue apagada.
3. Demuestre un levantamiento inventado de punta a punta con PostgreSQL local: pedido, reconstrucción, escala, 3D y lectura en Levantamientos. Si un trabajo se corta a la mitad o se pide dos veces, no se paga dos veces la IA ni quedan dos resultados. Alguien de otra organización no ve el levantamiento.

No use fotos reales. No instale COLMAP ni Sculta. Diga cuántas pruebas se saltan por no tenerlos: un verde con pruebas saltadas no prueba el 3D.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión C: integración (nueva)

```text
ArquiAgent, sesión C: integración. Es la que marca el ritmo: las sesiones E, F y G esperan sus avisos. No construya funciones nuevas.

1. `arreglos-main`, desde main.
   a) apps/web/tests/costs-shared.test.ts falla 5 veces desde el 23 de diciembre: usa una fecha fija y el gasto se anota con la hora real. render-modal-realista ya lo arregla con 3 líneas en ese archivo: use el mismo cambio, para que después no choque.
   b) Pedir otro cambio no siempre guarda la propuesta anterior (D53). Lo muestran dos pruebas de apps/web/e2e/sketch.spec.ts (líneas 19 y 107). Reproduzca primero con una prueba que falle. Pistas, sin confirmar: openQuestion en components/plan/answers.ts manda como respuesta cualquier frase mientras hay una pregunta abierta, y una regla rápida que contesta con pregunta no acepta lo anterior. Terminado: una frase nueva guarda lo anterior; contestar la pregunta, no; dos toques seguidos crean una sola versión; una pantalla atrasada no acepta nada. Si la prueba es la que quedó vieja, demuéstrelo.
   c) La prueba de scene-core/tests/review.test.ts que necesita Sculta se salta cuando no está, y lo dice.

2. `integracion-nocturna`, desde main. Una en este orden: arreglos-main, maqueta-materiales-pisos, render-modal-realista, lapiz-marcar-seleccion, comparar-versiones, cortes-elevaciones, revision-normas, lista-equipos-cotizacion. Eso es la base 1. Después maqueta-edicion-libre e importar-pdf-cad cuando su último commit diga "lista para la base 2": base 2. Si una demora mucho, cierre la base 2 con la otra. Después las de D, E y F: base 3.
   Una rama a la vez. Después de cada una: tipos, pruebas, y mirar en modo demostración plano, maqueta, lápiz, materiales y render. Al cerrar cada base: además lint, build y revisión independiente. Súbala con un commit de mensaje "base N lista": es la señal que miran las otras sesiones.
   Cuidado con materiales y render: 29 archivos. Las dos agregan campos al plano; van los dos, en todos los lugares. Los esquemas y los modelos de Python se regeneran. Manda sceneOf(plan); siga "Al unir con maqueta-materiales-pisos" en docs/handoff/render-modal-realista.md. isLocked queda una sola vez, en ops-schema.
   Lo que Git no avisa: que los cortes lean las partes editables, y que la cotización y el comparador lean los materiales del plano. Agregue pruebas de eso.
   Prueba obligatoria: un plano guardado por main abre igual, y uno con materiales, zonas, luces y partes se guarda, se deshace y se vuelve a abrir sin perder nada.
   Decisiones: D59 importar, D60 render, D61 Levanta. Si una rama no pasa, déjela fuera, anote por qué y siga con la próxima.

3. Migraciones, en la misma rama: quote_line queda en 20261222160000, library_tags en 20261222161000 y levanta_scan en 20261222162000. Regenere los paquetes de supabase/paquete, porque cuentan migraciones. Aplíquelos en una base local vacía, repítalos y deshágalos.

Para cada base deje docs/plan-maestro/para-aprobar-N.md: cómo abrirla, tres cosas que probar y qué quedó fuera.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión D: catálogo de equipos (nueva)

```text
ArquiAgent, sesión D: catálogo. Amaru quiere las máquinas de Rational, True, abatidores, ablandadores de agua, repisas y puertas en la librería. Hoy la librería real tiene 0 productos de marca y 23 piezas genéricas. Lea docs/partes/libreria-contrato.md y docs/partes/libreria-cuentas.md.

1. `equipos-nuevos`, desde main. Agregue las piezas que faltan: abatidor, ablandador de agua, filtro de agua, repisas (lisa, rejilla, de muro, de pie) y puertas (batiente, vaivén, corredera, cortina de lamas, de cámara de frío). Cada una se pide hablando, se dibuja en plano y maqueta con medidas de muestra marcadas como supuestas, y entiende sus sinónimos. Mire primero lo que ya hay en packages/plan-core/src/kinds.ts y Opening, y no lo duplique. Escriba archivos nuevos en scene-core/src/equipment: `maqueta-edicion-libre` cambia los existentes.

2. `scraper-catalogos`, desde equipos-nuevos. Un comando que recorre el catálogo de una marca y junta nombre, modelo, medidas, requisitos (agua, desagüe, gas, kW, extracción), foto, enlaces a 3D, fuente y fecha. Reutilice lib/library (firecrawl, page, dims, suppliers).
   - Se puede cortar y seguir; repetirlo no duplica (source_key). Tope de créditos por corrida obligatorio, y el gasto queda en el registro de costos. Dos corridas a la vez de la misma marca: la segunda no parte.
   - Un dato que la página no dice queda vacío. Dos medidas distintas en la página: se marca y no se elige.
   - Los requisitos van en la columna `requirements` de catalog_item, que ya existe, con su fuente. Acuerde los nombres con la sesión E: water_cold, water_hot, drain, gas, power, exhaust.
   - La salida es un archivo para revisar y un paquete SQL que solo agrega. Usted no escribe en la base real. Todo entra como borrador. No suba fotos, textos ni modelos de los fabricantes a git.
   - Construya y pruebe con páginas guardadas mínimas, escritas por usted.
   - Permisos: NO recorra True sin permiso escrito, porque sus términos lo prohíben para uso comercial. Con las demás marcas, lea antes sus términos y su robots.txt y espere el sí de Amaru por marca, con la clave nueva de Firecrawl en el entorno. Con ese sí: primero 5 equipos, revise a mano contra la página, y después el resto.
   - Proponga con enlaces 3 marcas de abatidores y 3 de ablandadores para que Amaru elija.

3. `convertir-3d`, desde main. Pase STEP, OBJ y FBX a GLB en un proceso aparte, con tope de tiempo, memoria y tamaño; los archivos son de desconfianza. Pruebe DWG 3D y diga si resulta. RFA: explique por qué no y qué alternativa hay. Medidas del GLB contra las del original con 1 % de tolerancia. Use archivos de prueba con licencia libre. Si falla, la pieza queda con su forma genérica.

Migración reservada, solo si hace falta: 20261222163000.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión E: instalaciones y desniveles (nueva; con la base 1)

```text
ArquiAgent, sesión E. Amaru: "yo también estoy pensando ventilación o desagüe, no están esas cosas actualmente en la plataforma". Parta desde el commit "base 1" de origin/integracion-nocturna. Si todavía no está, escriba el encargo en docs/partes/instalaciones-capas.md y las pruebas, sin tocar ops-schema.

1. `instalaciones-capas` (créela desde la base 1; hay una vacía con ese nombre en el Mac de Amaru, sin nada que rescatar). Capas de desagüe y canaletas, agua fría y caliente, gas, electricidad y extracción, en plano y maqueta.
   - Un equipo dice qué necesita: water_cold, water_hot, drain, gas, power, exhaust, con valor y fuente. Sin fuente, provisional. Son los mismos nombres que usa la sesión D en `requirements`.
   - Los puntos van en muros o piso y se conectan a equipos. Cada capa se muestra y se esconde. Se avisa lo que falta ("la freidora no tiene gas"), sin bloquear.
   - Se edita hablando y en Propiedades. Mover un equipo mantiene la conexión; borrarlo deja el punto suelto y lo avisa. Todo se deshace.
   - Sale en PDF y DXF, en capas propias. No calcule diámetros ni caudales: eso lo define un especialista.
   - `maqueta-edicion-libre` trae desagüe y ventilación como propiedades de un muro: lea docs/partes/componentes-editables.md en esa rama y deje un solo dato, no dos.
   - Un plano sin instalaciones se guarda igual que antes. Solo lectura mira y no cambia.

2. `desniveles`, desde la anterior. Zonas de piso a distinta altura, peldaños, rampas y pendiente hacia la canaleta. "Ese sector está 15 cm más arriba" funciona en plano, maqueta y cortes. Los equipos se apoyan en su piso; uno a caballo entre dos niveles se pregunta. Reutilice las zonas de piso de maqueta-materiales-pisos. Pruebe con planos inventados; los reales llegan después.

Migración reservada, solo si hace falta: 20261222164000. Lo normal es que viva en el plano y no la necesite.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión F: mesa de trabajo (nueva; con la base 2)

```text
ArquiAgent, sesión F: la mesa. La usa un arquitecto mayor, en iPad con lápiz: densa y profesional, sin elementos gigantes ni aire de juego, y cada control con su nombre. Lea desk.css y las pantallas actuales. Parta desde "base 2" de origin/integracion-nocturna. Los tres trabajos tocan workspace.tsx: van uno después del otro.

1. `barra-izquierda`. Una barra a la izquierda del editor con las capas y las herramientas. Lo que ya está en otro lado se mueve, no se duplica. Se recoge y recuerda cómo quedó. No tapa el dibujo ni choca con el lápiz. Código nuevo en components/plan/left-bar/; en workspace.tsx, lo mínimo.

2. `vista-todo-en-uno`, desde la anterior. Croquis, plano y maqueta o último render en una sola pantalla. Elegir una pieza la destaca en las tres. Un render de una versión anterior lo dice. Sin croquis o sin render, su lugar explica cómo agregarlo. En vertical se apilan.

3. `asistente-resuelve`, desde la anterior. Amaru: "que si yo le digo algo, que busque la manera de resolverlo". Reglas primero; si no entienden, el modelo chico; si no alcanza, el grande, con el plano y la conversación. Puede juntar varias órdenes existentes para lograr lo pedido. Si no se puede exacto, propone lo más parecido y dice en qué se aparta, o pregunta con opciones para tocar.
   - Sigue mandando: la IA propone y el código valida. Nunca aplica a medias, no aprueba, no publica y no gasta en renders.
   - Arme 30 frases con lo esperado, incluidas: "Gris claro, pero con palmetas de 20x20", "No aparece", "No, que sea el formato 20x20" y "Ok". Mida aciertos antes y después, y el costo por frase. Respeta el tope diario; al llegar, lo dice.

Revise cada pantalla en 1180 × 820 y 820 × 1180, y deje capturas en el traspaso.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```

### Sesión G: operación y prueba final (nueva)

```text
ArquiAgent, sesión G: operación. Trabaje en la nube o en una copia; no reinicie la app en vivo del Mac ni use la base real.

1. `respaldo-base`, desde main. infra/backup-db.sh saca la copia, pero la restauración de prueba falla (R-7 en docs/RIESGOS.md). Reprodúzcalo con un Supabase local, arréglelo y demuestre sacar, restaurar y comparar conteos. Un respaldo cortado a la mitad no queda como bueno. La contraseña la escribe Amaru y no se guarda. Sin esto no se publica nada: el formato del plano cambia y no hay vuelta atrás.

2. `servicio-24-7`, desde main. Que la app parta sola al encender el iMac, vuelva si se cae y no se duerma. Sirve solo por la red privada de Tailscale, nunca pública. Cubra: se corta internet, el equipo se reinicia y Supabase está dormido. Dos equipos no la sirven a la vez. Escriba una guía de máximo 10 pasos para alguien que no usa la terminal, y cómo volver al MacBook. No instale nada: el iMac está apagado.

3. `recorrido-completo`, desde "base 3" de origin/integracion-nocturna, o la base más nueva que haya. Un recorrido automático en modo demostración: importar un plano, corregir hablando, cambiar un material, poner un equipo, revisar normas, comparar versiones, sacar láminas, pedir un render sin gastar y cotizar. Agregue una lista de 15 minutos para probar en el iPad con el lápiz. Las fallas que encuentre las anota con pasos y se las pasa a la sesión dueña; no las arregla usted.

Reglas de esta sesión:
- Lea AGENTS.md, CONTEXT.md, docs/LEARNINGS.md y docs/plan-maestro/plan-nocturno.md (rama origin/plan-maestro-nocturno).
- Máximo 3 trabajos, en el orden dado. Una rama por trabajo. Termine y suba uno antes de abrir el siguiente.
- Push solo de sus ramas. Nunca a main, sin PR, sin merge a main, sin reescribir historia ni ramas ajenas.
- Las migraciones se escriben, no se aplican; solo agregan. La base real se comparte con Levanta. Use únicamente el número reservado para usted.
- No lea ni escriba archivos .env, no ponga claves en git, no cree cuentas ni gaste dinero.
- Nada de datos técnicos inventados: sin fuente, va como provisional.
- Pruebas primero, desde los criterios. Al terminar cada trabajo: tipos, lint, pruebas y prettier; después, una revisión independiente (un agente que no escribió el código) y corregir lo que encuentre.
- Si algo queda bloqueado, anótelo en el traspaso y pase al trabajo siguiente. No espere respuesta de noche.
- Deje docs/handoff/<rama>.md con: hecho, falta, decisiones, cómo probar y últimos resultados. Commit y push al menos cada hora.
- Reporte final en español, corto, que se entienda leído en voz alta: qué funciona, qué falta y qué necesita de Amaru.
```
