# viewer

Página estática three.js 0.187.0 (pin exacto en `package.json`, instalación con pnpm, sin CDN).

- `index.html` y `main.js`: cargan `../out/scene.glb`, listan las partes por su nombre estable y ocultan `ceiling_01` con un checkbox. Escriben `data-status` en el `body` para pruebas headless.
- `check-load.mjs`: carga el GLB con `GLTFLoader.parse` en Node y falla si no hay meshes.
- Instalación: `corepack pnpm@12.29.0 install --ignore-workspace` (standalone, fuera del workspace raíz).

Ver `../README.md`.
