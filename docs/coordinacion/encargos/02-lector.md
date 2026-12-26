# Encargo: Lector de planos

- **Chat:** "Integration session B importer" → **Lector de planos**. Rama `claude/focused-shannon-ujd3jr`; cuando tu trabajo de hoy esté en `main`, una rama nueva desde `main`.
- **Meta de Amaru:** el papá sube un plano complejo (colegio, hospital) y queda convertido en componentes. Leer todo el plano es "lo más potente" de la app. Lo que no se entiende se pregunta.

## Contexto que necesitas

- Tu traspaso `docs/handoff/importador-planos-reales.md`: ahí está lo que falta.
- `services/cad-worker/src/cad_worker/plan_import/CONTRATO.md`.
- Tu `b8dcc52` ya está listo para el Integrador. No esperes: sigue en tus carpetas.

## Tus carpetas

`services/cad-worker/**`, `apps/web/lib/imports/**`, `apps/web/components/plan/import/**` y sus pruebas.

## Pasos

1. **Puntaje.** Para Plano A y Plano B, una lista de lo que de verdad hay en la hoja, hecha mirando el PDF: muros, puertas, ventanas, pilares y equipos, por zona. Solo números y tipos, sin datos del cliente. Un comando que lea el plano y diga cuánto calzó.
2. **Equipos con nombre.** Hoy casi todos salen como "Equipo". Lee los códigos y el listado que trae el plano y deja cada equipo con su tipo.
3. **Indicaciones.** Cada texto del plano queda unido a su pieza. El que no se pueda unir sale como pregunta al arquitecto, no se bota.
4. **Lo que falta:** muros diagonales cortos, fachadas de vidrio, frentes de mesón que salen como muros, peldaños que salen como equipos.
5. Cada arreglo con su prueba hecha con un dibujo inventado, como hasta ahora.

## Terminado cuando

En los dos planos, 9 de cada 10 muros, vanos y equipos quedan bien según tu puntaje, y todo lo dudoso sale como pregunta. Si el número no se alcanza, di cuál alcanzaste y qué lo frena.
