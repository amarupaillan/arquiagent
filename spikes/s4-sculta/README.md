# Spike S4 · Maqueta 3D con Sculta

Pregunta (ROADMAP S4): ¿Sculta genera una cocina (muros con vanos, cielo, cenefa, 4 equipos a escala) desde JSON, con GLB hermético, dimensiones exactas, y abre en three.js y en Blender?

Spike desechable. No es código de producción. Sculta es GPL-3.0 y se usa solo como proceso separado (CLI); nunca se enlaza en nuestro código.

## Qué hay aquí

| Ruta | Contenido |
|---|---|
| `plan.json` | Planta de prueba en mm: 4 muros (recinto 4800 × 3600), puerta y ventana, cielo a 2650, 1 cenefa, 4 equipos. |
| `src/s4_sculta/` | Validación del plan, generador Sculta-Pipe, runner de la CLI, lector de GLB, comparador de vanos, evidencia. |
| `tests/` | 39 tests de `pytest`. Ver "Estado de cada test". |
| `evidence/strict-run.txt` | Evidencia versionada de la corrida `--strict` (sin timestamps). Un test verifica que coincide con una corrida nueva. |
| `out/` | Salida generada: `scene.glb`, `preview.png`, `scene.sculta`. `report.json` no se versiona (`.gitignore` local). |
| `viewer/` | Página three.js 0.187.0 que carga `../out/scene.glb`, y `check-load.mjs`. |

## Versiones usadas

| Pieza | Versión exacta |
|---|---|
| Sculta | commit `739a894047181249f900253cc953dec98a517fd4`, crate `sculta-cli` 0.4.6, GPL-3.0-or-later |
| Rust / cargo | 1.100.1 (Homebrew) |
| three.js | 0.187.0 (`viewer/package.json`, lockfile `viewer/pnpm-lock.yaml`) |
| pnpm | 12.29.0 (vía `corepack pnpm@12.29.0`) |
| Python / uv | 3.12.13 / 0.13.14 (raíz), pytest 9.2.0 |
| Blender | **no instalado, no verificado** |

Detalle y fechas en `versions.lock.md` (raíz del repo).

## Cómo correrlo

1. Compilar la CLI desde el commit fijado (una vez, fuera del repo):

   ```bash
   cargo install --locked --git https://github.com/wrong-nebula/sculta \
     --rev 739a894047181249f900253cc953dec98a517fd4 sculta-cli --root /ruta/a/sculta-bin
   export SCULTA_BIN=/ruta/a/sculta-bin/bin/sculta
   ```

2. Generar la escena y regenerar `evidence/strict-run.txt` (desde `spikes/s4-sculta`):

   ```bash
   PYTHONPATH=src uv run python -m s4_sculta
   ```

3. Tests. 15 de los 39 necesitan la CLI real (ver tabla). La CLI se toma de `SCULTA_BIN` o, si no está, del `PATH` como `sculta`. Sin un binario válido esos tests fallan; no se saltan.

   ```bash
   SCULTA_BIN=/ruta/a/sculta-bin/bin/sculta uv run pytest -q
   ```

4. Visor three.js (carga headless en Node; el visor en navegador se sirve con `python3 -m http.server` y no está versionado como prueba):

   ```bash
   cd viewer && corepack pnpm@12.29.0 install --ignore-workspace && node check-load.mjs ../out/scene.glb
   ```

   El checkbox del visor oculta `ceiling_01` por su nombre estable.

## Estado de cada test

Total: 39 tests, todos pasan con `SCULTA_BIN` apuntando a la CLI 0.4.6 del commit fijado.

