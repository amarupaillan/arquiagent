# packages/model-convert

Pasa a GLB el archivo 3D de un fabricante (STEP, FBX u OBJ), para verlo en la maqueta.

- **Proceso aparte.** El archivo viene de afuera y nadie lo revisó. `convertModel` abre otro programa (`src/main.ts`), sin las claves del servidor.
- **Topes:** 50 MB de entrada, 40 MB de salida, 400.000 triángulos, 60 segundos y 1,5 GB de memoria (`src/limits.ts`).
- **Se detiene solo** al cumplir el tiempo, o si el servidor que lo abrió ya no está. La memoria se mide de una forma que también vale en macOS.
- **Medidas:** el GLB sale en metros y de pie. STEP y FBX dicen su unidad. OBJ no la dice: se respetan sus números, y la maqueta lo lleva a las medidas del producto.
- **Colores sí, fotos de textura no.** Un OBJ sin su archivo de materiales sale gris.
- **Qué lado va arriba en un OBJ:** se deja como viene. Solo se para si acostado calza con las medidas del producto y como viene no calza.
- **STEP** se lee con `occt-import-js` (OpenCASCADE en WebAssembly, LGPL-2.1), sin cambios y solo dentro de ese proceso. **FBX** y **OBJ**, con los lectores de three.js.

Los archivos de `tests/files` son nuestros: un horno inventado, hecho con CadQuery y Blender.
