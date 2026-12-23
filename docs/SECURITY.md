# Seguridad de ArquiAgent

Plan de seguridad para el piloto: **2 a 3 usuarios internos** (el dueño, el arquitecto y quizá una persona más). El riesgo principal no son usuarios hostiles: son **claves filtradas, gasto descontrolado en APIs/GPU, planos de clientes expuestos y agentes con demasiados permisos**. Este documento prioriza eso. Complementa `docs/PLAN.md` A15.

## 1. Qué protegemos y de qué

| Activo | Amenaza realista | Control principal |
|---|---|---|
| Planos y datos de clientes | Bucket público, URL compartida, preview de Vercel abierta | Buckets privados + URL firmadas cortas; previews protegidas |
| Claves (Supabase, Anthropic, Deepgram, Runpod, Firecrawl) | Commit accidental, pegarlas en un chat, `NEXT_PUBLIC_` mal usado | gitleaks en CI, secretos solo en Vercel/GitHub/`.env.local`, rotación |
| Dinero (APIs de IA, GPU) | Bucle de reintentos, endpoint abusado, agente que lanza GPU | Topes en `cost_ledger`, límite por usuario y día, lote aprobado |
| La base de datos | Política RLS faltante, `service_role` en el navegador | RLS en todas las tablas, tests por política, advisors de Supabase |
| El repo y el Mac de desarrollo | Agentes con permiso total, dependencia maliciosa | Worktrees, sin secretos en worktrees, osv-scanner, dependabot, revisión humana de PR |

## 2. Usuarios y acceso (simple, pero bien hecho)

- **Sin registro abierto.** En Supabase Auth: *Allow new users to sign up* = desactivado. El dueño invita por correo desde `/admin/usuarios`.
- **Roles mínimos (D34):** `admin` (dueño: todo), `operator` (carga planos, catálogo y renders), `architect` (padre: sube fondos, dibuja, acepta, aprueba), `trainer` (solo zona de entrenamiento), `viewer`. Los agentes usan `agent_role`, que nunca puede aprobar ni aceptar.
- **Contraseñas:** mínimo 12 caracteres. El dueño activa **MFA (TOTP)** porque tiene acceso a costos, usuarios y claves. Para el arquitecto basta contraseña fuerte guardada en el llavero del iPad (sin MFA, para no frenarlo).
- **Sesiones:** se mantienen en el iPad (PWA). Si se pierde el iPad: el dueño cierra sus sesiones desde Supabase y cambia la contraseña.
- **iPad y PC:** código de bloqueo y Face ID/Touch ID activos. Es la defensa más importante cuando hay pocos usuarios.

## 3. Base de datos (Supabase)

- RLS activado en **todas** las tablas; por defecto se niega. Un test por regla (un `viewer` no escribe, un agente no aprueba, otra organización no lee).
- La clave `service_role` solo vive en el servidor (rutas de API, workers). **Nunca** con prefijo `NEXT_PUBLIC_`.
- Revisiones inmutables también a nivel de base (disparador que impide `UPDATE` de revisiones aprobadas).
- Después de cada migración: revisar los **advisors** de seguridad de Supabase (el agente lo hace con el MCP; deben quedar en cero).
- **Dos proyectos:** `arquiagent-dev` (el MCP va en solo lectura) y, cuando haya datos reales, `arquiagent-prod` (los agentes solo lectura o sin acceso). Nunca planos reales en dev.
- Respaldos: el plan gratis no tiene restauración a un punto en el tiempo. Copia diaria con `pg_dump` desde GitHub Actions a un bucket privado aparte (se implementa con W16).

## 4. Archivos y Storage

- Buckets `sources`, `renders`, `assets`, `exports`: **privados**. Acceso solo con URL firmadas de vencimiento corto (D35: 15 min para ver, 24 h para una entrega). La app nunca descarga archivos con la sesión: pide la URL firmada con la sesión del usuario, así RLS decide quién la obtiene. Hasta W16, un miembro todavía puede leer Storage directo o firmar una URL más larga (D47).
- Subidas (D35): PDF, PNG, JPEG, WEBP, DXF y DWG; **máximo 50 MB por archivo**. Se valida en la app (extensión, tipo declarado y, después de subir, la firma de los primeros bytes) y en el bucket `sources` (`file_size_limit` y `allowed_mime_types`, sin `application/octet-stream`). Los renders los escribe el worker. En `scenes` (GLB) suben `architect` y `admin`, y en `assets` suben `operator` y `admin`; esos dos buckets todavía no tienen tipos ni tamaño propios (pendiente, D47). Los PDF y DXF se procesan en workers, no en el navegador del servidor web.
- Al compartir con un cliente (post-MVP): enlace firmado con vencimiento, nunca bucket público.

## 5. IA, agentes y contenido no confiable

- **Inyección de instrucciones:** el texto de PDFs, páginas scrapeadas y fichas es dato, no instrucción. La IA solo puede devolver **operaciones** que pasan por el esquema (`ops-schema`) y el validador determinista; nada se aplica sin que el humano acepte.
- `arquiagent-mcp` no tiene herramientas de aprobar, publicar, enviar ni pagar (hay un test que lo demuestra).
- Firecrawl solo visita dominios de `source_allowlist`.
- Proveedores de IA: APIs comerciales que no entrenan con los datos. Los recortes enviados se borran a los 30 días.

## 6. Dinero (el riesgo más probable)

