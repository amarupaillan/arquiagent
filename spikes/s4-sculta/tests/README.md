# tests

Tests `pytest` del spike S4. Se ejecutan con `SCULTA_BIN=<ruta a sculta> uv run pytest` dentro de `spikes/s4-sculta`.

15 de los 39 tests necesitan la CLI real: 11 de `test_glb.py`, 1 de `test_evidence.py`, 1 de `test_threejs.py` y 2 de `test_limits_probe.py`. Los demás no la necesitan. Ver la tabla en `../README.md`.

- `conftest.py`: construye la escena una vez por sesión con la CLI real. Si falla, los tests dependientes fallan.
- `test_plan.py`: una prueba por regla de validación del plan.
- `test_pipe.py`: reglas del generador (una parte por entidad, un corte por vano, nombres = `stable_id`, determinismo).
- `test_glb.py`: GLB hermético, nombres, bboxes, volúmenes, vanos, cielo, metros y posición de vanos contra `plan.json`.
- `test_strict_cli.py`: binarios falsos que registran argv; verifican `eval --strict` y los fallos de `--version`, `eval` y binario ausente.
- `test_evidence.py`: `evidence/strict-run.txt` debe coincidir con el argv y la salida de una corrida nueva.
- `test_limits_probe.py`: losa inclinada y loft pasan `--strict`; el loft registra el volumen medido y las esquinas ausentes de la malla (comportamiento observado, causa no verificada).
- `test_threejs.py`: `GLTFLoader` de three.js parsea el GLB en Node (requiere `viewer/node_modules`).
