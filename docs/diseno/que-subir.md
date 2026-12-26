# Qué archivo va en cada lugar

Encargo 13, parte E. Amaru, el 2026-12-26: "quiero que en la app expliques más. Porque en la app hay pocos lugares donde yo explico exactamente qué formato hay que poner".

## El patrón

Un solo componente: `components/upload-guide.tsx` (`UploadGuideView`). Muestra, sin abrir nada:

- cada formato, con una palabra: **Conviene**, **Sirve**, **En parte**, **Se guarda** o **No lo leo**, y qué pasa al subirlo;
- el tamaño máximo;
- un ejemplo.

Lo que no se puede leer queda plegado, con cómo convertirlo. Donde solo cabe una línea (el asistente, buscar con foto) va una frase.

Los datos están en `lib/uploads/guides.ts`, y salen de los formatos y topes del código. `tests/uploads.test.ts` falla si la guía promete algo que el código no acepta.

**Para usarlo en otra pantalla:** escriba una `UploadGuide` en `guides.ts` y ponga `<UploadGuideView guide={...} />` bajo el botón. Si algo falla, la guía sigue a la vista bajo el aviso.

## Dónde se sube algo hoy

| Lugar | Antes | Ahora |
|---|---|---|
| Nuevo plano | La tabla estaba escondida y no decía el tope | Guía completa a la vista |
| Listado de códigos, al revisar un plano | No nombraba el CSV ni el tope | Guía completa |
| Librería → Proveedores: archivos, carpeta o ZIP | Un párrafo escrito a mano | Guía completa (`lib/uploads/equipment.ts`), sacada de la tabla de Catálogo, `lib/library/formats.ts` |
| Documentos de un proyecto, por clase | No existía | Guía completa por clase (`lib/uploads/documents.ts`), sacada de `lib/folders/types.ts` |
| Buscar un equipo con una foto | Nada | Una frase |
| Foto en el asistente | Nada | Una frase |
| Ficha de equipos del plano | No existe | La hace el Lector, con este componente |
| Cortes | No existe | La hace Maqueta, con este componente |
| Catálogo de un fabricante | No existe | Catálogo |
| Fondo de proyecto (`/proyectos/[id]/fondo`) | Pantalla antigua, dice formatos y tope | Igual: no está en el menú de la app |

## Los avisos cuando algo falla

Cada uno dice qué pasó, por qué y qué hacer.

| Qué pasa | Antes | Ahora |
|---|---|---|
| Falla que nadie esperaba | "Algo falló. Vuelva a intentarlo." | Dice que el problema fue de la app, y qué hacer si se repite |
| Archivo vacío | "Ese archivo está vacío." | Suma: guardarlo de nuevo |
| PDF o DXF dañado | "está dañado o incompleto" | Suma: exportarlo de nuevo |
| Un Word en Nuevo plano | "No pude abrir esa foto. Pruebe con otra." | Dice que no es un plano ni una foto, y qué guardar |
| Foto dañada | "Pruebe con otra" | Guardarla como JPG o mandar una captura |
| Listado sin códigos | "Revise que sea el listado" | Dice qué dos columnas tiene que traer |
| Archivo sin dibujo | "no hay ningún dibujo" | Suma: exportarlo de nuevo |

Los avisos de la librería (`sort.ts`, `keep.ts`) son de Catálogo.

## Falta

El texto para pedir archivos a los proveedores (E.5) lo hizo Catálogo: `docs/catalogo/pedir-al-proveedor.md`.

1. La ficha de equipos (Lector) y los cortes (Maqueta), con este componente.
2. Verlo en el iPad de verdad.
