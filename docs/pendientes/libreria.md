# Librería: lo que falta que decida el dueño

Propuestas del 2026-12-22. No cambian `docs/DECISIONS.md` hasta que se aprueben.

1. **Reactivar el catálogo y la búsqueda en internet.** D50 los dejó en pausa. El encargo de hoy los pide; falta anotarlo como decisión nueva.
2. **Quién permite un sitio (D20).** **Aprobado el 2026-12-22 (D56).** Hoy lo hacen operador y administrador. La migración nueva deja que también lo haga el arquitecto, solo para el catálogo, y que lleve él la lista de empresas: agregar, nombrar y quitar. Quitar una empresa deja de permitir su sitio.
3. **Empresas principales.** El dueño nombró True, Rational y Unox (2026-12-22): la app las sugiere. Faltan las demás, que dará el arquitecto y puede agregar él mismo. Buscado ese día desde la app: ninguna de las tres tiene abatidores en su sitio, así que falta la empresa que los vende.
4. **Archivos DWG y Revit de los fabricantes.** Se guardan como vienen y la pieza se dibuja con su forma genérica y sus medidas reales. Para verlos en la maqueta hay que convertirlos con un programa aparte, que no está elegido.
5. **Uso de los archivos de fabricantes.** Quedan como `manufacturer`, por confirmar. Antes de usarlos en una entrega hay que revisar las condiciones de cada sitio.
6. **Migración aplicada.** `20261222110000_library.sql` ya está en la base real, según la conversación de la base (2026-12-22). No se edita más: todo cambio va en una migración nueva.
7. **Entrar a los portales con la cuenta de la empresa.** Plan en `docs/partes/libreria-cuentas.md`. Falta decidir: con qué portales, si se pide permiso escrito a True (sus términos no dejan reproducir el sitio con fines comerciales) y si Playwright pasa a producción.
   **Construido el 2026-12-23, sin decisión anotada:** dos navegadores (Playwright para traer el catálogo, Obscura para los 3D). Falta elegir si se queda uno solo, y si las cuentas viven en la base o en el Mac: hoy lo decide `SUPPLIER_SECRET_KEY`.
8. **Plan de Firecrawl.** El actual deja unas 10 consultas por minuto. Una búsqueda en tres empresas usa hasta 9; con varias seguidas la app espera y sigue, pero puede demorar más de un minuto. Con más empresas conviene subir de plan.
9. **Cuántas veces entrar a un portal.** Hoy: 20 entradas al día por cuenta, 15 páginas y 10 archivos cada vez. Son números puestos al construir.
