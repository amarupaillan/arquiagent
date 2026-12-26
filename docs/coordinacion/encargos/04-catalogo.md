# Encargo: Catálogo de equipos

- **Chat:** "ArquiAgent supplier scraper design" → **Catálogo**. Rama `claude/festive-hypatia-xmb9zr`.
- **Meta de Amaru (23 dic):** "un agente que busque y encuentre": los 100 a 150 equipos más usados en cocinas industriales, bajados con sus créditos de Firecrawl y desde los portales, cargados en la librería. Por ahora el único acceso es el Rational Portal.

## Contexto que necesitas

- Tu traspaso `docs/handoff/agente-portales.md`.
- **Hay trabajo doble.** Después de que uniste `scraper-catalogos`, el chat de Levanta siguió en esa rama (`fed30af`, "keep supplier accounts sealed in the database"). Hoy las dos ramas chocan en 9 archivos y las dos guardan las cuentas cifradas. Desde ahora el catálogo tiene un solo dueño: tú.
- `convertir-3d` (STEP, FBX y OBJ a GLB) entra a `main` antes que tu rama.

## Tus carpetas

`apps/web/lib/portals/**`, `apps/web/lib/library/**`, las pantallas de Proveedores y `docs/catalogo/**`.

## Pasos

1. **Una sola rama.** Trae `origin/scraper-catalogos` (`fed30af`) a la tuya. Deja una sola forma de guardar las cuentas y un solo cambio a la base. Escribe en `avisos.md` cuál quedó y por qué.
2. **Al día.** Une `origin/claude/nifty-sagan-v4eh6o` (la integración, que va a ser `main`), resuelve los choques, corre las pruebas y avisa el commit.
3. **La lista.** `docs/catalogo/lista-equipos.md` con 120 equipos: tipo, marca, modelo, por qué es de los más usados, página de la fuente y si publica 3D. Reparto de partida: cocción 30, frío 20, lavado 12, preparación 15, acero inoxidable 18, extracción 8, autoservicio y línea 12, bar y café 5. **Ningún modelo sin una página que hayas abierto:** lo que no tenga fuente va marcado "por confirmar".
4. **Avance a la vista.** Una tabla en la pantalla de Proveedores, o un comando, que diga de los 120 cuántos tienen ficha, cuántos 3D y cuántos faltan y por qué.
5. **Rational.** Deja escrito, paso a paso y corto, lo que Amaru hace en su Mac para conectar su cuenta y pedir un solo equipo de prueba.

## No toques

No entres a ningún portal real desde la nube. True no se baja hasta tener su permiso escrito. No gastes créditos.

## Terminado cuando

La rama está al día y avisada, la lista tiene 120 filas con fuente, y Amaru tiene sus pasos para Rational.
