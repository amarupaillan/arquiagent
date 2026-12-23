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

- **Lector** (`services/cad-worker/src/cad_worker/plan_import/`, contrato en su `CONTRATO.md`): PDF vectorial, DXF, DWG, DWFx y SVG → escala, muros, puertas, ventanas, equipos, pilares y nombres.
- **Muestras** (`services/cad-worker/tests/cad_samples/`): 9 planos inventados con su verdad, en PDF y DXF. En las 7 legibles salen todos los muros y vanos con el tamaño correcto: hasta 2,1 mm de diferencia en PDF y 0 en DXF. No prueban precisión con planos de verdad.
- **Pantalla** (`apps/web/components/plan/import/`, `lib/imports/`, `app/api/planos/importar/`): vista previa, elección de página, escala, corrección y creación como propuesta.
- **Instalación en Mac con Intel**: `cryptography` 48.0.1 solo para esa plataforma.
- Documentos: D59, `PRODUCTO.md`, `LEARNINGS.md`, `versions.lock.md` y el README de `cad-worker`.

## Cómo probar

```sh
pnpm install --frozen-lockfile && uv sync --all-packages
uv run pytest services/cad-worker/tests/test_plan_import.py services/cad-worker/tests/cad_samples
uv run ruff check services/cad-worker && uv run ruff format --check services/cad-worker
uv run mypy
cd apps/web && pnpm typecheck && pnpm lint && pnpm test
```

La app se prueba en modo demostración (`ARQUIAGENT_DEMO=1`) si no hay `apps/web/.env.local`.

## Estado (2026-12-23, en la nube)

- Los dos fallos que quedaban están cerrados. El comando que se colgaba en el iMac pasa aquí: era el disco.
- Entran PDF, DXF, DWG, DWF, DWFx, SVG, HEIC y TIFF. La tabla con límites y licencias está en `docs/partes/importar-planos.md`.
- Las 7 muestras legibles dan todos sus muros y vanos en los cinco formatos que lee el servidor.
- En la demostración, con Chromium: DWG y DWFx hasta crear el plano; SVG, DWF, HEIC, Revit e IFC hasta la vista previa o el aviso.
- Revisión independiente hecha: encontró 11 fallas y están arregladas. La más seria: la escala podía quedar mal y darse por segura (con parte de la hoja, con la unidad sin declarar o en pulgadas). Ahora, si hay dos lecturas posibles, pregunta.
- Migración escrita y **sin aplicar**: `20261223120000_sources_dwfx_svg.sql`.

## Falta

1. De Amaru: 2 o 3 PDF reales de su papá y, si tiene, un DWF, un DWFx y un DWG. Todo lo medido es con planos inventados, salvo los DWG de ejemplo.
2. Probar en el iPad.
3. Lector: equipos de más de 5 m (una campana), sillas alrededor de una mesa, muros curvos y textos convertidos en líneas.

## Decisiones

- **D59**: sale de la pausa de D50 porque el dueño lo pidió. La IA no mira el dibujo. Manda la escala de las cotas sobre la impresa en la lámina. D59 dejaba fuera DWG: cambió con el pedido de las 23:49.
- La propuesta se guarda con origen `sketch`, el único que la base acepta de una persona; así no hace falta una migración.
- `pdf_import` (W31) no se modifica; se reutiliza su subproceso acotado.
