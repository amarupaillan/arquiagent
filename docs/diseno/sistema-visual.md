# Sistema visual

Desde el 2026-12-25. Pedido de Amaru: "hagan un rediseño de la app a una estética más pro con este logo y tipografía". Los valores viven en `apps/web/app/globals.css`; aquí está el porqué.

## La idea

**La herramienta es negra, blanca y gris, como el logo. El color solo aparece cuando significa algo.** El plano es lo más claro de la pantalla, y por eso es lo primero que se mira.

| Color | Qué dice |
|---|---|
| Azul | Lo propuso la IA, o es la pieza elegida |
| Rojo | Se borra, o no calza |
| Ámbar | Falta confirmarlo |
| Verde | Ya quedó |
| Naranja, solo en el plano | Distancias a lo más cercano |

No se usa color para decorar. El botón principal es blanco sobre negro.

## Dos superficies

| Superficie | Dónde | Clase |
|---|---|---|
| **Herramienta**, oscura | Menú, barras, paneles, diálogos | La de siempre; `.glass` para lo que va encima de la lámina |
| **Lámina**, clara | El plano, sus miniaturas, lo importado, la comparación, el diseñador de piezas | `.drafting-grid`, `.cover`, `.lamina` |

Cada superficie declara todos los colores. Un componente usa siempre los mismos nombres (`text-ink`, `bg-sheet`) y se ve bien en las dos. **Todo dibujo de un plano va dentro de una lámina**: sobre oscuro, los muros negros no se ven.

| Nombre | Para qué |
|---|---|
| `chrome` | Menú y cabecera: el negro del logo |
| `paper` | Fondo |
| `sheet` | Paneles y tarjetas |
| `field` | Campos y botones secundarios |
| `ink`, `ink-soft` | Texto, y texto de apoyo |
| `on-ink` | Texto sobre un relleno (`bg-ink`, `bg-pencil`, `bg-redline`). Nunca `text-white` |
| `line`, `line-strong` | Separar, y bordear lo que se toca |

## Forma

- **Esquinas casi rectas**, de 2 a 8 px. El círculo completo queda para los números de los avisos.
- **Las superficies se separan con una línea.** Solo llevan sombra los diálogos.
- **Botones de 44 px o más.** Nada depende de pasar el puntero por encima.

## Letras

| Letra | Dónde | Por qué |
|---|---|---|
| **Jaro** | Títulos de página y diálogos de ingreso | Es la letra abierta más parecida al logo: comparte la N en arco y los cortes rectos. Se comparó con otras 21 |
| **IBM Plex Sans** | Todo lo demás y los números del plano | Distingue I, l y 1, y su cero no lleva raya: en un plano se confundiría con Ø (diámetro) |

Un nombre de plano o de equipo va en IBM Plex Sans aunque sea título (`<PageHead named>`): puede traer números y códigos.

En la mesa la letra parte en 13 px (antes, 11) y en las otras páginas en 14 px. La meta de la auditoría es 14 en todas partes.

### Licencias

Ambas tienen licencia SIL Open Font License 1.1, que permite usarlas y distribuirlas con la app. El texto va junto a cada archivo, en `apps/web/app/fonts/`.

| Letra | Origen | Paquete | Archivo |
|---|---|---|---|
| Jaro | github.com/agyeiarcher/Jaro | `@fontsource-variable/jaro` | `Jaro-Variable.woff2` |
| IBM Plex Sans | IBM Corp. | `@fontsource-variable/ibm-plex-sans` | `IBMPlexSans-Variable.woff2` |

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

| | Antes | Después |
|---|---|---|
| Mesa | ![](capturas/rediseno/mesa-antes.jpg) | ![](capturas/rediseno/mesa.jpg) |
| Mis planos | ![](capturas/rediseno/planos-antes.jpg) | ![](capturas/rediseno/planos.jpg) |
| Ingreso | ![](capturas/rediseno/ingreso-antes.jpg) | ![](capturas/rediseno/ingreso.jpg) |
