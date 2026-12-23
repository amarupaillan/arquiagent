# Recorrido automático: de importar a cotizar

Un programa usa la app como una persona, con el tamaño del iPad, sobre la demostración. **No sale a internet, no usa claves y no toca datos reales.** La IA contesta siempre lo mismo: esto prueba que la app funciona, no que la IA entienda.

```sh
pnpm --filter @arquiagent/web tour            # todo, cerca de 2 minutos
pnpm --filter @arquiagent/web tour -g "0\."   # un tramo
```

Necesita `uv sync --all-packages` (lee planos y escribe PDF y DXF), Sculta (`SCULTA_BIN`, para la maqueta) y el navegador de Playwright. Con otro Chromium ya instalado: `TOUR_BROWSER=/ruta`. Lo que falla deja una captura en `apps/web/test-results/tour/`.

## Qué recorre

| Tramo | Qué hace                                                                                                                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------- |
| 0     | Plano de CAD en PDF y en DXF → medidas y equipos correctos → aceptar → maqueta → equipos en la cotización → precio con IVA |
| 1     | Foto del croquis → propuesta → "corre la puerta 50 cm" → pregunta el lado → aceptar → recargar → cotización de esa versión |
| 2     | "No era eso" y deshacer                                                                                                    |
| 3     | Un equipo de la librería llega al plano y a la cotización                                                                  |
| 4     | Maqueta: entrar, ver entera, pasar a Render                                                                                |
| 5     | PDF y DXF del plano, elevaciones, cortes y fabricación                                                                     |
| 6     | Comparar dos versiones                                                                                                     |
| 7     | Un precio cambia el total. El PDF y el Excel se crean                                                                      |
| 8     | Contestar una pregunta y ver los avisos                                                                                    |
| 9     | Las ocho pantallas del menú abren sin salirse de la pantalla, con el iPad acostado y parado                                |

El plano de CAD es inventado (muestra `cocina_l` de `services/cad-worker/tests/cad_samples`).

## Qué no prueba

El lápiz, la voz, la IA de verdad, Safari, el inicio de sesión, los permisos de la base, hacer un render, ni que el PDF **se vea** bien: revisa que se cree. Para eso está `ipad-15-minutos.md`.
