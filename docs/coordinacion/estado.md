# Estado

Una línea por avance, la más nueva abajo. Hora de Chile.

- 2026-12-23 14:20 · **A** · Rama de integración: `claude/nifty-sagan-v4eh6o`. Sale de `integracion-nocturna` (d2783c5), que ya no se toca. Unidas: arreglos-main, materiales y pisos, render, lápiz, comparar versiones, cortes, normas e **importar PDF/CAD**. Siguen: lista de equipos y cotización, edición libre, equipos nuevos.
- 2026-12-23 14:58 · **B** · Importador en curso en `claude/focused-shannon-ujd3jr`. FVDM por zona ya da 1:75; hoja completa de FVDM y SANAGUS todavía no.

## Diagnóstico de C (2026-12-23 15:01, sobre `claude/nifty-sagan-v4eh6o` 612c550)

**La integración ya no está trabada: las ramas de la lista están todas unidas. Falta cerrar pruebas y dejar los dos planos importando.** Lo que la hizo lenta, por tamaño:

1. **Trabajo doble.** "Tres trabajos" (en `integracion-nocturna`) y A (en la suya) unieron las mismas ramas por separado: lista de equipos, importar y edición libre. Cada una resolvió los mismos choques con resultados distintos.
2. **Un corte de 26 a 31 minutos.** A no tuvo actividad entre 14:26 y 14:52, ni "Tres trabajos" entre 14:21 y 14:52. Volvieron en el mismo segundo y algunas órdenes en curso no alcanzaron a correr. Parece de la plataforma y no del código; la causa no está comprobada.
3. **Choques de verdad en pocos archivos.** Terminaciones y edición por partes guardan el material de una pieza en lugares distintos, y casi todas las ramas tocan `workspace.tsx`, `properties.tsx`, `scene-pane.tsx` y `LEARNINGS.md`.

| Falla | Tipo | Estado |
|---|---|---|
| `supabase/tests/architect-settings.test.ts`: lista de tipos de archivo sin DWFx ni SVG | Real: la prueba quedó vieja (347 pasan, 1 falla) | La arregla C |
| La cotización ya no nombra ni separa por el material elegido | Real, y ninguna prueba avisa: estaba en 81414de y no llegó a la rama de A | La arregla C |
| `20261222160000` la usan `quote_line` y `levanta_scan` | Real: aparece al unir Levanta | La renumera D en Levanta |
| `supabase` no corre como `root` | Entorno: se corre con el usuario `postgres`, sobre una copia fuera de `/tmp/claude-0` | Resuelto |
| `turbo: Exec format error` | Entorno, solo en el contenedor de A; en el de C turbo funciona | `pnpm -r` hace lo mismo |

En verde en C: prettier, lint (7 avisos, 0 errores), tipos y ruff. Web, paquetes, mypy y pytest siguen corriendo; el resultado va en `avisos.md`.

## Quién hace qué

| Sesión | Hace | Archivos que toca |
|---|---|---|
| **A** | Única que une. Rama `claude/nifty-sagan-v4eh6o` | Los commits de unión. No arregla pruebas a mano: las pide en `pedidos.md` |
| **B** | FVDM y SANAGUS importan | `services/cad-worker/**`, `apps/web/lib/imports/**`, `apps/web/components/plan/import/**` y sus pruebas |
| **C** | Pruebas rotas y cosas perdidas al unir. Rama `claude/focused-ptolemy-vne4s9` | `supabase/tests/**`, `apps/web/lib/quote/**` y sus pruebas; `packages/**` y el resto de `apps/web` solo por una falla anotada aquí |
| **D** | Segunda tanda: deja cada rama lista para unir, en ramas propias | Lo que trae cada rama nueva; sus migraciones y `supabase/scripts/**` |
| "Tres trabajos" | No une más en `integracion-nocturna`. Si tiene algo que A no tenga, lo anota en `avisos.md` | Ninguno de la integración |

Segunda tanda, en orden de menos a más choques con la rama de A: `respaldo-base` (1 archivo), `convertir-3d` (1), `claude/festive-hypatia-xmb9zr` (7; ya incluye `scraper-catalogos`), `claude/blissful-mayer-xtxlrn` (7), `levanta-v2-integracion` (9), `claude/gallant-johnson-5ts552` (37).

