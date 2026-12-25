# Sistema visual

Desde el 2026-12-25. Pedidos de Amaru: "hagan un rediseño de la app a una estética más pro con este logo y tipografía" y, al ver la primera muestra: "quiero agre mas gradient y sea mas contraste todo como mas trazos que se pasan como estetica ejeniero de los 90s como un blueprint poero en negro y con gradient grain de colores como acento". Los valores viven en `apps/web/app/globals.css`; aquí está el porqué.

## La idea

**Un plano técnico de los 90, en negro.** Líneas blancas finas, cuadrícula, cotas y trazos que se pasan de las esquinas. El degradado con grano es el único adorno, y va solo en lo principal.

| Pieza                              | Clase                   | Dónde                                                                                        |
| ---------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| Marco con líneas que se pasan 7 px | `shadow-card`, `.glass` | Tarjetas, barras y paneles                                                                   |
| Degradado con grano, letra negra   | `acento`                | El botón principal, "Hablar", "Empezar un plano" y la marca del menú. Uno o dos por pantalla |
| Cuadrícula con marcas de registro  | `.hoja`                 | Páginas del menú e ingreso                                                                   |
| Cuadrícula sola                    | `.drafting-grid`        | El lienzo del plano y el diseñador, que deben quedar limpios                                 |
| Cota bajo el título                | `.cota`                 | Títulos de página                                                                            |

Todo se dibuja en el CSS: no se baja ninguna imagen.

En el dibujo y en los avisos, el color significa algo:

| Color                     | Qué dice                                |
| ------------------------- | --------------------------------------- |
| Azul                      | Lo propuso la IA, o es la pieza elegida |
| Rojo                      | Se borra, o no calza                    |
| Ámbar                     | Falta confirmarlo                       |
| Verde                     | Ya quedó                                |
| Naranja, solo en el plano | Distancias a lo más cercano             |

## Negro o blanco

Pedido de Amaru, al aprobar el rediseño: "agregar light/dark mode". Toda la app parte en negro y pasa a blanco con un botón: en la mesa, arriba, junto a Cotizar (círculo mitad y mitad); en las otras páginas, al pie del menú. Se recuerda en cada equipo.

- El blanco no es otro diseño: los mismos trazos y el mismo degradado, con tinta negra.
- La elección vive en `apps/web/lib/theme.ts` y se marca en `<html data-theme="light">`. Se pone antes de dibujar la página, para que no parpadee.
- Láminas, PDF y DXF salen iguales en los dos.
- Un color nuevo se declara dos veces en `globals.css`: en `:root` y en el bloque claro.

## Dos superficies

| Superficie                      | Dónde                                                                      | Clase         |
| ------------------------------- | -------------------------------------------------------------------------- | ------------- |
| **La del tema**, negra o blanca | Toda la app, también el plano, sus miniaturas, lo importado y el diseñador | La de siempre |
| **Papel**                       | Láminas y comparación de versiones                                         | `.lamina`     |

Cada superficie declara todos los colores. Un componente usa siempre los mismos nombres (`text-ink`, `bg-sheet`) y se ve bien en las dos. **Un dibujo no lleva colores fijos**: con `#000` o `fill-white` desaparece en una de ellas.

| Nombre                | Para qué                                                                         |
| --------------------- | -------------------------------------------------------------------------------- |
| `chrome`              | Menú y cabecera: el negro del logo                                               |
| `paper`               | Fondo                                                                            |
| `sheet`               | Paneles y tarjetas                                                               |
| `field`               | Campos y botones secundarios                                                     |
| `ink`, `ink-soft`     | Texto, y texto de apoyo                                                          |
| `on-ink`              | Texto sobre un relleno (`bg-ink`, `bg-pencil`, `bg-redline`). Nunca `text-white` |
| `line`, `line-strong` | Separar, y bordear lo que se toca                                                |

## Forma

- **Esquinas rectas.** El círculo completo queda para los números de los avisos.
- **Las superficies se separan con una línea.** Solo lleva sombra lo que flota.
- **Botones de 44 px o más.** Nada depende de pasar el puntero por encima.

## Letras

| Letra             | Dónde                                   | Por qué                                                                                                      |
| ----------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Jaro**          | Títulos de página y diálogos de ingreso | Es la letra abierta más parecida al logo: comparte la N en arco y los cortes rectos. Se comparó con otras 21 |
| **IBM Plex Sans** | Todo lo demás y los números del plano   | Distingue I, l y 1, y su cero no lleva raya: en un plano se confundiría con Ø (diámetro)                     |

Un nombre de plano o de equipo va en IBM Plex Sans aunque sea título (`<PageHead named>`): puede traer números y códigos.

En la mesa la letra parte en 13 px (antes, 11) y en las otras páginas en 14 px. La meta de la auditoría es 14 en todas partes.

### Licencias

Ambas tienen licencia SIL Open Font License 1.1, que permite usarlas y distribuirlas con la app. El texto va junto a cada archivo, en `apps/web/app/fonts/`.

| Letra         | Origen                      | Paquete                              | Archivo                      |
| ------------- | --------------------------- | ------------------------------------ | ---------------------------- |
| Jaro          | github.com/agyeiarcher/Jaro | `@fontsource-variable/jaro`          | `Jaro-Variable.woff2`        |
| IBM Plex Sans | IBM Corp.                   | `@fontsource-variable/ibm-plex-sans` | `IBMPlexSans-Variable.woff2` |

Salieron Geist y Barlow.

## Logo

Redibujado en vectores sobre una grilla isométrica 2:1, desde la imagen que mandó Amaru (`apps/web/public/brand/arquiagent-logo-referencia.png`, en la rama `claude/great-curie-llgijw`). Las letras del logo son dibujo propio, no una fuente. Dos arreglos frente a la referencia: todas las diagonales tienen la misma pendiente, y la N perdió un diente que solo tenía a la izquierda.

- La forma está en `apps/web/components/brand-paths.ts`. En la app se usa `<Logo>` o `<BrandMark>`.
- `node scripts/brand-assets.ts`, desde `apps/web`, genera los archivos de `public/brand/` (isotipo, logo y logo horizontal, en blanco y en negro), el ícono de la pestaña y el del iPad.
- En la pestaña la línea es más gruesa, para que aguante a 16 px.

## Pendiente

- **Importar:** la pantalla de progreso por capas la están haciendo Lector y Rendimiento. Aquí solo cambió el aspecto de la espera actual.
- **Teléfono:** el plano sigue quedando chico (problema 7 de la auditoría). Es el paso 8 del plan.
- **PDF y láminas:** conservan sus colores de impresión.
- **Asistente:** después de sacar el archivo con el cambio, sigue a la vista "¿Lo dejo ahí?". Falta distinguir esa pregunta de las que siguen valiendo, como hacia dónde abre una puerta.

## Capturas

|            | Antes                                    | Después                            |
| ---------- | ---------------------------------------- | ---------------------------------- |
| Mesa       | ![](capturas/rediseno/mesa-antes.jpg)    | ![](capturas/rediseno/mesa.jpg)    |
| Mesa, en blanco | | ![](capturas/rediseno/mesa-claro.jpg) |
| Mis planos | ![](capturas/rediseno/planos-antes.jpg)  | ![](capturas/rediseno/planos.jpg)  |
| Ingreso    | ![](capturas/rediseno/ingreso-antes.jpg) | ![](capturas/rediseno/ingreso.jpg) |
