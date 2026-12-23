# Chat según el modo, muros desde la maqueta y render

Rama `maqueta-y-render`, desde `integracion-2d-3d`. Pedido del dueño del 2026-12-22, después de probar esa rama.

## Qué se pidió

1. Con la maqueta abierta, el chat contestaba como si solo existiera el plano. Cada pedido va al asistente del modo abierto.
2. Pedir un muro en la maqueta lo crea o lo corre, y el plano queda igual de actualizado: hay un solo modelo.
3. Modo Render y botón Renderizar.
4. El render no puede verse hecho con IA: luz real, materiales reales, sin filtros de color. Las fotos se hacen en el equipo, sin servidores ni programas aparte.

## Criterios

- AC-1 "Agrega un muro a 1,50 del de la derecha", con la maqueta abierta, propone el muro; se ve en azul en la maqueta y también en el plano. También mirando la maqueta en diagonal; si dos muros quedan igual de a la derecha, pregunta cuál y conserva la medida.
- AC-2 "Corre el muro del fondo 30 hacia el fondo" lo corre. "Súbelo" no: un muro no se corre hacia arriba.
- AC-3 "Renderiza", desde cualquier modo, abre el render. "Saca una foto" lo abre y saca la foto. Ninguna de las dos llega a quien lee el plano.
- AC-4 Lo que la maqueta o el render no entienden, y no habla del plano, lo contestan ellos. Queda un botón para mandárselo igual a la IA.
- AC-5 Con un cambio sin aceptar no se saca la foto, y se dice. Una foto siempre es de una versión guardada.
- AC-6 Cada foto queda en `fotos/<organización>/<plano>/<foto>/` con `foto.jpg`, `plano.json`, `maqueta.json` y `datos.json`. El plano sale de la base, no de la pantalla. Si el plano cambia después, la foto lo dice.
- AC-7 Nadie ve ni guarda fotos de un plano de otra organización: recibe 404.
- AC-8 Si el equipo no tiene WebGPU, o su tarjeta gráfica no puede con la foto, sale una foto rápida (la vista en vivo) y se avisa.

## Cómo está hecho

- **Vista en vivo** (`scene-view/src/studio.ts`): three.js, con los mismos sólidos de la maqueta. Cielo HDRI, luz de los paneles con sombras, una lectura de la luz del recinto y curva AgX. Lentes de 24, 28 y 35 mm a 1,50 m de altura.
- **Foto** (`scene-view/src/photo.ts`): sigue la luz rayo por rayo en la tarjeta gráfica (`three-gpu-pathtracer`) y limpia el grano con Intel Open Image Denoise. 1920 px en unos 50 segundos en el Mac M2.
- **Sin React Three Fiber:** la escena la comparten la vista en vivo y la foto, y three.js solo alcanza. Es una dependencia menos.
- **Personas y ambiente con IA:** punto de extensión en `apps/web/components/scene/ambience.ts`. Devuelve una lámina transparente que va encima; no puede cambiar la foto. No hay nada conectado.
- **Materiales y cielo:** `apps/web/public/estudio/`, con autores y licencias en `LICENCIAS.md`.

## Lo que falta

- Probar en el iPad. La foto buena pide WebGPU (iPadOS 26 o posterior) y una dirección con candado (https); sin eso sale la rápida.
- Los equipos son piezas con medidas correctas y forma genérica. Los modelos reales vienen de la librería de equipos: la rama `libreria-equipos` (917ed39) ya entrega `placeModels`, con su contrato en `docs/partes/libreria-contrato.md` de esa rama. Falta cargar esos GLB en la maqueta, en el render y en la foto.
- Las terminaciones ya no se guardan en el navegador (P8): van en el plano desde la rama `maqueta-materiales-pisos` (`docs/partes/materiales-y-pisos.md`).
