# Exportar a BIM (IFC)

Botón **IFC** junto a PDF y DXF. Baja la versión guardada como IFC4, en milímetros.

## Qué lleva

Muros (con sus vanos abiertos), puertas y ventanas, piso, cielo y cenefas, pilares, vigas, ductos, luminarias, recintos con su nombre y equipos. Cada pieza tiene el conjunto de propiedades **ArquiAgent**: `IdArquiAgent`, `Provisional`, `Origen`, `Certeza` y, si es un producto de la librería, `Marca` y `Modelo`. El GlobalId de una pieza es el mismo en cada exportación.

## Límites

- La geometría va como **malla**: en un programa BIM se ve y se mide, pero los muros no son muros editables. No se probó en Revit ni en ArchiCAD.
- Los equipos van con su **forma genérica**. El 3D de un fabricante no se incluye.
- Sin puntos de instalación ni redes.
- La cadena se prueba con un plano dibujado por nosotros. No se encontró un plano público con licencia clara para guardarlo en el repositorio.

## Cómo está hecho

`scene-core/src/ifc.ts` arma las piezas y mallas → `cad_worker/ifc_export.py` las escribe y valida el esquema, en un proceso aparte.

## La librería pesada

`ifcopenshell` es un extra de `cad-worker`: `uv sync` normal no lo instala. La app lo pide con `uv run --frozen --extra ifc` la primera vez que alguien exporta (necesita internet esa vez). Un `uv sync` posterior lo saca y se vuelve a poner solo. Con `CAD_PYTHON` definido, ese Python ya debe traerlo.

## Probar

`uv sync --locked --all-extras && uv run pytest services/cad-worker/tests/test_ifc_export.py`

## IFC como salida estándar

Todo plano y proyecto se entrega también en BIM (decisión del dueño, 2026-12-26), sin quitar PDF ni DXF: «Descargar IFC» está en la pantalla del plano y en Entregas, junto a los otros dos, para cada versión aceptada. No hace falta `.rvt`.

**Falta:** abrirlo en un Revit real. Hay clientes que lo piden como entregable.

En el Mac la app arranca con un `PATH` corto: `uv` se busca también en `~/.local/bin`, `~/.cargo/bin`, Homebrew y `/usr/local/bin`. No se probó en el Mac.
