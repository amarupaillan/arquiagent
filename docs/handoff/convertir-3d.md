# Traspaso: ver el 3D del fabricante en la maqueta

Rama `convertir-3d`, desde `main`. Sin PR, sin merge y sin migraciones.

**2026-12-23, tarde:** al día con `claude/nifty-sagan-v4eh6o` (9f8155e). El único choque fue la ficha del producto: quedan la etiqueta de origen y el enlace al archivo del fabricante.

## Qué hace

Al guardar un producto cuyo sitio publica un STEP, FBX u OBJ, la app lo convierte a GLB y la pieza se ve en la maqueta con su forma real. El original se guarda también.

Si el archivo está dañado, es muy pesado o tarda más de un minuto, el producto se guarda igual y se dibuja con la forma genérica y sus medidas, como hasta ahora.

El convertidor está en `packages/model-convert`; sus topes, en el README de ahí.

| Archivo | Resultado |
|---|---|
| STEP | Se convierte. Uno de 3,7 MB con 1.000 perforaciones tardó 12 segundos en este servidor |
| FBX | Se convierte, con sus colores. Las fotos de textura no pasan |
| OBJ | Se convierte, en gris. No dice en qué unidad está ni qué lado va arriba: eso sale de las medidas del producto. Si hay duda, se deja como viene |
| DWG 3D | **No.** Ver abajo |
| RFA (Revit) | **No se puede.** Es un formato cerrado de Autodesk. En el portal del fabricante conviene bajar el STEP. Si no hay, abrirlo en Revit y exportarlo a FBX |
| SKP y ZIP | No se hizo. Se guardan como vienen |

La ficha del producto deja bajar el archivo original.

## Revisión independiente

Otro agente la revisó y encontró diez fallas, todas corregidas y con prueba salvo donde se dice. Las que más importaban: un FBX con fotos de textura se rechazaba entero; un grupo girado salía acostado; un OBJ que ya venía de pie se podía voltear; las piezas en espejo salían al revés; y el convertidor seguía corriendo si la app se caía.

- **Sin probar en un Mac:** el límite de memoria. Ahora mide lo que ocupa el lector, que no depende del sistema, pero solo corrió en Linux.
- **Semgrep no corrió:** su sitio está bloqueado desde la nube.
- En `apps/web` fallan cinco pruebas de `costs-shared.test.ts` por una fecha vencida. Ya fallaban en `main`.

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
