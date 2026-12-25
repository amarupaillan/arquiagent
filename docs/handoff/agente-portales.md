# Traspaso: agente que trae 3D de los portales y busca precios

Rama `claude/festive-hypatia-xmb9zr`. Junta `equipos-nuevos` y `scraper-catalogos`. Sin PR, sin merge y con una migración sin aplicar. **Nunca se entró a un portal real** ni se usó Firecrawl o la IA de verdad.

## Qué hace

- **Librería → Proveedores → Buscar 3D.** Se escribe el equipo. Entra con la cuenta guardada, baja hasta 10 archivos y los deja en la librería, por confirmar. Si el portal pide un código, la pantalla lo pide y espera 3 minutos.
- **No repite.** Lo que ya tiene 3D no se baja. A lo que estaba sin 3D se lo agrega. Un archivo que comparten dos modelos se guarda una vez.
- **Marca.** Queda con su marca y la dirección de su fuente en la clave. La etiqueta `certified` (no se modifica) la calcula la base (`20261222170000_library_tags.sql`).
- **Precio aproximado.** Con una foto sale junto a los resultados. Por nombre, con el botón "Ver cuánto vale, más o menos". Muestra el rango, si es el mismo modelo o parecidos, y la página de cada precio.
- **Avance.** Proveedores muestra cuántos de los 120 equipos más usados tienen ficha y 3D, y qué falta en cada uno. La lista está en `docs/catalogo/lista-equipos.md`.

## Recorrer el portal entero

**Proveedores → Recorrer el portal.** Entra una vez con la cuenta y revisa página por página. Guarda cada equipo apenas lo encuentra, con su ficha en PDF, hasta 6 fotos y su 3D, por confirmar.

- **Formato.** Baja un solo 3D por equipo, en este orden: GLB, STEP, FBX, OBJ, DWG, Revit. Si uno no abre, prueba el siguiente. Un ZIP se abre y se usa el mejor 3D que trae.
- **Detener y seguir.** Se detiene en cualquier momento. "Seguir donde quedó" no repite páginas ni descargas, tampoco si se reinició el servidor.
- **Avance.** Muestra páginas revisadas y por revisar, lo guardado, y "Para ver a mano": lo que no bajó, con su enlace y el motivo.
- **Permiso.** De cualquier marca pide quién lo dio y cuándo. Queda anotado en cada archivo.
- **Ritmo.** 2 segundos entre páginas y 250 páginas por visita. Respeta el `robots.txt`.
- **Se detiene solo** si el portal pide un captcha, cierra la sesión, contesta que está frenando al programa, o falla varias veces seguidas. No insiste.

El avance está en la carpeta de datos (`suppliers/<organización>/<sitio>.<persona>.tour.json`), sin la clave. El código está en `portal/agent/tour.ts` y `equipment.ts`.

Se puede probar en la demostración: agregar la empresa `example.com`, con usuario y clave `prueba` y la página `https://portal.example.com/ingreso`.

## Qué se sumó a `scraper-catalogos`

Su pantalla, su recorrido por catálogo y su guardado siguen igual. Cambió esto:

- **Una sola forma de guardar las cuentas:** en la base, cifradas, una por persona, con la llave en el Mac (`~/.config/arquiagent/accounts.key`, se crea sola). Se eligió la de `scraper-catalogos`: usa una tabla en vez de tres, no pide copiar una llave a mano y el sello también cubre la página de ingreso. Se quitaron el archivo en el Mac, `SUPPLIER_SECRET_KEY` y la otra migración. Se perdió el registro histórico de usos: queda la última vez que se usó y en qué terminó.
- **Mientras la clave está escrita, el navegador solo habla con el portal**, también con Obscura: sale por el túnel propio, que se cierra a los demás sitios.
- **El intento se anota antes de mandar la clave.** Si no quedó claro si entró, pregunta antes de probar de nuevo.
- **True:** además de la casilla, pide quién dio el permiso escrito y cuándo. Sin eso tampoco baja la foto ni el 3D de una búsqueda común.

## Para probarlo en el Mac

Paso a paso en `docs/catalogo/conectar-rational.md`.

## Límites

- El ingreso reconoce formularios comunes: clave directa, en dos pasos y con código. El de Rational puede pedir ajustes.
- Se detiene ante captchas, y si la página de ingreso lleva a otra dirección no escribe la clave.
- Los archivos que un portal arma con código en la página, sin un enlace, no se bajan.
- DWG y Revit se guardan, pero la maqueta usa la forma genérica. "Buscar 3D" tampoco abre los ZIP; el recorrido sí.
- Los precios que se ven dentro de un portal no se leen.
- Si el servidor se reinicia a mitad de una búsqueda, hay que pedirla de nuevo. El recorrido sí se puede seguir.
- El recorrido lee las medidas en la página. Las que están solo dentro del PDF no se leen: ese PDF queda guardado como ficha.
- Las fotos y los archivos que el portal tiene en otro sitio no se bajan.

## Qué se miró en GitHub

Licencias leídas en cada repositorio el 2026-12-23. No se copió código de ninguno.

| Proyecto | Licencia | Qué se hizo |
|---|---|---|
| [Obscura](https://github.com/h4ckf0r0day/obscura) | Apache-2.0 | **Se usa.** Es el navegador, sin su modo para esconderse |
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | **Se usa** para traer el catálogo (`scraper-catalogos`) |
| [Firecrawl](https://github.com/firecrawl/firecrawl) | AGPL-3.0 | **Se usa** como servicio, solo en páginas públicas |
| [browser-use](https://github.com/browser-use/browser-use) | MIT | Idea: la clave nunca llega al modelo. No se usa porque una IA manejaría la sesión abierta |
| [Crawlee](https://github.com/apify/crawlee) | Apache-2.0 | Idea: cola con topes |
| [Stagehand](https://github.com/browserbase/stagehand) | MIT | No: misma razón que browser-use |
| [Crawl4AI](https://github.com/unclecode/crawl4ai) | Apache-2.0 | No: hace lo mismo que Firecrawl |
| [Skyvern](https://github.com/Skyvern-AI/skyvern) | AGPL-3.0 | No: licencia, y una IA maneja la sesión |
| [Scrapling](https://github.com/D4Vinci/Scrapling) | BSD-3 | No: se ofrece para esquivar bloqueos |

## Pruebas

```sh
CHROME_BIN=… OBSCURA_BIN=… ARQUIAGENT_BROWSER_PATH=… pnpm --filter @arquiagent/web test
```

Sin esas rutas se saltan las del navegador que falte. El portal de mentira cubre: ingreso directo, en dos pasos, con código y dibujado con código; clave mala con un solo intento; captcha, formulario ajeno y redirección sin escribir la clave.

## El primer recorrido con una cuenta real

Se hace con Amaru mirando, en un solo portal y con pocas páginas, y se detiene a mano. Antes de recorrer más se revisa con esa persona la lista de enlaces saltados y el historial de la cuenta: que no haya ningún pedido, cambio ni aviso que no hizo nadie. Las pruebas usan portales inventados: no muestran todo lo que un portal real puede tener.
