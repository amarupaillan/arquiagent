# Traspaso: traer equipos de los proveedores

> **2026-12-23: esta rama pasa al chat Catálogo.** Trae unida `claude/festive-hypatia-xmb9zr` (7c2e017), que es la dueña de las cuentas en la base y del agente que busca los 3D. Lee también `agente-portales.md`.

Rama `scraper-catalogos`, desde `equipos-nuevos`. Sin PR y sin merge. Trae **una migración escrita y no aplicada**: `20261223150000_supplier_accounts.sql`. **Nunca se entró a un sitio real:** todo se probó con un portal falso.

## Qué hace

Pantalla nueva: **Librería → Proveedores**.

1. **Conectar cuenta:** usuario, clave y la página donde se escribe. Se puede cambiar o quitar.
2. **Traer equipos:** 5, 20 o 60. Muestra el avance y los equipos a medida que llegan. Se puede detener y seguir después.
3. **Guardar:** la persona marca cuáles entran a la librería. Todos quedan "por confirmar".

De cada equipo trae nombre, marca, modelo, medidas, foto, enlace al 3D, página y fecha, además de agua fría y caliente, desagüe, gas, electricidad y extracción, con la frase de donde salió cada uno. Lo que la página no dice queda vacío. Si da dos valores, se marca y no se elige.

## Cómo se cuida la clave

- **Se guarda en la base de datos**, cifrada, como pidió Amaru el 23 de diciembre, si el servidor tiene `SUPPLIER_SECRET_KEY`. Sin esa llave queda en el Mac, como antes. Es una cuenta por oficina. Detalle en `agente-portales.md`.
- **Cambio en la migración, que hay que conservar:** la tabla acepta el estado `tried` (se mandó la clave y no se supo si entró). Sin él, traer equipos con cuenta falla siempre, porque se anota antes de escribir la clave.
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

## Decisiones tomadas, por confirmar con Amaru

- **Pantalla en vez de comando.** El plan pedía un comando con un archivo para revisar y un paquete SQL. La pantalla cumple lo mismo: se revisa ahí y se guarda como borrador.
- **Lo maneja código, no una IA.** Una página puede traer instrucciones escondidas, y ahí hay una sesión abierta.
- **Playwright pasa a producción** (`playwright-core` 1.65.2, Apache-2.0). El plan pedía aprobarlo aparte.

## Falta

- **Aplicar la migración**: solo escrita.
- **"Buscar 3D" (el agente) no anota `tried` antes de mandar la clave ni pregunta antes de repetirla.** "Traer equipos" sí. Un corte a la mitad haría que se pruebe de nuevo sin que nadie lo sepa. Conviene igualarlos.
- **La unión de las dos ramas no se miró en pantalla**, solo con pruebas.
- **Instalar el navegador en el Mac**, una vez: `pnpm --filter @arquiagent/web exec playwright-core install chromium-headless-shell`.
- **Obscura:** lo usa "Buscar 3D"; "Traer equipos" usa Chromium. Para pasarlo a Obscura hay una entrada, `ARQUIAGENT_BROWSER_CDP`, **sin probar**: hay que comprobar que respeta el bloqueo de pedidos, el túnel propio y los WebSocket. De eso depende el cuidado de la clave.
- **Encontrar todo en la web con navegador propio:** se escribió una versión que recorre los sitios de los proveedores sin Firecrawl y se sacó para no duplicar al agente. Está en el commit `fed30af`, `apps/web/lib/library/portal/web.ts`.
- **Probar un portal real.** El ingreso reconoce formularios comunes. Si el de Rational es distinto, habrá que ajustarlo con la cuenta en la mano.
- **Portales que piden ingresar por otra empresa** (Microsoft, Google): se detiene, porque la clave no se escribe en otro sitio.
- **Código de verificación:** "Traer equipos" se detiene y avisa. En "Buscar 3D" sí se puede escribir.
- **Fotos y archivos 3D que piden sesión:** se bajan sin la cuenta, así que pueden faltar. La pantalla lo dice.

## Pruebas y revisión

- Otro agente la revisó dos veces, con ataques hechos a propósito. Lo que encontró se corrigió con pruebas, salvo el límite 1. La unión con el agente no tuvo revisión aparte.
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
