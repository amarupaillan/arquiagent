# Receta: equipos dibujados por nosotros

`equipment.py` dibuja equipos de cocina a partir de sus medidas de afuera. Sirve cuando no hay 3D del fabricante. Si el fabricante lo entrega, manda ese.

Son **genéricos**: no representan el modelo que se vende, y hay que decirlo en la entrega. Son nuestros, sin partes de otros ni logos. La app todavía no los usa.

```bash
cd services/render-worker
uv run --no-sync python tools/equipment.py /tmp/equipos
uv run --no-sync python tools/equipment.py /tmp/equipos --only cocina --size 1200 900 850
```

Cada equipo sale dos veces, con la misma forma y las mismas medidas:

| | Triángulos | Archivo | Para |
|---|---|---|---|
| `horno.glb` | 51 mil | 1,7 MB | la foto |
| `horno-liviano.glb` | 5 mil | 0,3 MB | la maqueta |
| `cocina.glb` | 48 mil | 1,5 MB | la foto |
| `cocina-liviano.glb` | 3 mil | 0,2 MB | la maqueta |

La liviana no redondea los cantos y deja fuera pernos, rejillas chicas y agujeros de los quemadores. No está probada en un iPad.

## Medidas de entrada, en milímetros

| Equipo | Medidas, en orden | De partida | Mínimo |
|---|---|---|---|
| `horno` | ancho, fondo, alto del horno, alto de la base | 850 775 1014 700 | 750 600 750 300 |
| `cocina` | ancho, fondo, alto de la parrilla | 800 900 850 | 400 700 800 |

- **Horno:** el panel mide siempre 220 de ancho; lo que cambia es la puerta. Las bandejas se reparten según el alto.
- **Cocina:** dos quemadores por cada 400 de ancho, y una perilla por quemador más la del horno.
- La manilla, los ductos y el respaldo sobresalen de esas medidas.
- Todo lo demás es supuesto. Un arquitecto tiene que decir si se ve bien.

## Partes de cada equipo

- **Horno:** base con patas regulables, guías y bandejas; cuerpo con cámara hueca, luz, guías, tres bandejas y ventilador; puerta con marco, borde negro, vidrio, sello, bisagras y manilla; canal de goteo; panel con pantalla, botones, perilla y rejilla; ductos arriba.
- **Cocina:** patas; cuerpo; puerta con marco y manilla; panel con perillas; cubierta con borde; quemador de fierro con corona de bronce; parrillas de fierro; respaldo con salida de humo.

## Materiales

Llevan el nombre de los nuestros, y al hacer la foto el worker les pone el mismo acero que al resto de la cocina: `acero-inox-304`, `acero-negro`, `fierro-fundido`, `goma-negra`. Los propios del equipo son `vidrio-horno`, `negro-brillante`, `bronce`, `interior`, `luz-calida` y `luz-pantalla`.

## Agregar otro tipo

1. Buscar una ficha con ancho, fondo y alto. Se copian las medidas, no el diseño.
2. Escribir una función con esas medidas como argumentos y sus mínimos con `at_least`. El origen va en el piso, al centro, con el frente hacia `-y`.
3. Armarlo con las piezas que ya están: `box`, `drum` (cilindro), `ring`, `rod` (barra doblada), `frame` (marco), `shell` (caja abierta), `pan` (bandeja GN) y `bolt`. Las posiciones se calculan desde las medidas.
4. Lo que da realismo, en este orden: huecos de verdad con algo adentro, separación entre puertas y cuerpo, cantos redondeados, y manillas, perillas y patas con grosor real.
5. Sumarlo a `EQUIPMENT` y a `tests/test_equipment.py`, que revisa medidas y que la liviana no pase de 8 mil triángulos.
6. Mirarlo de cerca en una foto con el procesador, al lado de otro equipo.
