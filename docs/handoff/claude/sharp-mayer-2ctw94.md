# Traspaso: Diseño (`claude/sharp-mayer-2ctw94`)

Actualizado: 2026-12-26. Parte de `main` (`deefe24`). Sin PR. El rediseño ya está en `main`.

**Encargo 13, parte E:** la primera entrega entró con el #75; esta rama suma la librería. La app explica qué archivo va en cada lugar. Inventario, patrón y lo que falta: [qué subir](../../diseno/que-subir.md).

**En curso (encargo 13, parte F): pantallas de proyectos, etapa 1.** Van sobre `claude/proyectos-etapa-1` (Rendimiento), que tiene que entrar antes a `main`.

- Páginas: `/planos` (proyectos arriba, sueltos abajo), `/planos/nuevo` (elegir "Plano suelto" o "Proyecto"; `?proyecto=<id>` crea adentro), `/planos/proyecto/nuevo`, `/planos/proyecto/[id]`, y los proyectos en la papelera. Componentes en `components/folders/`.
- Sin la migración `20261226120000_folders.sql` la app sigue como antes: `myFolders()` da `null` y no se ofrece "Proyecto".
- La pantalla antigua "Proyectos" ahora se llama "Planos (operador)".
- La demo no deja mandar un proyecto a la papelera (su usuario es arquitecto). Se probó abriendo ese bloqueo solo en local.
- Sin probar: base real, iPad de verdad y e2e.

## Objetivo

Que cualquiera pueda usar la app. Pedido original: [`docs/diseno/encargo-original.md`](../../diseno/encargo-original.md). Encargo actual: `docs/coordinacion/encargos/10-diseno.md`, en la rama `coordinacion`.

## Hecho

- [Auditoría](../../diseno/auditoria.md): 25 problemas por gravedad, y los graves repetidos en la app integrada.
- [Plan](../../diseno/plan.md): reordenado por gravedad y revisado contra la meta nueva.
- [Skills](../../diseno/skills.md) revisadas e instaladas solo en la nube.

- **Aspecto nuevo en toda la app** (pedido de Amaru del 24): logo en vectores, letras, estilo de plano técnico en negro, con degradado de grano como acento. Todo en [sistema visual](../../diseno/sistema-visual.md).
- **Negro o blanco** en toda la app, con un botón (`lib/theme.ts`, `components/theme-button.tsx`).
- **PDF y DXF preguntan "¿Va con el cambio o sin él?"** (D53): `versionToExport` en `lib/plans/store.ts`, `components/plan/export-button.tsx`.

## Falta

1. Cerrar "¿Lo dejo ahí?" en el asistente cuando el cambio ya se aceptó.
2. Seguir el [plan](../../diseno/plan.md) pantalla por pantalla, desde el paso 2.
3. Verlo en el iPad de verdad, con lápiz. En la nube se probó con Chrome del tamaño de un iPad.

## Al unir con otras ramas

- **Colores:** `text-white` pasó a `text-on-ink`, y `bg-white` a `bg-field` o `bg-sheet`. Una pantalla nueva que traiga los antiguos se ve mal sobre oscuro.
- **Planos:** el dibujo es blanco sobre negro. Usa los colores del sistema (`--ink`, `--sheet`), nunca fijos.
- **Botón principal:** clase `acento`, en vez de `bg-ink`.
- **`workspace.tsx` y `properties.tsx`** (Maqueta): solo cambian clases, dos datos de `ExportButton` y una importación.
- **`import/`** (Lector y Rendimiento): solo cambian clases.
- Salieron `tintOf` y su prueba: las portadas ya no llevan color.

## Para las otras sesiones

- **Componentes:** la ficha de la pieza está dibujada en el plan. Lo principal: una sola lista de partes, no dos. También le toca que tocar la hoja o el arco elija la puerta.
- **Instalaciones:** agua, gas, electricidad y ventilación van en la ficha del muro.
- **Todas:** no sumen botones a la cabecera de la mesa.

## Al unir

En el choque de `docs/contexto/reglas-y-contexto-amaru.md` se dejó el texto de la integración. El que recibió esta sesión quedó en `docs/diseno/encargo-original.md`.

## Cómo repetir la auditoría

`pnpm --filter @arquiagent/web demo:seed` y después `pnpm --filter @arquiagent/web demo`. No necesita claves.
