# Spike S1 (W06): CADCraft sin interfaz

Prueba desechable. Informe en `INFORME.md`. Tarea en `docs/ROADMAP.md` (S1) y `raven/BRIEFS.md` (W06).

Esto **no** es el resultado de W04 ni está integrado con Sculta. La planta de prueba se
construye desde la lista de elementos de la especificación de W04 en `raven/BRIEFS.md`.

## Qué hay

| Archivo | Qué hace |
|---|---|
| `cadcraft_mcp.py` | Cliente MCP mínimo por stdio para `cadcraft-cli mcp` (sin dependencias). |
| `plant_w04_spec.py` | Pasos JSON para CADCraft y entidades esperadas (capas de D17, mm). |
| `run_spike.py` | Verifica el binario (sha256), dibuja, guarda DXF/DWG/PDF, relee con ezdxf y compara. |
| `compare.py` | Comparación por entidad (tipo, capa, vértices, texto, medida, bloque, atributos, XDATA, `$INSUNITS`). |
| `inspect_public.py` | Descarga dos DXF públicos (MIT) con curl, los lee con ezdxf (`python -I`) e importa con CADCraft. |
| `tests/` | `not spike`: sin CADCraft ni red. `spike`: requieren el binario y la caché; se omiten con mensaje. |

## Cómo se ejecuta

```sh
cd spikes/s1-cadcraft
uv sync
export CADCRAFT_CLI=<ruta>/cadcraft-cli    # binario v0.21.0 verificado (sha256 en run_spike.py)
uv run pytest -m "not spike"               # sin binario ni red
uv run pytest -m spike                     # requiere CADCRAFT_CLI y la caché
uv run python run_spike.py --out out/run-N # directorio nuevo o vacío
uv run python -I inspect_public.py --cache-dir .cache/public-dxf-20261209 --out out/public
uv run ruff check . && uv run mypy
```

`out/` y `.cache/` están en `.gitignore`. El binario de CADCraft no va al repo.
