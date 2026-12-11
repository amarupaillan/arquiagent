# Aprendizajes

Errores que se repitieron y cómo evitarlos. Lo actualiza quien revisa cada PR (humano o agente). Los agentes lo leen antes de empezar un paquete.

Formato: `- AAAA-MM-DD · área · qué pasó · regla para la próxima vez`.

- 2026-12-09 · CAD · CADCraft v0.21.0 pierde XDATA al exportar DXF (W06) · no asumir que una herramienta conserva los IDs: probar ida y vuelta antes de depender de ella.
- 2026-12-09 · docs · `cadcraft-cli mcp --headless` no existe en v0.21.0 · verificar flags contra la versión fijada, no contra `main` del repo externo.
- 2026-12-11 · PDF · pdfplumber da `x0, y0, x1, y1` de una línea como caja ordenada: pierde el sentido del trazo y espeja las diagonales, y las pruebas con muros solo horizontales y verticales no lo ven (W31) · leer los extremos de `pts` (ya con Y hacia abajo) y probar siempre una diagonal además de la L de D31.
- 2026-12-11 · seguridad · `RLIMIT_AS` no se aplica en macOS y hoy los workers corren en el Mac (D46): un límite de memoria solo con `RLIMIT_AS`, con la prueba saltada fuera de Linux, no protegía nada en producción (W31) · todo subproceso que analiza entrada no confiable lleva también un vigía de memoria residente, entorno mínimo (sin `DATABASE_URL` ni claves) y pruebas de límites que corren en macOS.
- 2026-12-11 · seguridad · `Popen.communicate()` (y `capture_output=True`) guarda toda la salida del hijo en la memoria del padre: un PDF hostil hace que pdfminer escriba avisos sin fin por stderr y el que se llena es el worker, no el hijo acotado (300 MB de stderr llevaron el worker a 1 GB) (W31) · con entrada no confiable, leer stdout con tope y guardar solo el final de stderr (ver `pdf_import/sandbox.py`), y probarlo con un hijo que inunda la salida.

## Integración de PR (2026-12-09, primera ronda de merges W02–W13)

