# tests

Tests `pytest` del spike S4. Se ejecutan con `SCULTA_BIN=<ruta a sculta> uv run pytest` dentro de `spikes/s4-sculta`.

16 de los 39 tests necesitan la CLI real (`test_glb.py`, `test_evidence.py`, `test_threejs.py` y `test_limits_probe.py`). Los demás no la necesitan. Ver la tabla en `../README.md`.

- `conftest.py`: construye la escena una vez por sesión con la CLI real. Si falla, los tests dependientes fallan.
- `test_plan.py`: una prueba por regla de validación del plan.
- `test_pipe.py`: reglas del generador (una parte por entidad, un corte por vano, nombres = `stable_id`, determinismo).
- `test_glb.py`: GLB hermético, nombres, bboxes, volúmenes, vanos, cielo, metros y posición de vanos contra `plan.json`.
- `test_strict_cli.py`: binarios falsos que registran argv; verifican `eval --strict` y los fallos de `--version`, `eval` y binario ausente.
- `test_evidence.py`: `evidence/strict-run.txt` debe coincidir con una corrida nueva.
- `test_limits_probe.py`: losa inclinada y loft pasan `--strict`.
- `test_threejs.py`: `GLTFLoader` de three.js parsea el GLB en Node (requiere `viewer/node_modules`).
