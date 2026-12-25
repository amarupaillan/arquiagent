# Librería de equipos y agente buscador: servidor

Rama `libreria-equipos`, desde `integracion-2d-3d`. Área: backend. Pedido por el dueño el 2026-12-22. Las pantallas (panel de la librería en el plano y buscador del inicio) son otra parte, de la conversación del rediseño.

## Qué resuelve

El arquitecto busca un equipo, una silla o una lámpara, la arrastra al plano o a la maqueta y queda con sus medidas. Si no está, le pasa una foto o un nombre al buscador, elige entre lo que encontró y queda en la librería, con su fuente y su licencia.

## Criterios

- L-1 Buscar sin escribir nada muestra lo guardado y las piezas genéricas. Buscar "horno" muestra hornos, sin importar tildes ni mayúsculas.
- L-2 Un nombre o una foto devuelven opciones con sitio, medidas, foto y archivo 3D, cuando el sitio los publica. Nada entra a la librería hasta que una persona elige.
- L-3 Una medida solo se guarda si la página la dice con su unidad. Si no la dice, o dice dos distintas, queda en blanco y se le pregunta a la persona. Nunca se inventa.
- L-4 El buscador solo abre páginas de sitios permitidos (D20). Un sitio nuevo aparece en los resultados, pero se abre cuando la persona lo permite.
- L-5 El archivo 3D se baja solo del mismo sitio del producto, o de Poly Haven. Si es GLB, queda listo para la maqueta. Si es STEP, FBX u OBJ, se convierte a GLB y se guarda también el original (`docs/handoff/convertir-3d.md`). Si no se pudo convertir, o es DWG, Revit, SketchUp o ZIP, se guarda el original y la pieza se dibuja con sus medidas reales y la forma genérica.
- L-6 Guardar dos veces la misma opción deja un solo producto.
- L-7 Soltar un producto cerca de un muro lo deja apoyado de espalda en él. Queda como propuesta, igual que cualquier otro cambio, y se puede deshacer.
- L-8 Una medida supuesta se ve con ≈ en el plano.
- L-9 Sin clave de Firecrawl siguen funcionando la librería, las piezas genéricas y Poly Haven, y el buscador dice que falta conectar internet.

## Quién no puede

Quien no es de la organización no ve nada. Quien solo mira (`viewer`) puede ver la librería, pero no buscar afuera, guardar, quitar ni poner en el plano: recibe 403. Los agentes de `agent_role` no ven las búsquedas.

## De dónde sale cada dato

| Dato | Origen |
|---|---|
| Medidas, nombre, marca | texto de la página del producto; se guarda la frase de donde salió |
| Foto | la que el sitio declara como imagen del producto |
| Archivo 3D | enlace de descarga publicado en esa página, o Poly Haven |
| Licencia | `manufacturer` para lo del fabricante (por confirmar), `CC0` para Poly Haven |

## Si se repite, van dos a la vez o falla a la mitad

Guardar es único por `source_key`. Los archivos se suben primero y el producto se crea al final: si se corta, queda un archivo suelto, nunca un producto a medias. Cada búsqueda aparta su costo antes de salir y respeta el tope diario.

## Fuera de esta parte

Convertir DWG o Revit a GLB. Precios y stock. Las pantallas. Conectar los archivos 3D al visor (`packages/scene-view`), que es del Orquestador B.
