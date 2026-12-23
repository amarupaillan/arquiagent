# Traspaso: traer equipos de los proveedores

> **2026-12-23: unida en `claude/festive-hypatia-xmb9zr`**, que es la única rama del catálogo. Lo que sigue vale para el guardado de las cuentas y el recorrido. Lo que aquí falta sobre 3D, fotos, precios, códigos y Obscura está hecho en esa rama: `docs/handoff/agente-portales.md`.

Rama `scraper-catalogos`, desde `equipos-nuevos`. Sin PR y sin merge. Trae **una migración escrita y no aplicada**: `20261223150000_supplier_account.sql`. Sin ella la pantalla de proveedores avisa que falta preparar la base. **Nunca se entró a un sitio real:** todo se probó con un portal falso.

## Qué hace

Pantalla nueva: **Librería → Proveedores**.

1. **Conectar cuenta:** usuario, clave y la página donde se escribe. Se puede cambiar o quitar.
2. **Traer equipos:** 5, 20 o 60. Muestra el avance y los equipos a medida que llegan. Se puede detener y seguir después.
3. **Guardar:** la persona marca cuáles entran a la librería. Todos quedan "por confirmar".

De cada equipo trae nombre, marca, modelo, medidas, foto, enlace al 3D, página y fecha, además de agua fría y caliente, desagüe, gas, electricidad y extracción, con la frase de donde salió cada uno. Lo que la página no dice queda vacío. Si da dos valores, se marca y no se elige.

## Cómo se cuida la clave

- **Se guarda en la base de datos**, cifrada, como pidió Amaru el 23 de diciembre. La llave queda fuera de la base, en el computador donde corre la app: `~/.config/arquiagent/accounts.key`. Se crea sola la primera vez.
- Cada persona ve, cambia y borra solo su cuenta. Un administrador no ve la de otro, y los servicios no entran a esa tabla.
- Si alguien cambia en la base la página de ingreso, lo cifrado no se abre. La base rechaza una clave sin cifrar.
- Si se pierde la llave, hay que escribir las claves de nuevo. Conviene incluirla en el respaldo, aparte de la base.
- Después de guardarla no vuelve a la pantalla, ni en parte. No sale en registros ni en errores.
- Solo se escribe en la dirección exacta que indicó la persona. Si la página lleva a otra, se detiene.
- **Mientras está escrita, el navegador solo habla con el portal.** Ni un programa de la página ni una redirección pueden mandarla a otro sitio. Si el formulario la pondría en la dirección, no se manda.
- Después de ingresar, de otros sitios solo entran los programas y estilos que arman la página. Si una página repite la clave en un texto, una foto o un enlace, se borra antes de guardar.
- Se prueba una sola vez, y se anota antes de mandarla. Si la rechazan, hay que cambiarla. Si no quedó claro si entró, hay que confirmar para probar de nuevo; ahí sigue aunque no pueda comprobar que entró.
- Quitar la cuenta o la empresa la borra. Si no se puede borrar, la empresa sigue en la lista.
- **Límite 1:** un programa malicioso dentro del portal podría esconder la clave, disfrazada, en la dirección de otro programa. Cerrarlo del todo rompería portales normales. Conviene usar una clave que no se repita en otros sitios.
- **Límite 2:** quien ya está dentro de la sesión de ese Mac puede leer los datos y la llave.

## Cómo se porta con los sitios

- Antes de traer, la persona confirma que las condiciones del sitio lo permiten. Queda anotado quién y cuándo. Con True avisa que hace falta permiso escrito.
- Respeta el `robots.txt` de cada dirección, abre una página a la vez con pausas de 2 a 4 segundos, y no compra ni manda formularios, salvo el de ingreso.
- No esquiva captchas. Solo un recorrido a la vez en todo el servidor.
- No gasta: usa un navegador propio y no Firecrawl.

## Buscar con navegador propio

Con `ARQUIAGENT_FIND_BROWSER=1`, el buscador que ya está en la librería ("busca hornos combi en Unox") recorre los sitios de los proveedores con el navegador propio, sin Firecrawl. Usa el índice que publica cada sitio y su portada, respeta `robots.txt` y no usa cuentas ni claves.

