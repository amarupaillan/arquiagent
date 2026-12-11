# out

Salida generada por `python -m s4_sculta` y por los tests. Se regenera en cada corrida.

- `scene.glb`: escena hermética en metros (glTF Y-up), 11 nodos con nombres = `stable_id`.
- `preview.png`: vistas F, R, T e ISO (512 px), exportadas por Sculta.
- `scene.sculta`: script Sculta-Pipe generado desde `plan.json`.
- `report.json`: reporte `--json` de Sculta. No se versiona (contiene tiempos de ejecución).

Ver `../README.md`.