| Archivo | Tests | ¿Necesita la CLI real? | Qué comprueba |
|---|---|---|---|
| `test_plan.py` | 12 | No | Una prueba por regla de validación de `plan.json`. |
| `test_pipe.py` | 6 | No | Una parte por entidad, un corte por vano, nombres = `stable_id`, determinismo. |
| `test_strict_cli.py` | 5 | No (usa binarios falsos) | La invocación contiene `eval --strict`; falla con exit 1 o 3 en `eval`; falla en `--version`; falla si no hay binario. |
| `test_glb.py` | 11 | **Sí** | GLB hermético, nombres de nodo, bboxes ≤ 1 mm, volúmenes, vanos restados, cielo a 2650, unidades en metros, **posición de las 16 esquinas de vano contra `plan.json`**, y un test de mutación (ventana en 1900 mm → fallan sus 8 esquinas). |
| `test_evidence.py` | 2 | 1 de 2 | `test_evidence_file_matches_fresh_strict_run` (**Sí**): `evidence/strict-run.txt` coincide con el argv y la salida de una corrida nueva. `test_evidence_lists_eleven_watertight_parts` lee solo el archivo. |
| `test_threejs.py` | 1 | **Sí** | `GLTFLoader.parse` en Node carga el GLB (requiere `viewer/node_modules`). |
| `test_limits_probe.py` | 2 | **Sí** | Losa inclinada con `rot(0, 10, 0)`: `--strict` OK y bbox según la fórmula. Loft entre dos rectángulos: `--strict` OK, volumen medido y 4 esquinas de rectángulo ausentes de la malla. Ambos verifican que el argv contiene `eval --strict`. |

## Cómo se modela

- Unidades: mm en el plan y en el script (`units("mm")`, `--unit mm`). Pivote `--pivot origin`.
- Muro: caja de largo = eje + espesor (cierra las esquinas; los muros se solapan en la esquina), centrada en el punto medio del eje y rotada al ángulo del eje.
- Vano: resta booleana (`cut`) en el sistema local del muro. La caja de corte mide 3 × espesor de profundidad, su tope es el dintel exacto y su base es el antepecho. Si el antepecho es 0, la base baja 100 mm bajo el piso para evitar una cara coplanar.
- Piso: losa de z −100 a 0 sobre el recinto. Cielo: losa de z 2650 a 2700 sobre el recinto. Cenefa: `extrude2d` de z 2350 a 2650 (caída 300, profundidad 400).
- Equipos: caja `w × d × h` con rotación en planta alrededor de su centro.
- Nombres: cada parte se llama como su `stable_id` y el GLB la guarda como nombre de nodo.
- Ejes: Sculta es Z-up. glTF es Y-up y en metros. Conversión verificada contra el export: Sculta `(x, y, z)` → glTF `(x, z, −y)` en metros. El lector del test invierte esa conversión y aplica el TRS de cada nodo.

## Resultados

- `sculta eval --strict --scene`: exit 0, `ok: true`, 11 partes, todas con `watertight: true` y `non_manifold_edges: 0`, sin advertencias. Detalle por parte en `evidence/strict-run.txt`.
- Bounding boxes contra el plan: comparados con tolerancia de 1 mm (`test_glb.py`).
- Volúmenes contra el plan: tolerancia relativa de 1e-5 (`test_glb.py`). `wall_01` = 4950·150·2650 − 900·150·2100 = 1 684 125 000 mm³; `wall_02` = 3750·150·2650 − 1200·150·1200 = 1 274 625 000 mm³.
- Posición de vanos: las 16 esquinas esperadas (2 vanos × 2 posiciones a lo largo × 2 caras × 2 alturas) aparecen como vértices del GLB a ≤ 1 mm. Si la ventana se mueve a offset 1900, fallan sus 8 esquinas y ninguna de la puerta.
- GLB: un solo buffer embebido, cero URIs, nombres de nodo = `stable_id`.
- three.js: `GLTFLoader.parse` en Node carga 11 meshes (`test_threejs.py`).

## Informe de límites