**Para buscar en toda la web** sigue haciendo falta Firecrawl: Google y los demás no permiten que un programa los use así, y saltárselo sería evasión. Viene apagado hasta instalar el navegador en el Mac.

## Decisiones tomadas, por confirmar con Amaru

- **Una cuenta por persona.** El plan de `docs/partes/libreria-cuentas.md` decía una por oficina. Si papá y Amaru usan el mismo portal, cada uno la conecta una vez.
- **Pantalla en vez de comando.** El plan pedía un comando con un archivo para revisar y un paquete SQL. La pantalla cumple lo mismo: se revisa ahí y se guarda como borrador.
- **Lo maneja código, no una IA.** Una página puede traer instrucciones escondidas, y ahí hay una sesión abierta. La búsqueda propia va aparte y no tiene acceso a la clave.
- **Playwright pasa a producción** (`playwright-core` 1.65.2, Apache-2.0). El plan pedía aprobarlo aparte.

## Falta

- **Aplicar la migración**, con el sí de Amaru.
- **Instalar el navegador en el Mac**, una vez: `pnpm --filter @arquiagent/web exec playwright-core install chromium-headless-shell`.
- **Obscura**, el navegador libre que pidió Amaru: **no está probado**. No se pudo traer a esta sesión. Hay una entrada para conectarlo, `ARQUIAGENT_BROWSER_CDP`, solo en el mismo computador. Antes de usarlo con una cuenta real hay que comprobar que respeta el bloqueo de pedidos, el túnel propio y los WebSocket: de eso depende el cuidado de la clave. Sin las funciones para esconderse de los sitios.
- **No están hechos:** bajar los 3D que piden sesión, y encontrar un producto y su precio desde una foto.
- **Probar un portal real.** El ingreso reconoce formularios comunes. Si el de Rational es distinto, habrá que ajustarlo con la cuenta en la mano.
- **Portales que piden ingresar por otra empresa** (Microsoft, Google): se detiene, porque la clave no se escribe en otro sitio.
- **Código de verificación:** se detiene y avisa. No se puede escribir todavía.
- **Fotos y archivos 3D que piden sesión:** se bajan sin la cuenta, así que pueden faltar. La pantalla lo dice.

## Pruebas y revisión

- Otro agente la revisó dos veces, con ataques hechos a propósito. Lo que encontró se corrigió con pruebas, salvo el límite 1. El guardado en la base y la búsqueda propia tuvieron una revisión aparte.
- **Semgrep no corrió:** su sitio está bloqueado desde la nube.
- En `apps/web` fallan cinco pruebas de `costs-shared.test.ts` por una fecha vencida. Ya fallaban en `main`.

## Marcas para elegir

Direcciones vistas en una búsqueda; **no se revisaron sus condiciones de uso**.

| Abatidores | Ablandadores y filtros |
|---|---|
| [Irinox](https://www.irinoxprofessional.com/en_us/products/roll-in-blast-chillers/multifresh-mya/multifresh-mya-1302) | [BWT](https://www.bwt.com/en-gb/-/media/bwt/uk/downloads---current-models/installation-and-operating-manuals/bwt-bestsoft-water-softener.pdf) |
| [Electrolux Professional](https://www.electroluxprofessional.com/commercial-kitchen-equipment/refrigeration/blast-chiller-freezers-crosswise/skyline-chills-blast-chiller-20gn2-1-pass-through-200-kg-remote-727969/) | [Brita Professional](https://professional-filter.brita.co.uk/products/purity-c-clean) (filtros, no ablandadores) |
| Traulsen (solo se vio una ficha en una tienda) | [Antunes](https://antunes.com/products/water-treatment/water-softeners/) |

## Cómo probar

```sh
pnpm --filter @arquiagent/web demo:seed && pnpm --filter @arquiagent/web demo
```

En `http://127.0.0.1:3461/libreria/proveedores`: "Otra empresa", nombre cualquiera y dirección `example.com`. Conectar con usuario `prueba`, clave `prueba` y página `https://portal.example.com/ingreso`.

```sh
pnpm --filter @arquiagent/supabase test   # permisos de la tabla
pnpm --filter @arquiagent/web test   # sin navegador instalado, las pruebas del portal se saltan
```