- 2026-12-09 · git · Cuatro PR (#2, #4, #6, #7) chocaron con `main` en los mismos archivos: `versions.lock.md` y `pnpm-workspace.yaml`, porque cada paquete agrega su sección al final · al resolver, **conservar ambos lados** (nunca borrar la sección del otro paquete) y mantener las secciones en orden de paquete (W01, W02, …). Agregar tu sección en la posición de tu número, no al final.
- 2026-12-09 · git · Convención del repo: **merge de `main` hacia tu rama** (commit de merge), nunca rebase ni `push --force` sobre una rama ya publicada.
- 2026-12-09 · pnpm · `pnpm-lock.yaml` se fusionó sin conflicto aparente pero quedó roto (`Broken lockfile: no entry for 'next@16.5.1…'`) · después de **todo** merge correr `pnpm install --frozen-lockfile`; si falla, `pnpm install --fix-lockfile` y volver a verificar con `--frozen-lockfile`. Nunca editar el lockfile a mano.
- 2026-12-09 · pnpm · `main` tiene política de cadena de suministro en `pnpm-workspace.yaml` (`blockExoticSubdeps`, `trustPolicy: no-downgrade`, `trustPolicyExclude`) · al resolver conflictos en ese archivo, conservarla siempre. Una dependencia nueva que la viole se discute en el PR; no se relaja la política para que pase.
- 2026-12-09 · CI · El workflow `Security` (gitleaks, semgrep, osv-scanner) entró a `main` después de que W06 y W10 ya estaban escritos, y `main` quedó en rojo: 8 hallazgos de semgrep en `plan-core` y `spikes/s1-cadcraft` · antes de abrir un PR, correr localmente el mismo semgrep del workflow (`uvx semgrep@1.188.0 scan` con las mismas reglas y exclusiones). Si un check falla, comprobar primero si el hallazgo está en tu diff o ya venía de `main`; lo que viene de `main` se arregla en un PR aparte, no dentro de tu paquete.
- 2026-12-09 · seguridad · Patrones que semgrep bloquea y cómo escribirlos bien: no construir `RegExp` desde variables (usar `startsWith` + regex literal); no escapar HTML/SVG con cadenas de `.replaceAll` (usar una sola `replace` con mapa de caracteres); `sha1` solo con `# nosemgrep: <regla>` y motivo cuando es un identificador (p. ej. blob de git), nunca para seguridad. Todo `# nosemgrep` lleva el id de la regla y la razón.
- 2026-12-09 · uv · Cada `pyproject.toml` con `[tool.uv]` lleva `exclude-newer = "7 days"` (enfriamiento de dependencias). Si una dependencia fijada es más nueva, eximirla puntualmente con `exclude-newer-package = { paquete = false }` y regenerar `uv.lock`.
- 2026-12-09 · deps · osv-scanner marcó `orjson 3.13.0` (PYSEC-2026-4403..4406) en `spikes/s6-raven/uv.lock` · actualizar a una versión corregida antes de mergear; revisar `osv-scanner` también en los `uv.lock` de spikes.
- 2026-12-09 · tests · Las pruebas del spike S4 fallan sin el binario `sculta` (`sculta not found: set SCULTA_BIN…`) · las pruebas que dependen de binarios externos deben **saltarse con motivo** (`pytest.skip`) cuando falta el binario, y el PR debe decir qué no se verificó.
- 2026-12-09 · proceso · Paquetes que dependen de PR sin mergear se construyeron sobre esas ramas · cuando la dependencia entra a `main`, hacer merge de `main` en tu rama de inmediato y volver a correr todo; no seguir construyendo sobre una versión vieja de la dependencia.
- 2026-12-09 · proceso · Un mismo PR (#4) tuvo dos resoluciones de conflicto en paralelo · un PR, un solo agente resolviendo a la vez.

## Segunda ronda (2026-12-11: W11, W15, W17, W31)

1. **Las decisiones del dueño ya están tomadas.** Lee `docs/DECISIONS.md` D26–D43 antes de preguntar. No vuelvas a abrir una pregunta que ya tiene respuesta ahí.
2. **Un PR que espera una decisión no se reintenta en bucle.** Si de verdad falta una decisión nueva, déjala en el PR, responde `PAQUETE_EN_ESPERA` con una línea de motivo y termina. En la primera ronda, tres agentes repitieron 40 turnos sin cambios y gastaron cuota sin avanzar.
3. **Nada de ramas apiladas (D27).** Un paquete parte de `main` con sus dependencias ya mergeadas. Si tu rama trae código de otro PR que ya entró a `main`, haz merge de `origin/main` antes de seguir.
4. **Migraciones de Supabase sin `ALTER ROLE`.** Supabase migra con un rol sin superusuario y, desde Postgres 16, `ALTER ROLE ... NOSUPERUSER/NOBYPASSRLS` exige superusuario incluso para quitar el atributo (SQLSTATE 42501). Verifica los atributos con una consulta a `pg_roles` y lanza error si están mal. Lo mismo con `ALTER TABLE storage.*`: esas tablas son de `supabase_storage_admin` (42501 "must be owner of table objects"); `storage.objects` ya trae RLS activo, así que se verifica `relrowsecurity` en vez de activarlo. Las políticas y los grants sobre `storage.objects` sí funcionan.
5. **No busques datos reales en internet para validar** (planos, PDF de terceros). Usa casos sintéticos con verdad conocida; la validación real se hace con proyectos del arquitecto (D32).
6. **Reloj desfasado.** El 2026-12-11 el reloj del Mac de desarrollo estaba ~33 h atrasado respecto de GitHub y PyPI. Antes de diagnosticar un error de `exclude-newer` o de antigüedad mínima, compara `date -u` con la cabecera `Date` de `https://api.github.com`.

