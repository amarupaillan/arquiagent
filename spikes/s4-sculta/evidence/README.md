# evidence

`strict-run.txt`: salida de la corrida `sculta eval --strict` sobre la escena generada desde `plan.json`. Incluye versión de la CLI, commit fijado, comando, `ok`, número de partes y, por parte, `watertight`, `non_manifold_edges` y volumen en mm³. No tiene timestamps ni tiempos.

Se regenera con `PYTHONPATH=src uv run python -m s4_sculta`. `tests/test_evidence.py` comprueba que coincide con una corrida nueva.

Ver `../README.md`.
