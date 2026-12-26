# Proyectos, carpetas y zonas (encargo 13, parte F)

Propuesta para aprobar antes de programar. Mirado sobre `main` cd66dc67.

## 1. Lo que ya hay

- **La tabla `project` es un plano.** Cada plano de "Mis planos" es una fila, con sus `revision` (`plan`, `survey`, `scene`). La pantalla "Proyectos" del operador lista esas mismas filas. No hay carpetas ni nada que agrupe varios planos.
- **Un plano = un documento** (`PlanDoc` v2): muros, vanos, recintos (`spaces`, un nombre con un punto y un uso), equipos, cotas, notas y fondos. Admite ±1 km, así que un casino entero cabe en coordenadas.
- **Cada página importada da un plano aparte.** Sus coordenadas son las de su hoja: dos planos del mismo local no comparten origen.
- **`zones.py` no es lo que pide Amaru** y hoy no se usa: parte una hoja en cuadrículas para leerla por pedazos. El lector avisa el avance por pasadas sobre la hoja completa.
- **Lienzo y maqueta cargan el documento entero.** Medido con un plano de unos 250 equipos: unos 650 MB en la pestaña (Chromium, no en Mac ni iPad), sobre la meta de 500.

## 2. Modelo de datos propuesto

El "proyecto" de Amaru es un nivel nuevo sobre el plano. Como `project` ya está tomado, en la base se llama `folder`; en pantalla, "Proyecto".

| Cambio (todo aditivo) | Qué guarda |
|---|---|
| tabla `folder` | nombre, de qué se trata, ubicación, tipo (solo `kitchen`), papelera |
| columna `project.folder_id`, puede ir vacía | vacía = **plano suelto**, como hoy; se puede mover a un proyecto y sacar |
| tabla `folder_document` | archivos del proyecto por clase: plano original, ficha de equipos, corte, instalación, catálogo, foto |
| tabla `folder_layout`, versiones que no se editan | dónde va cada plano en el maestro y las zonas; cada versión dice qué revisión de cada plano usó |

Las cuatro llevan RLS por organización, y la llave hacia `folder` incluye `org_id` para que nada cruce de organización. Borrar un proyecto no borra planos: quedan sueltos.

**El plano maestro no es un documento gigante.** Es una *ubicación*: cada plano sigue siendo el suyo, con sus revisiones, y el maestro dice "este va en (x, y), girado tanto". Así no se renumeran piezas, corregir un plano chico corrige el maestro y un proyecto de un solo plano grande es el caso simple (una ubicación sin mover).

En el código:

- `plan-contract`: un esquema nuevo `Layout` (ubicaciones y zonas). `PlanDoc` no cambia.
- `plan-core`: dos funciones puras. `place(doc, ubicación)` pasa a coordenadas del maestro. `slice(doc, zona, borde)` entrega las piezas de una zona, con los muros enteros y los vanos de esos muros.
- **Un recorte nunca se guarda.** Las órdenes se aplican en el servidor al plano completo, con los mismos ids, y ahí se valida también lo que cruza el borde de la zona.

Una zona es un polígono con nombre y uso (recepción, frío, cocción, lavado…). La dibuja el arquitecto o se propone desde los recintos. Una pieza es de la zona que contiene su centro; si las zonas se pisan, se pide corregirlas.

## 3. Armar el maestro desde varios planos chicos

Primero cada plano necesita **escala confirmada**. Después el código busca cómo calzarlos, solo trasladando y girando (nunca estirando):

| Pista | Cómo se comprueba | Alcanza para proponer |
|---|---|---|
| Mismo origen (planos del mismo DWG) | muros idénticos en las mismas coordenadas | sí |
| Muros compartidos | mismo largo, espesor y vanos | con dos muros no paralelos y una sola forma de calzar |
| Equipos repetidos en el solape | mismo código y misma distancia entre sí | con tres o más |
| Ejes con letra y número | hoy no se leen; sería trabajo del Lector | más adelante |

- La app **propone y muestra el solape**; el arquitecto confirma. Nunca calza sola.
- Si no hay pista, hay dos formas posibles o las cotas no cierran, **pregunta**: "Marque el mismo punto en los dos planos" (dos veces).
- Donde dos planos se pisan y no dicen lo mismo, se muestra la diferencia y se elige cuál manda. No se mezclan piezas solas.

## 4. Trabajar una zona (Mac de 8 GB y iPad)

- El servidor manda **solo la zona y un borde de 2 m**: lo de la zona se edita; el borde se ve en gris y no se toca. El resto del proyecto es una silueta de muros, para ubicarse.
- La maqueta y el render reciben el mismo recorte: `scene-core` no cambia, recibe un documento más chico.
- El borde sirve de contexto, pero puede quedar corto en una foto que mire hacia otra zona: en ese caso se cargan sus muros, sin equipos.
- Lo del proyecto entero (lista de equipos, instalaciones, cotización, IFC) se calcula en el servidor recorriendo los planos, sin dibujarlos.
- Meta a comprobar, no prometida: una zona de 60 a 80 equipos bajo 500 MB. Hay que medirlo en el Mac y el iPad de verdad.
- **Contexto para la IA:** cada llamada de un plano del proyecto lleva un resumen corto (tipo, qué es, zonas, equipos principales), sin dirección ni nombre del cliente.

## 5. Etapas

| Etapa | Qué se puede probar | Base de datos | Quién |
|---|---|---|---|
| **1 (chica)** | Elegir "Plano suelto" o "Proyecto"; ficha del proyecto; subir documentos por clase; mover planos dentro y fuera | `folder`, `folder_id`, `folder_document` | Rendimiento (datos), Diseño (pantallas) |
| 2 | Zonas sobre un plano grande: elegir una y trabajar solo esa | `folder_layout` | Rendimiento |
| 3 | Armar el maestro desde varios planos | ninguna | Rendimiento y Lector |
| 4 | Maqueta y render por zona; lista y cotización del proyecto | ninguna | Maqueta, Render |

La etapa 1 no toca el lienzo ni el lector. En la etapa 1, los documentos quedan guardados y a la vista; que la app los **lea** (fichas, cortes) es de las partes A y C. Las migraciones van en rama y se aplican solo con respaldo y el sí de Amaru.

## Preguntas para Amaru

1. ¿Las zonas las dibuja usted, o prefiere que la app las proponga y usted las corrija? (Propuesta: las dos, partiendo por dibujarlas.)
2. La dirección del local, ¿basta con verla en la ficha? No se le mandaría a la IA.
3. En un proyecto, ¿los planos chicos son de partes distintas del mismo piso, o también hay varios pisos? (Propuesta: un piso primero.)
4. ¿Quién puede borrar un proyecto: usted y el operador, o también el arquitecto?
