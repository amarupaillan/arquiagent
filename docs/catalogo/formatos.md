# Qué formatos acepta la librería

Estado al 26 de diciembre de 2026. **Abre**: se ve en la maqueta. **Parcial**: se ve o se usa con un límite. **No abre**: se dice en pantalla por qué y qué sirve. El original se guarda siempre que la librería lo acepta.

La lista que usa la app es `apps/web/lib/library/formats.ts`: de ahí salen el botón, los motivos de rechazo y la explicación en pantalla. Una prueba comprueba que diga que abre solo lo que el convertidor abre.

## 3D

| Formato | Estado | Detalle |
|---|---|---|
| GLB | Abre | Se usa tal cual, si no necesita un decodificador aparte (Draco, Meshopt, KTX2) |
| GLTF | Parcial | Abre si trae todo adentro. Si sus datos están en otros archivos (`.bin`, fotos), se guarda y se pide el GLB |
| STEP, STP | Abre | Con su unidad y sus colores |
| IGES, IGS | Abre | Con su unidad y sus colores, si los trae |
| FBX | Abre | Con su unidad. Sin fotos de textura. No lee versiones muy antiguas: binario anterior a 6.4 ni texto anterior a 7.0 |
| DAE | Abre | Con su unidad y su lado de arriba. Sin fotos de textura. Si no dice su unidad, no se toman medidas |
| DWG | Parcial | Abre lo que tiene volumen. Avisa si se perdieron partes o si no dice su unidad |
| OBJ, STL, 3DS | Parcial | Se ven, pero el formato no dice su unidad: no se toman medidas. STL no trae colores |
| DXF | Parcial | Igual que el DWG. Lee caras, mallas y sólidos, en texto o binario. Si viene cortado, avisa que le faltan partes o lo rechaza |
| IFC | No abre | Pendiente: hay lector gratuito (`web-ifc`) y va en un proceso aparte |
| SKP | No abre | Se guarda. Es un formato cerrado de SketchUp. Sirve STEP o DWG 3D |
| RFA | No abre | Se guarda. La geometría solo la lee Revit. Sirve STEP o DWG 3D |
| RVT | No abre | No se guarda: es un proyecto completo, no un equipo |

## 2D y ficha

| Formato | Estado | Detalle |
|---|---|---|
| PDF | Parcial | Se guarda como ficha y llena medidas y conexiones si nombra el modelo. Uno escaneado se guarda sin leerlo |
| JPG, PNG, WEBP | Abre | Fotos del equipo |
| DWG o DXF plano | Parcial | En la ficha del equipo se elige cuál de sus vistas es la de arriba (`docs/partes/simbolo-2d.md`). Pendiente: dibujarla en los planos |
| SVG | No abre | Pendiente: símbolo en la planta |
| HEIC | No abre | Se pide como JPG |
| ZIP | Abre | Se reparte lo que trae. RAR y 7Z no se abren |

Esta tabla es de los equipos de la librería. Los planos entran por otro camino (`docs/handoff/importar-pdf-cad.md`).

## Cómo se probó

Cada formato que abre tiene su prueba en `packages/model-convert/tests/` con medidas, posición y sentido de las caras. El IGES es nuestro horno de prueba escrito con OpenCASCADE; GLTF, STL, 3DS y DAE se arman en la prueba. **Falta probar IGES, STL, 3DS, DAE y GLTF con archivos reales de un fabricante.** De DWG sí se probaron 155 reales. De DXF no hay ninguno real: se probó con archivos nuestros, y con 2.420 sólidos de esos DWG pasados a la forma escrita que usa el DXF hasta 2010. Uno quedó con una cara menos.