- `/api/interpret` y `/api/transcribe`: solo usuarios autenticados, límite por usuario (p. ej. 300 llamadas/día) y tope diario global en USD.
- Render: solo el lote aprobado, con tope por lote (USD 10) y por mes. `idem_key` evita pagar dos veces la misma imagen.
- Alertas de presupuesto en cada proveedor (Anthropic, Runpod, Deepgram, Firecrawl) al 50% y 90% del tope mensual.

## 7. Claves y secretos

- Dónde viven: Vercel (variables de entorno), GitHub Actions (secrets), `.env.local` en el Mac (en `.gitignore`), `.env` en el VPS con permisos 600.
- **Rotar ya:** la clave de Firecrawl (se pegó en un chat). El token personal de Supabase da acceso a **toda la cuenta**: revocarlo cuando W09 termine, o crear la organización de ArquiAgent aparte.
- Rotación cada 90 días, o de inmediato si se expone. Procedimiento en la sección 10.

## 8. Repo y cadena de suministro

- CI de seguridad (`.github/workflows/security.yml`): **gitleaks** (secretos), **semgrep** (análisis estático) y **osv-scanner** (dependencias con vulnerabilidades conocidas). Corre en cada PR y cada lunes.
- **Dependabot** semanal para Actions, npm y uv; los PR de dependencias pasan por CI como cualquier otro.
- pnpm con `blockExoticSubdeps` y `trustPolicy: no-downgrade`.
- **Antigüedad mínima de 7 días (D41):**
  - Python: rige. Todo `[tool.uv]` lleva `exclude-newer = "7 days"`. Las únicas excepciones son versiones fijadas publicadas dentro de la ventana: `ruff`, `datamodel-code-generator`, `psycopg` y `psycopg-binary` (`exclude-newer-package` del `pyproject.toml` raíz; el spike S1 exime solo `ruff`). Se revisan el **2026-12-28**: ese día se quitan las que ya tengan más de 7 días.
  - pnpm: los 7 días (`minimumReleaseAge: 10080`) quedan diferidos hasta el **2026-12-28**, porque las dependencias fijadas (Next.js, pnpm, turbo) tienen días de publicadas y la regla rompería la instalación. Mientras tanto rige el valor por defecto de pnpm 12 (1 día), y el SAST excluye las reglas de semgrep que piden `minimumReleaseAge`.
  - Dependabot espera 7 días (`cooldown`) antes de proponer versiones nuevas.
- Actions fijadas por commit (ya se hace). Dependencias con versión exacta y lockfile.
- **Protección de `main`:** solo por PR y con los checks de CI y de seguridad en verde. Nadie hace push directo. GitHub Free no permite reglas de protección en repos privados (requiere GitHub Pro), así que hoy se cumple por proceso: los agentes de Raven no hacen merge y el integrador (D26) solo mergea con todos los checks en verde y una revisión independiente.
- 2FA en GitHub, Vercel, Supabase, Runpod y Anthropic.

## 9. Agentes de desarrollo (Raven + Claude Code)

- Trabajan en worktrees separados y solo abren PR; **el merge lo hace el dueño**.
- Corren con permisos amplios en el Mac: no dejar secretos de producción en el Mac ni en los worktrees. Solo `.env.local` de desarrollo.
- El MCP de Supabase apunta solo al proyecto de dev (`--project-ref`) y va en solo lectura (`--read-only`, desde el 2026-12-22). Las migraciones se aplican con `supabase/paquete/` o con el CLI.
- Antes de mergear un PR que toque auth, RLS, Storage, secretos o dependencias: revisión con `differential-review`.

## 10. Si algo sale mal

1. Clave expuesta: revocarla en el proveedor, crear una nueva, actualizar Vercel/GitHub/`.env.local`, redeploy, revisar el gasto de los últimos días.
2. Cuenta comprometida o iPad perdido: cambiar contraseña, cerrar sesiones en Supabase Auth, revisar `agent_action_log` y el historial de revisiones.
3. Gasto anómalo: pausar el proveedor (desactivar la clave), revisar `cost_ledger`, bajar topes.
4. Anotar el incidente y la causa en `docs/DECISIONS.md`.

## 11. Checklist del dueño (una vez)

- [ ] Supabase: desactivar registro abierto; MFA en tu cuenta de la app y en el panel de Supabase.
- [ ] GitHub: proteger `main` (PR obligatorio + checks `CI` y `Security`).
- [ ] Vercel: protección de despliegues de vista previa (Vercel Authentication).
- [ ] Rotar la clave de Firecrawl; revocar el token de Supabase cuando termine W09.
- [ ] Alertas de presupuesto en Anthropic, Runpod, Deepgram y Firecrawl.
- [ ] 2FA en todas las cuentas.

## Excepciones vigentes

| Aviso | Por qué se acepta | Vence |
|---|---|---|
| `GHSA-rr9w-vmjp-9cg9` (Pillow 13.0.0) | Un archivo hecho a propósito puede cerrar el programa, pero solo si el código divide imágenes con `PIL.ImageMath`, y el nuestro no lo hace. No hay versión corregida | 2027-01-23, o antes si sale una. Está en `osv-scanner.toml` y `spikes/s6-raven/osv-scanner.toml` |
| `PYSEC-2026-3552`, `3553` y `3554` (cryptography 48.0.1) | Son de certificados y de correo cifrado; aquí solo se descifran PDF. Esa versión se instala solo en un Mac con Intel, y no hay una corregida para él. Los demás equipos usan la 51.0.1 | 2027-01-23. Está en `osv-scanner.toml` |
