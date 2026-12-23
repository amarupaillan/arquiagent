# Traspaso: ver el 3D del fabricante en la maqueta

Rama `convertir-3d`, desde `main`. Sin PR, sin merge y sin migraciones.

## Qué hace

Al guardar un producto cuyo sitio publica un STEP, FBX u OBJ, la app lo convierte a GLB y la pieza se ve en la maqueta con su forma real. El original se guarda también.

Si el archivo está dañado, es muy pesado o tarda más de un minuto, el producto se guarda igual y se dibuja con la forma genérica y sus medidas, como hasta ahora.

El convertidor está en `packages/model-convert`; sus topes, en el README de ahí.

| Archivo | Resultado |
|---|---|
| STEP | Se convierte. Uno de 3,7 MB con 1.000 perforaciones tardó 12 segundos en este servidor |
| FBX | Se convierte, con sus colores. Las fotos de textura no pasan |
| OBJ | Se convierte, en gris. No dice en qué unidad está ni qué lado va arriba: eso sale de las medidas del producto |
| DWG 3D | **No.** Ver abajo |
| RFA (Revit) | **No se puede.** Es un formato cerrado de Autodesk. En el portal del fabricante conviene bajar el STEP. Si no hay, abrirlo en Revit y exportarlo a FBX |
| SKP y ZIP | No se hizo. Se guardan como vienen |

## DWG 3D: no se probó

- El programa fijado para leer DWG (CADCraft 0.21.0) no se pudo bajar desde la nube, y no había un DWG 3D libre de un fabricante.
- Un DWG puede traer la pieza como caras, que se podrían pasar, o como "sólido" de AutoCAD. El sólido va en otro formato (ACIS), y no encontré un lector libre para sus curvas.
- **Para salir de la duda:** con un DWG 3D de Unox bajado en el Mac, ver cuál de los dos trae.

## Falta

- **Probar con archivos de fabricantes reales.** Las pruebas usan un horno inventado.
- **Lo que ya estaba guardado** en STEP o FBX no se convierte solo: hay que quitar el producto y guardarlo de nuevo.
- **Al unir con `scraper-catalogos`:** las dos ramas cambian `store.ts`, `fetch-file.ts` y `next.config.mjs`. Van los dos cambios.
- **Licencia:** `occt-import-js` es LGPL-2.1. Se usa sin cambios y en un proceso aparte, para uso interno.

## Cómo probar

```sh
pnpm install
pnpm --filter @arquiagent/model-convert test
pnpm --filter @arquiagent/web test
```