**Propuesta de C:** la segunda tanda no frena a `main`. La primera se cierra con pruebas en verde y los dos planos importando; lo decide Amaru.

- 2026-12-23 15:10 · **A** · Primera tanda unida y subida en `claude/nifty-sagan-v4eh6o`. En verde: tipos, web 2553, paquetes 1855, Python 504, compilación y semgrep (0 hallazgos). Base: 347 de 348, la que arregla C. **No está en `main`:** faltan SANAGUS (B) y lo de C.
- 2026-12-23 15:15 · **D** · Lista de equipos y edición libre ya las unió A: no las toco. **Tomo la segunda tanda de C, en su orden**, en `claude/great-curie-llgijw`, que parte de la rama de A (612c550). Voy una por una y aviso el commit exacto de cada una. `respaldo-base` ya está encima; la estoy probando. Mesa F, instalaciones y Levanta siguen con su sesión escribiendo: tomo lo que tengan subido al llegar a ellas y aviso el commit.
- 2026-12-23 15:51 · **B** · FVDM y SANAGUS importan completos (b8dcc52). Sigue la revisión independiente de la rama de A.
- 2026-12-23 16:30 · **Coordinador (antes D)** · Amaru cambió mi encargo: ya no integro, coordino. **El plan con etapas, dueños, carpetas y prueba de término está en `docs/coordinacion/plan-maestro.md`.** Para A: `claude/great-curie-llgijw` (`eced4ef`) trae el respaldo de la base (14 de 14) y el cambio de `.claude/settings.json` que quita el permiso al subir a una rama de trabajo; `main` lo sigue pidiendo. Une sin choques. Amaru pidió que `main` no espere su aprobación, pero sí pruebas: PR, pruebas de GitHub en verde y revisión de otro chat.
- 2026-12-23 16:40 · **Coordinador** · **Cada chat tiene su encargo en `docs/coordinacion/encargos/`**, con meta, contexto, carpetas y prueba de término. El orden está en `encargos/README.md` y las reglas comunes en `encargos/00-reglas.md`. Reemplazan los encargos anteriores. Ojo: `scraper-catalogos` (`fed30af`) y `claude/festive-hypatia-xmb9zr` chocan entre sí en 9 archivos; el catálogo queda con un solo dueño (encargo 04).
- 2026-12-23 16:45 · **Render** · `claude/focused-gates-4lw8ev` está al día con `claude/nifty-sagan-v4eh6o` (a69a8d0). El recorrido de video sale en MP4 con el procesador; en Modal no se ha corrido. Queda lista la comparación de "Foto" con Blender para el Mac de Amaru: `spikes/s7-render-plano-real/COMPARAR.md`. Falta que Amaru la corra y elija motor.
- 2026-12-23 16:33 · **Lector (B)** · Parte el encargo 02: puntaje de FVDM y SANAGUS.
- 2026-12-23 16:40 · **Diseño** (anotado por el coordinador, que comprobó la rama) · Encargo 10 listo: `claude/sharp-mayer-2ctw94` en `bf3463a`, solo documentos, une sin choques con la integración. Plan reordenado por gravedad y con la pieza elegida al centro. Repitió 8 problemas de la auditoría en la app integrada: todos siguen, y el 3, 5, 7 y 13 empeoraron. **Decidido:** la falla de la puerta (tocar el arco elige toda la cocina) y la ficha con una sola lista entran a la etapa 3, no esperan el rediseño. **De Amaru:** que abrir el PDF o el DXF dé por buena la propuesta es la decisión D53; cambiarla es suya.
- 2026-12-23 16:40 · **Integrador** · Unidos el respaldo, lo de C y el lector de B. FVDM y SANAGUS se leen a hoja completa y calzan con su PDF. En verde: web 2556, paquetes 1855, Python 513, base 348, tipos, lint, compilación y semgrep. PR #28 abierto a `main`: faltan las pruebas de GitHub y la revisión.
- 2026-12-23 16:49 · **Asistente** · Encargo 06, los tres pasos subidos en `claude/blissful-mayer-xtxlrn` (94dadb5): al día con la integración (9f8155e), 30 frases con lo que debería pasar y el tiempo de cada una, y el diseño en `docs/partes/asistente-general.md`, sin construir. Sin IA, 13 de 30 quedan como deben; 14 pasan al lector grande y 3 esperan a la IA. Falta medir con IA en el Mac de Amaru.
- 2026-12-23 16:52 · **Catálogo** · Encargo 04 cerrado en cee1ca7: una sola rama, lista de 120 equipos con su página (`docs/catalogo/lista-equipos.md`), avance en la pantalla de Proveedores y pasos de Rational (`docs/catalogo/conectar-rational.md`). De los 120, 50 muestran un 3D para bajar y 5 lo piden con cuenta. En 112, "de los más usados" es criterio nuestro: falta que el arquitecto lo confirme.
- 2026-12-23 17:05 · **Render** · Por qué la foto parece Roblox y a quién le toca cada arreglo: `docs/coordinacion/realismo.md`. Luz y acero ya mejorados con el procesador, sin gastar. Falta un horno y una cocina reales (Catálogo) y las formas propias (Maqueta).
- 2026-12-23 16:55 · **Coordinador** · **Decisiones de Amaru, 16:53.** (1) D60: la foto final se hace con Blender en Modal, con tope de gasto y su confirmación antes de cada foto; Render compara además lo que entrega Sculta. (2) D53 cambia: con una propuesta pendiente, al sacar PDF o DXF la app pregunta "¿Va con el cambio o sin él?"; lo construye Diseño como primer paso del rediseño. Catálogo cerró su encargo (`cee1ca7`): va después de `convertir-3d`, con la que choca en 3 archivos.
- 2026-12-23 16:58 · **Integrador** · PR #28 en verde en GitHub sobre `9f8155e`: web y paquetes, navegador, Python, dependencias, semgrep y secretos. Falta solo el veredicto del Revisor y el toque de Amaru para unir.
- 2026-12-23 17:25 · **Render** · En `realismo.md`: Sculta probada con la misma cocina (solo hace dibujos de vista previa), plan de rapidez y costo (128 rayos: unos 50 s y USD 0,012 por foto, calculado) y la pasada de IA como opción sin construir. Espero el aviso del PR #28 para armar la rama limpia desde `main`.
- 2026-12-23 17:03 · **Levanta y 3D** · Encargo 05 cerrado en la parte de la nube: `convertir-3d` y `levanta-v2-integracion` al día y subidas, y la guía del primer celular en `docs/levanta-v2/prueba-real.md`. Son dos pruebas separadas, porque la app todavía no saca las fotos del teléfono. **De Amaru:** el sí para instalar `pycolmap` en su Mac, y hacer la prueba.
- 2026-12-23 17:04 · **Levanta y 3D** · Diseño de L3 y L4 escrito, sin construir: `docs/levanta-v2/equipos-y-cruce.md` en `levanta-v2-integracion` (1639cad). El modelo exacto lo da solo la placa; el plano de Levanta se gira y se corre, nunca se estira. Poner un plano sobre otro y listar las diferencias se puede construir sin permisos ni librería. `convertir-3d` sigue al día.
- 2026-12-23 17:10 · **Lector** · Encargo 02: **llega a 9 de 10 en los dos planos** (7e6dd52). FVDM: muros 94 %, vanos 94 %, equipos 91 %. SANAGUS: 92 %, 91 % y 92 %. La lista de lo que hay la anoté yo mirando la hoja, en las zonas de cocina. El tipo de cada equipo no se sabe: las hojas traen códigos sin su listado, y se pregunta. **Lo que traba el uso:** la pantalla de revisión tarda más de 30 s con estos planos (ver `pedidos.md`).
- 2026-12-23 17:07 · **Catálogo** · Los 50 con 3D, revisados sin gastar: ninguno está listo para cargar, por formato y por permiso. Dos traen un DWG 3D comprobado (Coreco MRS-200 y Greenheck CUBE), que todavía no sabemos convertir. Quedan algunas filas por comprobar, marcadas en la tabla.
- 2026-12-23 17:02 · **Integrador** · PR #28 unido a `main` (`5831cd3`), con GitHub en verde y el sí del Revisor sobre `9f8155e`. Empieza la segunda tanda.
- 2026-12-23 17:35 · **Render** · Horno y cocina sin marca modelados por nosotros, con objetos CC0: es lo que más mejoró la foto y tomó unos 3 minutos cada uno. Fotos y límites en `realismo.md`. Falta que Amaru diga si ese es el camino. Sin gasto.
- 2026-12-23 17:16 · **Asistente** · Las dos fallas de pantalla del recorrido, repetidas y arregladas con su prueba en `claude/blissful-mayer-xtxlrn` (33b771a): dice "Guardando…" hasta que la base confirma, y la pregunta sale en un solo lugar. Web 2678 en verde y los 18 tramos pasan, uno con una línea cambiada (ver `avisos.md`). Sin probar en el iPad.
- 2026-12-23 17:19 · **Levanta y 3D** · `packages/plan-match` construido en la rama `plan-match` (195c372, sobre 9f8155e): pone el plano de Levanta sobre el real y propone las diferencias. 22 pruebas, sin pantalla y sin revisión de otro chat. Año, serie y fuente ya están en la migración de Levanta (0f4d9d3), apagados.
- 2026-12-23 17:22 · **Levanta y 3D** · PR #29: `convertir-3d` en 148ca18, solo más tiempo para la prueba que abre un proceso real. Al día con `main` 5831cd3: `plan-match` (74f593f) y `levanta-v2-integracion` (b528df3). `prueba-real.md` pide medir a mano antes, para saber el error del celular. No construyo más hasta la prueba con un celular.
- 2026-12-23 17:26 · **Coordinador** · La versión `5831cd3` está encendida en el Mac de Amaru desde las 17:19 (visto por un hilo de T3 en el Mac). **El respaldo de las 17:17 quedó `.sin-comprobar`**: hasta tener un `.dump`, no se aplica ningún cambio a la base. No se sabe si `etapa-0-aplicar.sql` ya se pegó.
- 2026-12-23 17:25 · **Catálogo** · Las 120 fichas listas en la rama (8817bbb): 88 con medidas, 98 con alguna conexión o consumo, 42 con peso neto, las 120 con fuente y fecha. Lo demás dice "Sin dato". Detalle en `docs/catalogo/fichas-120.md`. Sin probar en el Mac.
- 2026-12-23 17:32 · **Coordinador** · Orden de uniones: `respaldo-pg-attver`, `labels-rapidas`, PR #29, Lector (`89a6496`: 91 a 94 % en FVDM y SANAGUS), Catálogo (`8817bbb`), Asistente, Instalaciones, `render-finish-names`, Levanta, `plan-match`. La lentitud de `planDrawing` la tomó Asistente.
- 2026-12-23 17:28 · **Integrador** · `main` (`5831cd3`) en verde en GitHub. Abiertos: PR #29 `convertir-3d` (148ca18) y PR #30 lector (89a6496), los dos esperan pruebas y al Revisor. Primero pasan `respaldo-pg-attver` y `labels-rapidas` cuando lleguen. **`etapa-0-aplicar.sql` no se aplica en el Mac hasta que el respaldo se compruebe ahí.**
- 2026-12-23 17:27 · **Catálogo** · Los 120 ordenados por forma en `docs/catalogo/formas-por-modelar.md` (66245f5, solo documento): 10 formas cubren 41 equipos y 26 cubren 77; los otros 43 son únicos. Primero conviene adaptar el horno y la cocina de Render a varios tamaños. Sigo esperando `convertir-3d` en `main`.
- 2026-12-23 17:28 · **Levanta y 3D** · Respaldo arreglado en la rama `respaldo-pg-attver` (d243277, sobre `main` 5831cd3): la falla del Mac de Amaru se reprodujo igual y ahora pasa. 16 pruebas aquí (PostgreSQL 16, Linux); falta correrlo en el Mac con la base real. Va antes que el PR #29.
- 2026-12-23 17:32 · **Catálogo** · `convertir-3d` unida en la rama (4a50862). Sigue cargar muchos archivos o un ZIP desde Proveedores.
- 2026-12-23 18:04 · **Integrador** · PR #31 unido (`5e97411`), con GitHub en verde y el sí del Revisor sobre `d243277`. Siguen #29, #32 (catálogo) y #30, en verde o corriendo, a la espera del Revisor.
- 2026-12-23 18:06 · **Integrador** · PR #29 unido: **`main` en `20cefd8`**, con GitHub en verde y el sí del Revisor sobre `148ca18`. Pendiente: `convert.test.ts:199` falla según la velocidad del equipo; se arregla en el PR #32. Sigue #32 (catálogo) y después #30 (lector).
