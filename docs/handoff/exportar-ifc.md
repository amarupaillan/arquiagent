# Exportar a BIM (IFC)

Botón **IFC** junto a PDF y DXF. Baja la versión guardada como IFC4, en milímetros.

## Qué lleva

Muros (con sus vanos abiertos), puertas y ventanas, piso, cielo y cenefas, pilares, vigas, ductos, luminarias, recintos con su nombre y equipos. Cada pieza tiene el conjunto de propiedades **ArquiAgent**: `IdArquiAgent`, `Provisional`, `Origen`, `Certeza` y, si es un producto de la librería, `Marca` y `Modelo`. El GlobalId de una pieza es el mismo en cada exportación.

## Límites

- Muros, vanos y losas planas van como elementos (ver más abajo); el resto, como **malla**. No se probó en Revit ni en ArchiCAD.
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

## Muros como elementos

Los muros ya no van como malla: cada uno es un `IfcWall` con su eje, su espesor en capa y una extrusión; los vanos son `IfcOpeningElement` con su `IfcDoor` o `IfcWindow` puestos dentro; el piso (`IfcSlab`), el cielo plano y las cenefas (`IfcCovering`) van extruidos. web-ifc arma cada muro, le resta sus vanos y el volumen coincide con el plano; IfcOpenShell confirma posición y alto.

Límites:

- Un muro bajo un cielo inclinado, a dos aguas o abovedado se extruye desde su vista de lado y sus extremos son rectos: en la esquina puede quedar un traslape o una muesca.
- El cielo inclinado o abovedado sigue como malla. Equipos, puertas y ventanas también (forma), con sus propiedades.
- La puerta o ventana trae la forma de la maqueta, no una familia de Revit.

**Falta probar en un Revit (o ArchiCAD) real:** que los muros lleguen como muros y se puedan estirar, que las puertas sigan en su vano al moverlas, y con qué opción de importación («Abrir IFC» y no «Vincular»).

La capa de un muro lleva su material de construcción («Muro» si no se sabe); el revestimiento o la pintura van en la propiedad `Terminacion`, sin espesor. Lo agregado a un muro (desagüe, ventilación) es una pieza aparte, `<muro>:extras`.