1. **Techos inclinados.** Probado con `--strict` OK (`test_limits_probe.py`): una losa inclinada con `rot(0, 10, 0)` (techo a un agua; bbox z según la rotación alrededor del origen).
   Un loft entre dos rectángulos (z 2650 → 3650) también pasa `--strict`, pero la malla no es un tronco de rectángulos. El GLB tiene 16 vértices únicos y faltan 4 de las 8 esquinas de los rectángulos: (4800, 0) y (0, 3600) en el anillo inferior, (3600, 900) y (1200, 2700) en el superior. El volumen medido es 9 555 000 000 mm³, que es el de un prismatoide entre dos anillos muestreados. Causa no verificada (hipótesis: remuestreo del perímetro con `segs=8`). El test documenta el comportamiento de la malla, no lo explica.
   No probado: cierre a cumbrera (sección degenerada), dos faldones que se encuentren, y booleanos de vanos sobre planos inclinados. El plan del spike no tiene techo.
2. **Booleanos de vanos.** `--strict` pasa con los dos vanos. El volumen resultante coincide con el analítico dentro de la tolerancia del test. Caveats: la caja de corte debe sobresalir del muro en espesor y no puede coincidir con caras; por eso la puerta baja 100 mm bajo cero. El caso de caras coplanares no se probó de forma aislada. Los muros no se unen entre sí: son partes separadas que se solapan en las esquinas.
   Un error real encontrado y corregido: el cutter bajaba 100 mm bajo el antepecho de la ventana, y el volumen del muro salía menor que el analítico. Lo cubre el test de volumen.
3. **Nombres de partes.** Se preservan como nombre de NODO en el GLB, y three.js los expone en `obj.name`. Los meshes no tienen nombre. Sculta reutiliza un mesh cuando la forma base coincide: cajas de tamaños distintos (`equip_01`, `equip_02`, `wall_03`, …) comparten el mesh 1 y cada nodo lleva su propio TRS, con escala no uniforme. Cualquier consumidor (Blender incluido) debe aplicar la transformación del nodo; el test de bboxes lo hace.
4. **Escala del GLB.** `units("mm")` hace que el GLB quede en metros (`sculta_unit: mm` queda en `asset.extras`). Una lectura ingenua del GLB sale 1000 veces menor.
5. **Materiales.** El GLB sale sin materiales (`materials: 0`). No se probó `mat()`.
6. **Cielo y vista cenital.** La losa de cielo (50 mm sobre 2650) tapa los equipos en la vista cenital y en la isométrica del PNG. El visor la puede ocultar por nombre; el clic en el checkbox no está probado.
7. **Validación de holguras no implementada.** El A9 pide que ningún equipo atraviese un muro. Sculta ofrece `clearance(a, b)` y no lo usé: queda pendiente.
8. **Commit fijado.** El tag `v0.4.6` todavía usa el nombre Forma (`forma-cli`, binario `forma`). El renombre a Sculta ocurrió después (commit `739a894`, 119 commits más tarde). Fijé el commit, no el tag, porque el SKILL.md y el README corresponden al nombre Sculta.
9. **CI.** `.github/workflows/ci.yml` no corre `pytest` ni `mypy` sobre este spike: `pytest` tiene `testpaths = ["services"]` y `mypy` tiene `files = ["services"]`. El job Python sí ejecuta `ruff check .` desde la raíz, así que el lint de `spikes/` sí lo revisa el CI. Los tests del spike hay que correrlos a mano con `SCULTA_BIN`.

## No verificado

- **Blender.** No está instalado. No lo instalé por cuenta propia (regla del spike). Versión candidata a fijar en W05: Blender 5.3.1 (cask de Homebrew consultada el 2026-12-09). Comando previsto, sin ejecutar:
  `blender -b --python-expr "import bpy; bpy.ops.import_scene.gltf(filepath='out/scene.glb')"` y comparar las dimensiones de los objetos con `plan.json`.
- **Gable real** (dos faldones que se encuentran en cumbrera) y vanos sobre planos inclinados: sin prueba.
- **Interacción en el navegador** (clic en el checkbox, selección de partes). No hay captura ni prueba versionada de render en navegador.
