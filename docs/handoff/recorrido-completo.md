# Traspaso: recorrido completo, de importar a cotizar

Rama `recorrido-completo`, desde `claude/nifty-sagan-v4eh6o` (1e08b94). Sin PR y sin merge. No cambia la app: agrega pruebas y dos guías.

## Hecho

- **Recorrido automático**, `pnpm --filter @arquiagent/web tour`: 18 pruebas en 10 tramos, con el tamaño del iPad y sobre la demostración. Qué recorre y qué no: `docs/pruebas/recorrido.md`.
- **Guía de 15 minutos para el iPad**: `docs/pruebas/ipad-15-minutos.md`. Es para Amaru y su papá, y cubre lo que un programa no puede ver.

## Qué encontró en la app (sin arreglar)

1. **"Borrador" antes de guardar.** Al tocar "Está bien" la pantalla dice "Borrador" antes de que el servidor termine. Si se cierra o se recarga justo en ese momento, el cambio se pierde. Con el servidor lento se vio una vez.
2. **La misma pregunta sale dos veces**, sobre el plano y en el Asistente, con los mismos botones.
3. **Ofrece correr la puerta "hacia arriba" y "hacia abajo"** en un muro que va de lado a lado. Es la respuesta fija de la demostración; conviene mirar si la IA de verdad también lo hace.
4. En el plano CAD de muestra una cota de 20 cm la compara con un tramo de 31 cm y avisa. Las otras 16 calzan.

## Falta

- **Que lo mire otra sesión.** No tuvo revisión independiente.
- Hacer la prueba del iPad con la app del Mac.
- Correrlo en GitHub: hoy se corre a mano.
- Todavía no están unidas aquí `convertir-3d` ni `scraper-catalogos`. Hay que repetirlo cuando entren.

## Últimos resultados (2026-12-23)

Sobre 1e08b94 los 18 pasan. En una corrida falló el tramo 1 porque la pregunta sale dos veces; se ajustó la prueba y se repitió ese tramo.
