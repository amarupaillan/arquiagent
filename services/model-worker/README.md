# services/model-worker

Convierte las fotos de una pieza en su geometría: piso, muros, esquinas, vanos, cielo y bultos. Entrega un `ScanGeometry` de `packages/scan-contract`, en unidades propias del escaneo: los milímetros los pone después el motor de escala.

Corre en el Mac, solo con el procesador, sin tarjeta gráfica y sin costo por uso.

**Estado:** el código está probado con piezas inventadas y con un pycolmap de mentira. **Nunca ha corrido con COLMAP real ni con fotos reales.** Eso es la prueba 0B, más abajo.

## Qué instalar

| Pieza | Para qué | Cuánto ocupa | Costo | Licencia |
|---|---|---|---|---|
| `pycolmap` 4.2.1 | Saber desde dónde se sacó cada foto. Hace falta | 21 MB de descarga, más `numpy` (5 a 11 MB) | Gratis | BSD-3-Clause |
| MapAnything en Modal | Respaldo para muros muy lisos. Está apagado | Nada en el Mac, salvo el paquete `modal` | Unos USD 0,05 por escaneo (estimado) | Apache-2.0 |

Desde la raíz del repo:

```sh
uv sync
uv run python -m model_worker doctor
```

`doctor` dice qué hay y qué falta, con los comandos para instalarlo. No instala nada. `pycolmap` va en una carpeta propia, `services/model-worker/.venv`, que no entra a git; para desinstalarlo se borra esa carpeta:

```sh
uv venv services/model-worker/.venv --python 3.12
uv pip install --python services/model-worker/.venv pycolmap==4.2.1
```

## Prueba 0B, a mano

1. Elige una pieza y mide 10 cosas con huincha o láser: muros, alto del cielo, puertas, ventanas. Anótalas.
2. Saca de 60 a 120 fotos con el lente normal (1x), siempre en la misma posición del teléfono, caminando pegado a los muros y mirando hacia el centro y hacia el muro del frente. Cada foto repite más de la mitad de la anterior. Termina donde empezaste. Que se vean el piso, el cielo y las esquinas. Un muro blanco y liso no da puntos: pega hojas con dibujos, o deja cosas a la vista.
3. Pásalas al Mac, a una carpeta solo con esas fotos, por ejemplo `~/pieza`. Tienen que ser JPEG o PNG, con nombres sin espacios ni tildes y que ordenados queden como se sacaron. Si son HEIC del iPhone:

   ```sh
   mkdir ~/pieza && sips -s format jpeg ~/fotos-heic/*.HEIC --out ~/pieza
   ```

4. Revisa que esté todo: `uv run python -m model_worker doctor`.
5. Arma la geometría:

   ```sh
   uv run python -m model_worker reconstruct ~/pieza ~/pieza.json
   ```

   Se corta solo a los 60 minutos o a los 4 GB de memoria. Creemos que tomará de 5 a 30 minutos en un M2 de 8 GB; nadie lo ha medido.
6. Compara. Cambia `m1` y `4000` por un muro que mediste y su medida en milímetros:

   ```sh
   python3 - ~/pieza.json m1 4000 <<'PY'
   import json, math, sys
   g = json.load(open(sys.argv[1]))
   at = {c["id"]: (c["x"], c["y"]) for c in g["corners"]}
   long = {w["id"]: math.dist(at[w["from"]], at[w["to"]]) for w in g["walls"]}
   mm = float(sys.argv[3]) / long[sys.argv[2]]
   for name, value in long.items():
       print(name, round(value * mm), "mm")
   if g["ceiling"]:
       print("cielo", round(g["ceiling"]["height"] * mm), "mm")
   for o in g["openings"]:
       print(o["id"], "en", o["wall"], round(o["width"] * mm), "x", round(o["height"] * mm), "mm")
   PY
   ```

   `m1` es el muro más largo y los demás siguen en el sentido del reloj, mirando desde arriba.
7. Anota cuánto se tardó, cuántas fotos calzaron, los avisos y la diferencia de cada medida.

Si falla, dice un código y una frase. Los más probables:

| Código | Qué hacer |
|---|---|
| `COLMAP_MISSING`, `COLMAP_WRONG_VERSION` | Correr `doctor` |
| `FEW_PHOTOS_PLACED`, `FEW_POINTS` | Más fotos, más pegadas entre sí, con más cosas a la vista |
| `FLOOR_NOT_SEEN` | Fotos que muestren el piso |
| `ROOM_NOT_CLOSED` | Faltó recorrer una parte de la pieza |
| `TOO_SLOW`, `OUT_OF_MEMORY` | Menos fotos, o subir `SCAN_MAX_MINUTES` o `SCAN_MEMORY_MB` |
| `HEIC_PHOTO` | Convertir las fotos con el comando del paso 3 |
| `MIRRORED_PHOTO` | Sacar esa foto: está guardada como en un espejo |
| `BAD_PHOTO_NAME`, `NOT_AN_IMAGE`, `PHOTO_TOO_BIG` | Sacar o convertir el archivo que nombra |

## Ajustes

El programa no sabe dónde corre: lo dicen estas variables de entorno.

| Variable | Valor normal | Qué es |
|---|---|---|
| `SCAN_POSES` | `pycolmap` | De dónde sale la posición de cada foto: `pycolmap` o `phone` |
| `SCAN_COLMAP_PYTHON` | `services/model-worker/.venv` si existe | El Python que tiene `pycolmap` |
| `SCAN_THREADS` | `2` | Hilos |
| `SCAN_MAX_MINUTES` | `60` | Tope de tiempo de COLMAP y del comando denso |
| `SCAN_MEMORY_MB` | `4096` | Tope de memoria |
| `SCAN_DENSE` | `none` | Paso denso: `none`, `command` o `modal` |
| `SCAN_DENSE_COMMAND` | | Programa local, con sus argumentos. Sin intérprete de comandos |
| `SCAN_AI` | `off` | `claude-cli` manda las fotos clave a Opus. Necesita `node`, `claude` con sesión y `SCULTA_BIN` |
| `SCAN_AI_MAX_MINUTES` | `20` | Tope de tiempo de ese paso |
| `SCAN_DENSE_MAX_MINUTES`, `SCAN_DENSE_MAX_USD` | | Topes de Modal por escaneo. Si falta uno, Modal queda apagado |

El paso denso solo corre cuando faltan superficies: un muro o el cielo casi sin puntos. Si falla, queda el resultado sin él.

**Posiciones del teléfono (`phone`).** Junto a las fotos va un `poses.json`:

```json
{
  "version": 1,
  "engine": "ARKit 6",
  "up": [0, 1, 0],
  "photos": [{ "file": "001.jpg", "focal_px": 1450, "rotation": [1, 0, 0, 0], "position": [0, 0, 0] }],
  "points": [{ "at": [0.5, 0.2, 2.1], "photos": [0] }]
}
```

`rotation` es [w, x, y, z] de la cámara (x derecha, y abajo, z hacia adelante) al mundo, y `photos` de cada punto son lugares de la lista. Por ahora solo sirve a mano: ninguna app lo escribe y el bucket no acepta ese archivo.

**Comando denso.** Recibe una carpeta con `cameras.json` y `photos/`, y la ruta de un `.npz` que tiene que dejar con `points`, `seen_by`, `rotations` y `positions` (ver `dense.py`).

## La cola

`uv run python -m model_worker serve` atiende los trabajos `scan.reconstruct`; `once`, uno solo. Necesita además `DATABASE_URL`, `SCAN_STORAGE_URL` (la dirección del proyecto de Supabase) y `SCAN_STORAGE_KEY` (su clave secreta). Van en el entorno, nunca en git. Si falta `pycolmap`, no parte.

- Las fotos se bajan de `levanta/<org>/<pieza>/<escaneo>-<foto>.jpg`. **`<foto>` tiene que ordenar como se sacaron** (`001`, `002`…): cada foto se compara con las 10 siguientes, y las últimas con las primeras.
- Un error que las mismas fotos repetirían cierra el escaneo con su código. Uno pasajero vuelve a la cola. Si se corta la bajada de una foto, antes espera y prueba de nuevo, hasta 102 segundos.
- Las fotos pasan por una carpeta temporal propia (`arquiagent-model-worker`), que se borra al terminar y también si se detiene el programa con `SIGTERM`. Si lo matan de golpe, la próxima vez que parte borra lo que quedó y detiene lo que seguía corriendo.
- Probado con PostgreSQL local y la migración de los escaneos. La parte de Storage solo se probó contra una imitación.

## Modal, si algún día hace falta

Está escrito en `deploy/modal_dense.py`. **Nunca se ha corrido, ni construido su imagen, ni desplegado.** Usarlo saca las fotos del Mac y pide una cuenta con tarjeta. Antes de encenderlo, una persona:

