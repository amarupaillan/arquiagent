# Traspaso: rama `importar-pdf-cad`

Escrito el 2026-12-23 para seguir en otra máquina. Sin merge a `main` y sin PR hasta que el dueño diga.

## Objetivo

Que un plano exportado de CAD entre por "Nuevo plano" con sus medidas reales, con vista previa y escala confirmada antes de crearlo. Hoy la app lo lee como si fuera la foto de un croquis.

## Lo que pidió Amaru (citas)

- "si parto de un plano ya con muchas cosas en formato PDF no funciona…" · "Sí, vienen exportados de CAD."
- 22-12, 23:09: "puedes hacer que eso termine pronto". Orden: PDF vectorial primero, DXF después; lo que no alcance se anota como pendiente.
- 22-12, 23:49: "también tienen que aceptar los planos en DWF. Y en todos los formatos posibles... En PDF ahora mi papá va a pasar los planos complejos con los que está trabajando... necesitamos que acepte todos los formatos que existan en realidad para no perder fricción en eso. Y que si definitivamente no puede aceptar uno, que los convierta... tener eso completamente listo."
- Reglas: trabajar solo en esta rama; dependencias npm y pip dentro del repo sí, cosas del sistema (brew) solo preguntando; sin servicios de pago ni cuentas nuevas sin preguntar; no aplicar migraciones ni tocar la base real; revisión independiente antes de terminar; el reporte final abre con dos líneas (qué funciona, qué falta de Amaru).

## Hecho

- **Lector** (`services/cad-worker/src/cad_worker/plan_import/`, contrato en su `CONTRATO.md`): PDF vectorial y DXF → escala, muros, puertas, ventanas, equipos, pilares y nombres.
- **Muestras** (`services/cad-worker/tests/cad_samples/`): 9 planos inventados con su verdad, en PDF y DXF. En las 7 legibles salen todos los muros y vanos con el tamaño correcto: hasta 2,1 mm de diferencia en PDF y 0 en DXF. No prueban precisión con planos de verdad.
- **Pantalla** (`apps/web/components/plan/import/`, `lib/imports/`, `app/api/planos/importar/`): vista previa, elección de página, escala, corrección y creación como propuesta. Escrita, en pruebas.
- **Instalación en Mac con Intel**: `cryptography` 48.0.1 solo para esa plataforma.
- Documentos: D59, `PRODUCTO.md`, `LEARNINGS.md`, `versions.lock.md` y el README de `cad-worker`.

## Cómo probar

```sh
pnpm install --frozen-lockfile && uv sync --all-packages
uv run pytest services/cad-worker/tests/test_plan_import.py services/cad-worker/tests/cad_samples
uv run ruff check services/cad-worker && uv run ruff format --check services/cad-worker
cd services/cad-worker && uv run mypy src
cd apps/web && pnpm typecheck && pnpm lint && pnpm test
```

La app se prueba en modo demostración (`ARQUIAGENT_DEMO=1`) si no hay `apps/web/.env.local`.

## Estado de las pruebas

Última corrida de `test_plan_import.py`: 32 pasan y 2 fallan.

1. `test_only_a_part_of_the_sheet_can_be_read`: leer un pedazo vacío responde `needs_scale` y no `empty`.
2. `test_the_command_reads_and_rejects`: el comando `python -I -m cad_worker.plan_import` se cortó a los 110 s, varias veces. La misma lectura dentro de Python demora menos de 1 s. Después se probó el mismo proceso hijo sin límites ni protección y también quedó detenido, junto con `ls` y `sed`: apunta al disco del iMac y no al código. **Falta verlo pasar** en otra máquina.

No se ha visto un `mypy` limpio de esta parte, ni la suite completa de la web. Quedan 3 líneas largas para `ruff`. No se ha probado la pantalla en el navegador ni se ha hecho la revisión independiente.

## Falta

1. Cerrar los dos fallos, los controles de estilo y tipos, y la prueba de punta a punta.
2. Entrada única con todos los formatos, con una tabla de cuáles se leen, cuáles se convierten y cuáles no:
   - **DWG** → DXF con `ezdwg` 0.24.0 (PyPI, MIT, trae rueda para Mac Intel, ARM y Linux). Alternativa: `@mlightcad/libredwg-web` (GPL-3.0, solo como proceso aparte).
   - **DWF** → PDF con `dwgpdf` 1.0.5 (npm, MIT, WebAssembly). `dwf-viewer` y `@rodeo.build/dwf` leen DWF, pero son AGPL-3.0: no usar.
   - **DWFx** es un zip XPS con los trazos en XML: leerlo directo. **SVG**: `svgelements` 1.9.6 (MIT).
   - **JPG, PNG, HEIC, TIFF** siguen por el camino de la foto; HEIC y TIFF hay que convertirlos (`pillow-heif`, BSD-3-Clause).
   - **IFC, SKP, RVT**: reconocerlos y explicar cómo exportar a PDF o DXF.
   - Estos paquetes solo se miraron en sus registros: ninguno está instalado ni probado, y todos son nuevos o chicos.
3. Revisión independiente y corregir lo que encuentre.
4. Lector: equipos de más de 5 m (una campana), sillas alrededor de una mesa, muros curvos y textos convertidos en líneas.
5. De Amaru: 2 o 3 PDF reales de su papá.

## Decisiones

- **D59**: sale de la pausa de D50 porque el dueño lo pidió. La IA no mira el dibujo. Manda la escala de las cotas sobre la impresa en la lámina. D59 deja fuera DWG: cambia con el pedido de las 23:49.
- La propuesta se guarda con origen `sketch`, el único que la base acepta de una persona; así no hace falta una migración.
- `pdf_import` (W31) no se modifica; se reutiliza su subproceso acotado.
