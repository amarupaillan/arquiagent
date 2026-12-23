# migrations/

Migraciones de Postgres en orden de nombre. Se aplican en este orden y no se editan una vez publicadas.

1. `20261209120000_schema.sql`: roles base, tipos enum, todas las tablas de DATA_MODEL con sus índices y `check`.
2. `20261209120100_triggers.sql`: inmutabilidad de revisiones, aprobación, obsolescencia, licencia, coherencia de organización y guarda de membresía propia.
3. `20261209120200_rls.sql`: helpers de autorización, grants explícitos por columna, políticas RLS y vistas de costos.
4. `20261209120300_agent_role.sql`: permisos y políticas de `agent_role` (arquiagent-mcp).
5. `20261209120400_storage.sql`: buckets privados y políticas de `storage.objects`.
6. `20261211120000_architect_settings_storage_limits.sql` (W11): el arquitecto actualiza solo `project.settings` (D34) y el bucket `sources` acepta hasta 50 MB y solo PDF, PNG, JPEG, WEBP, DXF y DWG (D35).
7. `20261211121000_operator_project_delete.sql` (W11): el operador también borra proyectos de su organización (D34), además del admin.
8. `20261211220000_sketch_flow.sql` (D51): el arquitecto crea sus planos, la lectura del croquis se guarda como propuesta con la sesión de la persona y `learned_note` guarda lo que le enseña a la IA.
9. `20261211233127_architect_plain_projects.sql` (D51): los planos que crea el arquitecto nacen sin cliente, dirección ni fase.
10. `20261222100000_levanta_schema.sql`: esquema `levanta` (app de levantamiento) con las piezas y sus versiones, sobre las mismas cuentas y membresías.
11. `20261222100100_levanta_plan_link.sql`: qué plano de ArquiAgent salió de qué levantamiento.
12. `20261222100200_levanta_storage.sql`: bucket privado `levanta` y sus políticas.
13. `20261222110000_library.sql`: librería de productos (nombre, familia, foto, medidas con su fuente), sitios que el arquitecto permite y búsquedas guardadas.
14. `20261222120000_library_fixes.sql`: borrar la cuenta de quien creó un producto confirmado, reglas sin revisar y RLS en `private.agent_org_binding`.
15. `20261222130000_correction.sql`: qué se pidió, qué entendió la IA y cómo terminó.
16. `20261222140000_project_trash.sql` (D57): papelera de planos, `project.trashed_at` y `trashed_by`.
17. `20261222160000_quote_line.sql`: precios puestos a mano en la cotización de cada plano.
18. `20261222170000_library_tags.sql`: etiquetas de la librería y componentes propios (`tag`, `component` y `build` en `catalog_item`). Lo de marca no se modifica.
19. `20261223120000_sources_dwfx_svg.sql`: guardar planos DWFx y SVG de CAD.
20. `20261223160000_levanta_scan.sql` (D61): escaneos de Levanta v2, versiones de escala, lo que armó la IA y equipos vistos. El trabajo `scan.reconstruct` y las funciones del worker.

Hasta la 16 están aplicadas en el proyecto alojado (2026-12-22). De la 17 a la 20 **no**: ver `docs/partes/lista-y-cotizacion.md`, `docs/partes/libreria-etiquetas.md` y `docs/handoff/levanta-v2.md`. `20261223150000` es de las cuentas de proveedores, en otra rama. La fecha `20261222150000` está reservada para las cuentas de proveedores.

Una migración nueva va con marca de tiempo posterior y su prueba en `../tests/`. Ver `../README.md`.
