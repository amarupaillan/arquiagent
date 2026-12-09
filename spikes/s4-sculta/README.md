# Spike S4 · Maqueta 3D con Sculta

Pregunta (ROADMAP S4): ¿Sculta genera una cocina (muros con vanos, cielo, cenefa, 4 equipos a escala) desde JSON, con GLB hermético, dimensiones exactas, y abre en three.js y en Blender?

Spike desechable. No es código de producción. Sculta es GPL-3.0 y se usa solo como proceso separado (CLI); nunca se enlaza en nuestro código.

## Qué hay aquí

| Ruta | Contenido |
|---|---|
| `plan.json` | Planta de prueba en mm: 4 muros (recinto 4800 × 3600), puerta y ventana, cielo a 2650, 1 cenefa, 4 equipos. |
| `src/s4_sculta/` | Validación del plan, generador Sculta-Pipe, runner de la CLI, lector de GLB. |
| `tests/` | 31 tests de `pytest`. |
| `out/` | Salida generada: `scene.glb`, `preview.png`, `scene.sculta`. `report.json` no se versiona (contiene tiempos). |
| `viewer/` | Página three.js 0.187.0 que carga `../out/scene.glb`. |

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

2. Generar la escena (desde `spikes/s4-sculta`):

   ```bash
   PYTHONPATH=src uv run python -m s4_sculta
   ```

3. Tests. Construyen la escena con la CLI real; si `--strict` falla o la CLI no existe, los tests fallan (no se saltan):

   ```bash
   uv run pytest
   ```

4. Visor three.js:

   ```bash
   cd viewer && corepack pnpm@12.29.0 install --ignore-workspace && node check-load.mjs ../out/scene.glb
   cd .. && python3 -m http.server 8000   # luego abrir http://localhost:8000/viewer/
   ```

   El checkbox del panel oculta `ceiling_01` por su nombre estable.

## Cómo se modela

- Unidades: mm en el plan y en el script (`units("mm")`, `--unit mm`). Pivote `--pivot origin`.
- Muro: caja de largo = eje + espesor (cierra las esquinas; los muros se solapan en la esquina), centrada en el punto medio del eje y rotada al ángulo del eje.
- Vano: resta booleana (`cut`) en el sistema local del muro. La caja de corte mide 3 × espesor de profundidad, su tope es el dintel exacto y su base es el antepecho. Si el antepecho es 0, la base baja 100 mm bajo el piso para evitar una cara coplanar.
- Piso: losa de z −100 a 0 sobre el recinto. Cielo: losa de z 2650 a 2700 sobre el recinto. Cenefa: `extrude2d` de z 2350 a 2650 (caída 300, profundidad 400).
- Equipos: caja `w × d × h` con rotación en planta alrededor de su centro.
- Nombres: cada parte se llama como su `stable_id` y el GLB la guarda como nombre de nodo.
- Ejes: Sculta es Z-up. glTF es Y-up y en metros. Conversión verificada contra el export: Sculta `(x, y, z)` → glTF `(x, z, −y)` en metros. El lector del test invierte esa conversión.

## Resultados

- `sculta eval --strict --scene`: exit 0, `ok: true`, 11 partes, todas con `watertight: true` y `non_manifold_edges: 0`, sin advertencias.
- Tiempo: CLI 4 a 8 ms por escena. Generación + CLI, medido con `time.perf_counter`: ~0.02 s. Compilar la CLI: 1 min 18 s.
- Bounding boxes contra el plan: peor diferencia 0.0004 mm (tolerancia 1 mm).
- Volúmenes contra el plan: peor diferencia relativa 1e-6 (tolerancia 1e-5). Incluye las dos paredes con vano: `wall_01` = 4950·150·2650 − 900·150·2100 = 1 684 125 000 mm³.
- GLB: un solo buffer embebido, cero URIs, nombres de nodo = `stable_id`.
- three.js: `GLTFLoader.parse` en Node carga 11 meshes. En Chrome headless (versión 158, sin instalar nada) la página llega a `data-status="loaded:11"` y la captura muestra los dos vanos.
- Pytest: 31 tests, todos pasan (`0.5 s` más la generación).

## Informe de límites

1. **Techos inclinados.** Probado, con `--strict` OK: una losa inclinada con `rot(0, 10, 0)` (techo a un agua) y un tronco de pirámide con `loft` entre dos rectángulos (2650 → 3650 mm de alto). No probado: cierre a cumbrera (sección degenerada), dos faldones que se encuentren, y booleanos de vanos sobre planos inclinados. El generador del spike solo emite cajas verticales; no hay techo en el plan.
2. **Booleanos de vanos.** `--strict` pasa con los dos vanos. El volumen resultante coincide con el analítico a 1e-6. Caveats: la caja de corte debe sobresalir del muro en espesor y no puede coincidir con caras; por eso la puerta baja 100 mm bajo cero. El caso de caras coplanares no se probó de forma aislada. Los muros no se unen entre sí: son partes separadas que se solapan en las esquinas.
3. **Nombres de partes.** Se preservan como nombre de nodo en el GLB, y three.js los expone en `obj.name`. Los meshes no tienen nombre. Sculta reutiliza un mesh cuando la forma base coincide: cajas de tamaños distintos (`equip_01`, `equip_02`, `wall_03`, …) comparten el mesh 1 y cada nodo lleva su propio TRS, con escala no uniforme. Cualquier consumidor (Blender incluido) debe aplicar la transformación del nodo; el test de bboxes lo hace.
4. **Escala del GLB.** `units("mm")` hace que el GLB quede en metros (`sculta_unit: mm` queda en `asset.extras`). Una lectura ingenua del GLB sale 1000 veces menor.
5. **Materiales.** El GLB sale sin materiales (`materials: 0`). No se probó `mat()`.
6. **Cielo y vista cenital.** La losa de cielo (50 mm sobre 2650) tapa los equipos en la vista cenital y en la isométrica del PNG. El visor la puede ocultar por nombre (verificado en el código; no se probó el clic interactivo).
7. **Validación de holguras no implementada.** El A9 pide que ningún equipo atraviese un muro. Sculta ofrece `clearance(a, b)` y no lo usé: queda pendiente.
8. **Commit fijado.** El tag `v0.4.6` todavía usa el nombre Forma (`forma-cli`, binario `forma`). El renombre a Sculta ocurrió después (commit `739a894`, 119 commits más tarde). Fijé el commit, no el tag, porque el SKILL.md y el README corresponden al nombre Sculta.
9. **CI.** `.github/workflows/ci.yml` no cubre este spike: `pytest` corre con `testpaths = ["services"]`, `mypy` con `files = ["services"]` y Prettier ignora `spikes/`. Los tests del spike hay que correrlos a mano (`uv run pytest` dentro de `spikes/s4-sculta`).

## No verificado

- **Blender.** No está instalado. No lo instalé por cuenta propia (regla del spike). Versión candidata a fijar en W05: Blender 5.3.1 (cask de Homebrew consultada el 2026-12-09). Comando previsto, sin ejecutar:
  `blender -b --python-expr "import bpy; bpy.ops.import_scene.gltf(filepath='out/scene.glb')"` y comparar las dimensiones de los objetos con `plan.json`.
- **Interacción en el navegador** (clic en el checkbox, selección de partes). Solo se verificó la carga y el render.
