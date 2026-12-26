# BIM: exportar a IFC, e instalaciones como datos

Diseño corto, escrito antes de programar (encargo 13, parte D; lo comparten Maqueta e Instalaciones). Inventario hecho sobre `main` cd66dc6.

**IFC** es el formato abierto de BIM: lo abren Revit, ArchiCAD y visores gratuitos. No se puede escribir `.rvt` sin Revit.

## Ya existe

- El modelo del plano con ID estables: muros, vanos, recintos, cielos, cenefas, vigas, pilares, ductos, equipos; cada dato puede decir su fuente y qué tan seguro es.
- La geometría 3D cerrada de todo eso (`planSolids` y `meshSolid`, en `scene-core`).
- Un proceso Python aparte que ya escribe los archivos (DXF y PDF, `services/cad-worker`).
- En la librería: marca, modelo, medidas, y en las fichas leídas (`sheets.json`, 120 equipos) lo que pide cada uno: electricidad, desagüe, agua fría y caliente, gas, extracción. **Es texto libre** («400 V, trifásico…»), no números.
- Guías de instalaciones en `knowledge/`.

## No existía al escribir esto

- Nada que escriba IFC.
- En el plano no hay puntos de instalación ni redes: no hay dónde guardar «el desagüe de este equipo va aquí, a tal altura».

## Herramienta propuesta

| | |
|---|---|
| Escribir | **IfcOpenShell** 0.9.0.post1, licencia LGPL-3.0-or-later, Python 3.10 a 3.15 |
| Dónde | Dentro de `cad-worker`, proceso aparte; la app web no lo enlaza. Versión exacta y anotada en `versions.lock.md` |
| Comprobar | **web-ifc** 0.0.81 (MPL-2.0), otro lector, solo en las pruebas |
| Peso | El paquete baja unos 54 MB (Linux) o 44 MB (Mac); instalado con sus dependencias ocupa unos 260 MB |

Probado aquí el 26-12: un muro IFC4 en milímetros con una propiedad «Provisional»; la validación de esquema no dio problemas y web-ifc lo leyó. **No se probó en Revit ni en ArchiCAD.**

## Primera entrega (chica)

Botón **Descargar IFC** junto a PDF y DXF, con la versión guardada:

- Muros, puertas y ventanas, piso, cielo y cenefas, pilares y vigas, recintos con su nombre.
- Equipos como cajas o formas genéricas, con nombre, marca, modelo y código si se conocen.
- En cada pieza, sus propiedades: **Provisional** y de dónde salió el dato.

Se da por lista cuando: la validación pasa, web-ifc cuenta las mismas piezas que el plano, y el dueño lo abre en un visor gratuito.

Límite que hay que saber: la geometría va como malla. En Revit se vería y se podría medir, pero esperamos que los muros no queden como muros editables. Hacerlos editables es un segundo paso.

El archivo 3D de una marca solo entra si su licencia permite entregarlo; si no, va la forma genérica con sus medidas.

## Reglas del archivo (comunes con Instalaciones)

- Esquema **IFC4**.
- **GlobalId estable**: UUID v5 de «id del plano / id de la pieza» (lo derivado agrega un sufijo, `e1:power`), comprimido como pide IFC. Volver a exportar da los mismos.
- Conjunto de propiedades **ArquiAgent**: `IdArquiAgent`, `Provisional` (sí o no), `Origen` y `Certeza`. No se usa el prefijo `Pset_`, reservado por IFC.
- Equipo con conexiones: la clase de IFC que le toque (`IfcElectricAppliance`, `IfcSanitaryTerminal`…), para colgarle sus puertos; sin ellas, `IfcBuildingElementProxy`.
- Reparto: Maqueta, el formato, el escritor y la obra; Instalaciones, sus datos y la clase de cada punto y red (`instalaciones-modelo.md`).

## Prueba de punta a punta

Plano 2D (DXF o DWG) → modelo → IFC → maqueta 3D → render. Lo que falte no detiene la cadena:

| Eslabón | Existe | Si falta algo |
|---|---|---|
| Leer el plano | Sí | Lo que no se reconoce queda como duda |
| Equipo sin ficha o sin medidas | Sí | Medida corriente con ≈, marcado provisional |
| IFC | Sí (no probado en Revit) | Primera entrega de esta página |
| Maqueta | Sí | Forma genérica en vez del 3D del fabricante |
| Render | Sí (no probado aquí) | Se renderiza la forma genérica, marcada provisional |

En el repositorio no hay ningún DXF ni DWG. La prueba automática parte con uno dibujado por nosotros; después se suma un plano público cuya licencia permita guardarlo (**todavía no elegido**).

## Instalaciones, por etapas

1. **Puntos por equipo**: pasar la ficha a campos (tipo, diámetro, potencia, voltaje, fases), cada uno con su fuente. Lo que no esté en la ficha queda vacío y provisional.
2. **Puntos en el plano**, con altura. Operaciones nuevas en `ops-schema`, con pruebas. Salen al IFC.
3. **Redes** (ductos, cañerías, canalizaciones): las dibuja el arquitecto o las propone la IA.
4. **Sistemas en el IFC**: cada red con sus puntos.

No se sugieren alturas ni diámetros sin fuente.

## Respuestas del dueño (26-12-2026)

No necesita `.rvt`: IFC basta. Todo proyecto se hace en BIM, sin quitar la entrega tradicional; importa que abra bien en Revit.

Falta saber si los puntos de instalación tienen que ir ya, y qué alturas usa la oficina para ellos.