1. Crea la cuenta y pone un tope mensual en la página *Usage & Billing* de Modal. Es el único tope que Modal hace cumplir en dinero: `SCAN_DENSE_MAX_USD` se convierte en segundos con el precio visto el 2026-12-22 (L4, 4 núcleos y 16 GB: USD 0,000294 por segundo).
2. Instala `modal` 1.7.0 (Apache-2.0) en el Python del worker y entra con `modal setup`.
3. Despliega con `SCAN_DENSE_MAX_MINUTES=5 uv run modal deploy services/model-worker/deploy/modal_dense.py`. Sin tope, no se despliega.
4. Enciende `SCAN_DENSE=modal` con sus dos topes.

El gasto queda en el registro del programa, no en la base: falta conectarlo al registro de costos antes de usarlo en serio.

## Lo que hay que saber del resultado

- **Puede equivocarse, y casi siempre lo dice.** Un muro sin puntos, un cielo que no se vio o un contorno que no cierra salen como aviso, y una esquina que no se vio lleva `seen: false`. `ROOM_DOUBTFUL` avisa que al contorno le puede faltar, sobrar o repetirse una parte: hay que compararlo con la pieza.
- Medido el 2026-12-22 con 224 piezas **inventadas** que no se usaron para ajustar el programa (semillas 1000 a 1006). Equivocada es la que tiene el contorno desviado más de 3 % del muro más largo:

  | | Piezas | Equivocadas sin aviso | Equivocadas con aviso | Buenas con aviso |
  |---|---|---|---|---|
  | Sin espejo | 168 | 0 | 9 | 39 de 159 |
  | Con espejo | 56 | 0 | 4 | 49 de 52 |

  Cero no es nunca: entre las 448 que se usaron para ajustarlo hubo una (una L con ventana y muebles, a la que le faltó un brazo). Con esta cantidad de piezas, la verdad puede llegar a cerca de 2 % sin espejo y 5 % con espejo. Con fotos reales no se ha medido.
- **Los espejos engañan.** Muestran una segunda pieza detrás del muro. Lo que se ve en ellos se descuenta y sale el aviso, pero el espejo puede figurar como ventana. Si se puede, tápalo con una sábana o un papel antes de sacar las fotos.
- **Fotos de cabeza.** Se usa la posición que el teléfono anota en la foto (EXIF). Si no la trae, se supone que está derecha y se confirma con la altura del teléfono, los muebles y las puertas; si no se puede confirmar, avisa. Eso pasa a veces en una pieza vacía y de cielo alto. En 96 piezas inventadas con las fotos de cabeza y sin EXIF, ninguna salió sin aviso.
- Un mueble de piso a cielo se confunde con un muro.
- `sigma` mide qué tan disperso está lo que se vio. No incluye que las fotos se vayan corriendo a lo largo del recorrido.
- Las fotos sin EXIF parten con un lente supuesto de 25 mm, el de un teléfono en 1x. COLMAP lo corrige; con otro lente puede costarle más.

## Reconocer los equipos con IA

**Apagado.** Con `SCAN_AI=claude-cli`, después de guardar la forma, las fotos clave (12 como máximo) se le mandan a Opus con la suscripción de Claude Code. Mandar fotos de clientes a la IA lo decide Amaru.

- Corre `packages/scan-model/scripts/recognise.ts` en una carpeta aparte. Ese programa no recibe la base ni el almacenamiento.
- Todavía no hay tamaño, así que se le dice uno supuesto (cielo de 2,40 m, o puerta de 2 m). Queda anotado y `scale-engine` lo reemplaza por el real.
- Si falla o se corta, el escaneo queda listo igual, sin nombres. La respuesta se guarda una vez y no se vuelve a pagar.
- Cada llamada deja una fila en `cost_ledger`.
- El GLB que se arma al reconocer no se guarda: tiene el tamaño supuesto.

## Pruebas

```sh
uv run pytest -q services/model-worker
```

La medición de más arriba va aparte, porque toma cerca de un minuto y medio (primera semilla, cuántas, procesos). `--upside-down` pone las fotos de cabeza:

```sh
uv run python services/model-worker/tests/many_rooms.py 1000 7 6
```

Las cuatro pruebas con base de datos se saltan si no está `ARQUIAGENT_TEST_DATABASE_URL`, que apunta a un PostgreSQL 17 de prueba.
