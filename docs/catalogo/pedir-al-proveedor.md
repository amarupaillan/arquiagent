# Qué pedirle a cada proveedor

Un correo por marca, con la lista de códigos que nos interesan. Lo que está entre corchetes se cambia.

## El correo

**Asunto:** Archivos técnicos de sus equipos para nuestros proyectos

> Hola, [nombre]:
>
> En [empresa] diseñamos cocinas industriales y especificamos sus equipos en nuestros proyectos. Para dibujarlos con sus medidas y conexiones correctas necesitamos los archivos de los equipos de la lista adjunta.
>
> Por cada código, por favor:
>
> 1. **Ficha técnica en PDF**, con medidas, peso y conexiones: agua, desagüe, gas, electricidad y extracción. Si tienen el plano de instalación con la ubicación de cada conexión, inclúyanlo.
> 2. **Modelo 3D en STEP** (.step o .stp). Si no lo tienen, sirve un DWG con sólidos 3D y, si tampoco, FBX.
> 3. **Símbolo 2D en DWG o DXF**: planta, frente y costado.
> 4. **Dos o tres fotos** del equipo, en JPG o PNG.
>
> Si además tienen el archivo IFC o el de Revit (.rfa), mándenlo también, junto con los anteriores.
>
> Dos cosas que nos ayudan mucho:
>
> - Una carpeta por tipo de equipo y el código en el nombre de cada archivo. Por ejemplo: `Hornos/ABC-101.step` y `Hornos/ABC-101.pdf`.
> - El catálogo vigente, en Excel o PDF, con código, descripción, medidas y conexiones.
>
> Por último, ¿nos confirman por escrito que podemos usar estos archivos en nuestros proyectos y presentaciones, y convertirlos a otros formatos para verlos en nuestro programa? No los vamos a revender ni a publicar sueltos.
>
> Si pesan mucho, un enlace para descargarlos está perfecto.
>
> Gracias,
> [nombre, cargo y teléfono]

## En inglés

**Subject:** Technical files of your equipment for our projects

> Hello [name],
>
> At [company] we design commercial kitchens and specify your equipment in our projects. To draw it with the right dimensions and connections, we need the files for the models in the attached list.
>
> For each model, please send:
>
> 1. **Spec sheet in PDF**, with dimensions, weight and connections: water, drain, gas, electrical and exhaust. If you have a rough-in drawing that locates each connection, please include it.
> 2. **3D model in STEP** (.step or .stp). If not available, a DWG with 3D solids, or else FBX.
> 3. **2D symbol in DWG or DXF**: plan, front and side views.
> 4. **Two or three photos**, in JPG or PNG.
>
> If you also have the IFC or Revit (.rfa) file, please send it along with the others.
>
> Two things that help us a lot:
>
> - One folder per type of equipment, with the model number in each file name. For example: `Ovens/ABC-101.step` and `Ovens/ABC-101.pdf`.
> - Your current catalog, in Excel or PDF, with model, description, dimensions and connections.
>
> Finally, could you confirm in writing that we may use these files in our projects and presentations, and convert them to other formats to view them in our software? We will not resell them or publish them on their own.
>
> If the files are large, a download link is fine.
>
> Thank you,
> [name, position and phone]

A quién escribirle en 21 marcas y sitios está en `los-50-con-3d.md`, en la tabla de contactos.

## Si solo pueden mandar una parte

En este orden. Con lo primero el equipo ya se puede poner en un plano.

| Prioridad | Archivo | Para qué sirve |
|---|---|---|
| 1 | Ficha técnica en PDF | Medidas y conexiones. Sin 3D, el equipo se ve con una forma genérica de su tamaño |
| 2 | 3D en STEP | Se ve el equipo real en la maqueta y en el render. Trae su unidad de medida |
| 3 | 3D en DWG | Lo mismo, si trae volumen. Muchos DWG son solo un dibujo plano: conviene preguntarlo |
| 4 | Símbolo 2D en DWG o DXF | El dibujo del fabricante en la planta |
| 5 | Fotos | Para reconocer el equipo en la librería |

## Lo que conviene evitar

- **Solo Revit (.rfa).** Se guarda, pero la app no puede leer su forma. Hay que pedir también STEP o DWG 3D.
- **OBJ, STL o 3DS sin ficha.** Se ven, pero no dicen en qué unidad están, así que no sabemos cuánto mide el equipo.
- **PDF escaneado.** Se guarda, pero la app no lee sus datos.

## Cuando lleguen

Guarde el correo donde dan el permiso: la app pide quién lo dio y en qué fecha antes de cargar los archivos de una marca. Después, arrastre la carpeta a **Librería › Proveedores › Ya tengo los archivos**.

Hoy la app todavía no usa el DXF, el IFC ni el catálogo en Excel. Igual conviene pedirlos ahora, para no escribirle dos veces al proveedor. Qué se abre hoy: `docs/catalogo/formatos.md`.
