# Aprendizajes

Errores que se repitieron y cómo evitarlos. Lo actualiza quien revisa cada PR (humano o agente). Los agentes lo leen antes de empezar un paquete.

Formato: `- AAAA-MM-DD · área · qué pasó · regla para la próxima vez`.

- 2026-12-09 · CAD · CADCraft v0.21.0 pierde XDATA al exportar DXF (W06) · no asumir que una herramienta conserva los IDs: probar ida y vuelta antes de depender de ella.
- 2026-12-09 · docs · `cadcraft-cli mcp --headless` no existe en v0.21.0 · verificar flags contra la versión fijada, no contra `main` del repo externo.
