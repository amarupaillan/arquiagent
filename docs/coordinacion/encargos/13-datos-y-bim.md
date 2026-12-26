# Encargo 13 — Darle forma a los datos: fichas, librería, cortes y BIM

Pedido de Amaru del 26 de diciembre de 2026 (dictado; resumen fiel):

> "Yo agregaba un plano y me daba 500 errores. Eso es porque había 500 lugares donde decía cuadradito, número 10, y había que ir a la ficha, al catálogo, que decía número 10 es tal equipo. Ahora lo que hay que hacer es darle forma a la data. [...] Que la librería acepte cualquier tipo de formato, sobre todo de 3D y 2D. [...] ¿Cómo agregamos los equipos a la librería? ¿Cómo identificamos estos equipos? ¿Dónde subimos el catálogo o la ficha de cada plano con cada equipo? Luego los cortes: para maquetarlo y que aparezca el techo. Y transformar todo esto en formato BIM, o Revit [...] que también agreguemos instalaciones: ventilación, desagüe, electricidad, todo."

Reglas de siempre: nada se inventa (dato sin fuente = provisional), la IA propone y el humano aprueba, repositorio público (sin nombres ni planos de clientes: "Plano A/B"), una rama por parte, PR con sí del Revisor, unir solo con el sí de Amaru en el Integrador.

## A. Ficha del plano: número → equipo (dueño: Lector de planos, con Catálogo)

El problema: un plano trae cientos de etiquetas ("10", "A01") y la relación número → equipo vive en otro documento (cuadro de equipos, listado, ficha). Hoy cada etiqueta sin relación es una duda aparte.

1. **Una duda por número, no por aparición.** Las 500 dudas se agrupan: "El 10 aparece 37 veces: ¿qué equipo es?". Responder una vez lo aplica a todas las apariciones de ese plano.
2. **Subir la ficha del plano.** En el plano, un lugar visible "Ficha de equipos": acepta PDF, Excel/CSV, imagen o DWG con el cuadro. Si el cuadro viene dentro del mismo plano (tabla en la lámina), se detecta solo. Se lee como tabla: número, descripción, marca, modelo, cantidad, medidas si vienen.
3. **Calce contra la librería**, en orden: marca+modelo exactos → código → descripción parecida (propuesta, nunca aplicada sola). Cada fila queda en uno de tres estados: calzado, propuesto (el arquitecto confirma) o sin calce (crea un equipo provisional con lo que diga la ficha, marcado provisional).
4. **Comprobaciones en código:** cantidad de la ficha contra apariciones en el plano; números del plano que no están en la ficha y al revés. Se muestran como lista corta, no como errores sueltos.
5. La ficha queda guardada con la revisión del plano (rastreable) y se puede reemplazar: crea revisión nueva.

## B. Librería: cualquier formato, 2D y 3D (dueño: Catálogo)

1. Tabla de formatos con estado real (abre / abre parcial / no abre y por qué): 3D — GLB/GLTF, OBJ, FBX, STEP/STP, IGES, DWG 3D, DXF 3D, 3DS, DAE, STL, SKP, IFC, RFA/RVT. 2D — DWG, DXF, PDF, SVG, imagen. Lo que no se pueda leer gratis (RFA/RVT: solo imagen y medidas) se dice en pantalla y se ofrece el camino (pedir IFC, DWG o STEP al fabricante).
2. Un solo lugar para agregar: arrastrar archivo(s) o carpeta; cada equipo junta su 3D, su símbolo 2D en planta, su ficha técnica (PDF) y sus puntos de instalación. Lo ya hecho de carpeta (#73) es la base.
3. Catálogo de fabricante (PDF o Excel con muchos equipos): se lee como tabla y propone altas en lote; cada dato lleva su fuente; lo que falte queda provisional.
4. Licencia y origen obligatorios por marca (ya existe); originales bloqueados, propios editables (#56).

## C. Cortes para la maqueta (dueño: Maqueta y componentes)

Que el techo y las alturas salgan de cortes: el arquitecto dibuja o sube un corte (línea de corte en planta + perfil con alturas), y de ahí salen altura de cielo, forma del techo, pendientes, vigas y cenefas. Primero inventario de lo que ya existe (forma del techo en Propiedades, cielo curvo, láminas con cortes derivadas) y propuesta corta de lo que falta, antes de programar.

## D. BIM e instalaciones (dueños: Instalaciones + Maqueta; exportación con Levanta y 3D si retoma)

1. **Formato:** exportar **IFC** (formato abierto de BIM; Revit, ArchiCAD y visores gratuitos lo abren). Escribir `.rvt` nativo no es posible sin Revit; se dice así. La exportación sale del modelo semántico (`plan-core` + escena), en un proceso aparte, con versión fijada y licencia revisada, y se valida abriéndola con un lector independiente en las pruebas.
2. **Qué lleva:** muros, vanos, losas, cielo/techo, recintos, equipos con marca/modelo/código y sus propiedades; provisional marcado como propiedad.
3. **Instalaciones como datos del modelo**, por etapas: (a) puntos por equipo — agua fría/caliente, desagüe, gas, electricidad (fase, potencia), extracción — desde la ficha del fabricante, con fuente; (b) puntos en el plano con altura; (c) redes (ductos, cañerías, canalizaciones) como trazados que el arquitecto dibuja o la IA propone; (d) todo eso al IFC como sistemas. Operaciones nuevas van primero a `ops-schema` con sus pruebas. Las guías de instalaciones ya escritas son la base de conocimiento.

## Orden

A primero (es lo que hoy rompe el uso). B en paralelo. C y D empiezan por un diseño corto (una página en `docs/partes/`) que Amaru ve antes de programar lo grande.
