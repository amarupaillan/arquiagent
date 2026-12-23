# Traspaso: traer equipos de los proveedores

Rama `scraper-catalogos`, desde `equipos-nuevos`. Sin PR, sin merge y sin migraciones. **Nunca se entró a un sitio real:** todo se probó con un portal falso.

## Qué hace

Pantalla nueva: **Librería → Proveedores**.

1. **Conectar cuenta:** usuario, clave y la página donde se escribe. Se puede cambiar o quitar.
2. **Traer equipos:** 5, 20 o 60. Muestra el avance y los equipos a medida que llegan. Se puede detener y seguir después.
3. **Guardar:** la persona marca cuáles entran a la librería. Todos quedan "por confirmar".

De cada equipo trae nombre, marca, modelo, medidas, foto, enlace al 3D, página y fecha, además de agua fría y caliente, desagüe, gas, electricidad y extracción, con la frase de donde salió cada uno. Lo que la página no dice queda vacío. Si da dos valores, se marca y no se elige.

## Cómo se cuida la clave

- Se cifra en el computador donde corre la app (`ARQUIAGENT_DATA_DIR/suppliers/`). La llave está en otra carpeta, `~/.config/arquiagent/accounts.key`. Ninguna entra a git, a la base ni a la nube.
- Después de guardarla no vuelve a la pantalla, ni en parte. No sale en registros ni en errores.
- Solo se escribe en la dirección exacta que indicó la persona. Si la página lleva a otra, se detiene.
- **Mientras está escrita, el navegador solo habla con el portal.** Ni un programa de la página ni una redirección pueden mandarla a otro sitio. Si el formulario la pondría en la dirección, no se manda.
- Se prueba una sola vez, y se anota antes de mandarla. Si la rechazan, hay que cambiarla. Si no quedó claro si entró, hay que confirmar para probar de nuevo.
- Quitar la cuenta o la empresa la borra. Si no se puede borrar, la empresa sigue en la lista.
- **Límite:** quien ya está dentro de la sesión de ese Mac puede leer los datos y la llave.

## Cómo se porta con los sitios

- Antes de traer, la persona confirma que las condiciones del sitio lo permiten. Queda anotado quién y cuándo. Con True avisa que hace falta permiso escrito.
- Respeta el `robots.txt` de cada dirección, abre una página a la vez con pausas de 2 a 4 segundos, y no compra ni manda formularios, salvo el de ingreso.
- No esquiva captchas. Solo un recorrido a la vez en todo el servidor.
- No gasta: usa un navegador propio y no Firecrawl.

## Decisiones tomadas, por confirmar con Amaru

- **Pantalla en vez de comando.** El plan pedía un comando con un archivo para revisar y un paquete SQL. La pantalla cumple lo mismo: se revisa ahí y se guarda como borrador.
- **Lo maneja código, no una IA.** Una página puede traer instrucciones escondidas, y ahí hay una sesión abierta. El agente que busque por su cuenta queda para después, sin acceso a la clave.
- **Playwright pasa a producción** (`playwright-core` 1.65.2, Apache-2.0). El plan pedía aprobarlo aparte.

## Falta

- **Instalar el navegador en el Mac**, una vez: `pnpm --filter @arquiagent/web exec playwright-core install chromium-headless-shell`.
- **El navegador libre que mencionó Amaru.** Puede ser [Obscura](https://github.com/h4ckf0r0day/obscura) (Apache-2.0): falta que confirme el nombre. Hay una entrada para conectarlo, `ARQUIAGENT_BROWSER_CDP`, solo en el mismo computador. **No está probada**, y es un programa nuevo por el que pasaría la clave.
- **Probar un portal real.** El ingreso reconoce formularios comunes. Si el de Rational es distinto, habrá que ajustarlo con la cuenta en la mano.
- **Portales que piden ingresar por otra empresa** (Microsoft, Google): se detiene, porque la clave no se escribe en otro sitio.
- **Código de verificación:** se detiene y avisa. No se puede escribir todavía.
- **Fotos y archivos 3D que piden sesión:** se bajan sin la cuenta, así que pueden faltar. La pantalla lo dice.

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
pnpm --filter @arquiagent/web test   # sin navegador instalado, 16 pruebas del portal se saltan
```
