# Contrato: lo que recibe el render (foto y video)

Dueña: Render (`una rama de pruebas ya borrada`). Desde 2026-12-23. Cambiarlo exige un aviso en `../avisos.md`.

El formato no depende del motor. Quien lo usa llama a `sceneBundle` de `packages/scene-render/src/bundle.ts` y no arma el paquete a mano.

```ts
const bundle = await sceneBundle(plan, scene, {
  camera: { position: { x, y, z }, target: { x, y, z }, lens: 24 },
  walk,                 // solo para video
  width: 1920, height: 1080, samples: 1024,
  photograph,           // lee acero-color.jpg, etc.
  models,               // los GLB de la librería, por producto
});
const block = packBundle(bundle);
```

## Ejes y unidades

Metros. `x` hacia la derecha del plano, `y` hacia arriba, `z` hacia abajo del plano. Son los de la vista en vivo: la cámara de `StudioCamera` sirve tal cual. El plano sigue en milímetros.

## Escena

- Sale de `plan` (versión guardada) y `scene` (terminaciones). La forma la arma `scene-core`, no la pantalla.
- **Luces:** las de `plan.lights`. Una luz es una superficie que brilla, con `radiance` y ángulo.
- **Productos:** GLB con su matriz de 16 números, columna por columna. Conservan sus propios materiales. Las luces que traiga el archivo se borran.
- **Lo que no pasa:** el nombre del plano y el del cliente.

## Cámara de la foto

`position`, `target` y `lens` (milímetros, para una película de 36 mm en el lado más largo; de 8 a 200).

## Recorrido del video

```ts
walk: {
  fps: 24,
  points: [
    { at: 0, position: {…}, target: {…}, lens: 20 },
    { at: 2, position: {…}, target: {…}, lens: 20 },
  ],
}
```

- `at` es el segundo. El primero es 0 y cada uno es mayor que el anterior.
- La cámara pasa por todos los puntos con movimiento suave, y parte y termina quieta. En cada eje, nunca se sale de los valores de dos puntos seguidos. Aun así, entre dos puntos puede cortar una esquina: **que no atraviese un muro lo revisa quien arma el recorrido.**
- La altura normal de una persona es `y` = 1,6.
- Aparte de `walk`, hay que mandar `camera`: dice en qué recinto se ponen las luces supuestas.
- La exposición se mide una vez para todo el video.

Límites: de 2 a 100 puntos, 120 segundos, de 1 a 60 cuadros por segundo, lado de 64 a 3840.

## Qué devuelve

Foto: JPEG. Video: MP4 H.264, sin sonido.

La puerta de Modal (`door.py`) rechaza por ahora los paquetes con `walk`, porque el tope de gasto de la app solo cuenta fotos. El video se prueba con `python -m render_worker.cli paquete --out video.mp4`.
