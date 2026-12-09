# tests

Tests `pytest` del spike S4. Se ejecutan con `uv run pytest` dentro de `spikes/s4-sculta`.

- `conftest.py`: construye la escena una vez por sesión con la CLI real. Si falla, los tests fallan.
- `test_plan.py`: una prueba por regla de validación del plan.
- `test_pipe.py`: reglas del generador (una parte por entidad, un corte por vano, nombres = `stable_id`, determinismo).
- `test_glb.py`: GLB hermético, nombres de nodo, bboxes dentro de 1 mm, volúmenes, vanos restados, cielo a 2650 y unidades en metros.
- `test_strict_cli.py`: la falla de la CLI o de `--strict` debe elevarse como error.
- `test_threejs.py`: `GLTFLoader` de three.js parsea el GLB en Node (requiere `viewer/node_modules`).
