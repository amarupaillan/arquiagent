# src

Código Python del spike S4 (paquete `s4_sculta`, sin dependencias externas).

- `plan.py`: modelo del plan, validación (una regla por error) y valores esperados (bboxes y volúmenes) calculados desde el plan.
- `pipe.py`: generador determinista plan → Sculta-Pipe. Sin IA.
- `build.py`: ejecuta la CLI `sculta` como proceso separado con `--strict`. Falla con `SculptaError` si algo no cuadra.
- `glb.py`: lector de GLB mínimo para los tests (cabecera, chunks, TRS de nodos, volumen).
- `openings.py`: posiciones esperadas de las esquinas de cada vano y comparación contra los vértices del GLB.
- `evidence.py`: texto determinista de la corrida strict (sin timestamps).
- `__main__.py`: punto de entrada `python -m s4_sculta`.

Ver `../README.md`.
