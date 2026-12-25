# Traer a la librería archivos que ya tenemos

En **Librería › Proveedores › Ya tengo los archivos** se eligen o se arrastran archivos sueltos, una carpeta o un ZIP.

1. **Lee.** El ZIP se abre en el navegador, sin subirlo. Todavía no guarda nada.
2. **Reparte por equipo**, por el nombre, la carpeta y lo que dice el PDF. Lo compara con la librería y con los 120 más usados. Lo que no está claro queda como pregunta: elegir el equipo, decir que es nuevo o no guardarlo.
3. **Pide el permiso por marca**: quién lo dio y cuándo. Sin eso no guarda. Queda anotado en cada archivo y se ve en la ficha del equipo.
4. **Guarda de a un archivo**, con avance. Se puede detener. Si se corta el wifi, "Seguir" continúa donde quedó, y repetir un archivo no lo duplica.
5. **Dice qué no guardó y por qué**, archivo por archivo.

## Qué pasa con cada tipo

| Archivo | Qué hace la app |
|---|---|
| STEP, FBX, OBJ | Lo convierte para la maqueta y guarda también el original |
| GLB | Lo usa tal cual |
| RFA, DWG, SKP | Lo guarda, pero la maqueta no lo abre. Un DWG solo cuenta como 3D del equipo si su nombre dice "3D" |
| PDF | Lo guarda como ficha. Si nombra el modelo, llena medidas y conexiones que falten, por confirmar |
| Fotos JPG, PNG, WEBP | Las guarda todas; la primera es la de la ficha |
| DXF, RVT, HEIC, RAR y otros | No los guarda, y dice qué hacer |

## Topes

50 MB por archivo, 10 MB por foto, 2.000 archivos por tanda, 3.000 por ZIP. Un ZIP dentro de otro se abre un nivel. Un ZIP con clave o de más de 4 GB no se abre. Un archivo que pesa más de lo que dice el ZIP se corta al leerlo. Los nombres del ZIP nunca se usan como ruta.

## Dónde está

- `apps/web/lib/library/intake/`: `zip.ts` y `unpack.ts` (abrir), `sort.ts` (repartir), `keep.ts` (guardar).
- `apps/web/components/library/hand-files.tsx`: la pantalla.
- `POST /api/libreria/proveedores/archivos`: un archivo por pedido.

No cambia la base: los archivos de un equipo se encuentran por `asset.meta.item`, y el permiso va en `asset.meta.permission`.

## Límites conocidos

- Un PDF escaneado no tiene texto: se guarda, pero no llena datos.
- Un equipo nuevo hecho con archivos queda "sin certificar": un archivo en la mano no prueba de qué página salió.
- Borrar un equipo deja sus archivos guardados.
- No se probó en el Mac, ni con Supabase real, ni con archivos reales de una marca.
