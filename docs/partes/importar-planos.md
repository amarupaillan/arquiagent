# Qué archivos acepta "Nuevo plano"

Rama `importar-pdf-cad` (D59). La pantalla muestra una versión corta de esta tabla, que sale de `apps/web/lib/imports/formats.ts`: si cambia una, cambia la otra. El tipo se reconoce por el contenido del archivo, no por su nombre, salvo donde se indica.

## Entran con sus medidas

La IA no mira el dibujo: lo lee código. Máximo 50 MB.

| Formato | Cómo entra | Con qué (licencia) | Probado con | Límites |
|---|---|---|---|---|
| PDF exportado del CAD | Directo | `pdfplumber`, `pypdfium2` (MIT, BSD-3) | 9 planos inventados | Faltan PDF reales |
| DXF | Directo | `ezdxf` (MIT) | 9 planos inventados | Solo el espacio modelo |
| DWG | Se pasa a DXF en el servidor | `ezdwg` 0.24.0 (MIT) | Los 9 inventados y archivos de AutoCAD R12, R14 y 2000 a 2018 | R13 y anteriores a R12 no. Avisa cuántos objetos no pudo convertir |
| DWFx | Directo: es un zip con los trazos en XML | Código propio | Generado por nosotros | **Ninguno real probado.** Se distingue por la terminación `.dwfx` |
| SVG | Directo | `svgelements` 1.9.6 (MIT) | Generado por nosotros | Si está en píxeles, la escala impresa no sirve: usa las cotas o pide una medida |
| DWF | Se pasa a PDF en el navegador | `dwgpdf` 1.0.5 (MIT) | DWF de texto y uno que era solo imagen | **Ninguno vectorial real probado.** El tamaño de la hoja se pierde: usa las cotas o pide una medida |

## Los lee la IA, como un croquis

| Formato | Cómo entra |
|---|---|
| JPG, PNG, WEBP | Directo |
| HEIC, TIFF | Safari los abre. En otro navegador los convierte el servidor con `pi-heif` (BSD-3, con bibliotecas LGPL-3.0 enlazadas aparte) y `pillow` |
| PDF escaneado | Se ofrece leer la página como foto |

## No se pueden leer

La app los reconoce y explica cómo exportar a PDF o DXF: Revit (RVT, RFA), SketchUp (SKP), IFC, ArchiCAD (PLN), MicroStation (DGN), otros 3D (3DM, STEP, 3DS, OBJ…), PostScript, Illustrator y plotter (PS, EPS, AI, PLT), y comprimidos (ZIP, RAR, 7Z).

Descartados por su licencia: `dwf-viewer` y `@rodeo.build/dwf` (AGPL-3.0), y `pillow-heif` (su rueda trae x265, GPL). No se envía ningún plano a un convertidor en línea.

## Guardar el original

El depósito `sources` ya acepta PDF, DXF y DWG. Para DWFx y SVG falta aplicar `20261223120000_sources_dwfx_svg.sql`, que solo agrega esos dos tipos. Sin ella el plano se crea igual y lo que no queda es la copia del archivo. De un DWF se guarda el PDF convertido, con el nombre del original.
