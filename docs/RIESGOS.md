# Riesgos conocidos

Lo que se sabe y no se arregla hoy. Los del despliegue están en D47.

| # | Qué puede pasar | Gravedad | Quién decidió | Hasta cuándo | Qué lo cierra |
|---|---|---|---|---|---|
| R-1 | La app se sirve por el wifi de la casa sin cifrar. Alguien conectado a ese wifi, con conocimientos, podría ver lo que pasa entre el iPad y el Mac | media | integrador, por D50 (app interna) | antes de usarla fuera de la casa o publicarla | dirección con candado (Vercel o un túnel privado) |
| R-2 | En Supabase sigue abierto el registro de cuentas nuevas. Quien se registre no ve nada, porque no pertenece a ninguna organización | baja | pendiente del dueño | antes de publicar | desactivar "Allow new users to sign up" en el panel |
| R-3 | Las fotos de croquis se guardan sin plazo y un plano con versiones no se puede borrar desde la app | media | integrador | antes de usar planos de clientes de terceros | borrado de planos con sus fotos |
| R-4 | El exportador antiguo (pantallas `/proyectos`, en pausa) no invierte el eje Y: el DXF sale espejado (D31) | media si se usa | integrador, por D50 (en pausa) | antes de reactivar esas pantallas | usar `plan_sheet.py` también ahí |
| R-5 | La clave de Firecrawl quedó expuesta en un chat | media | dueño: "no ahora" | antes de reactivar el catálogo | rotarla en el panel de Firecrawl |
| R-6 | La app depende de que el Mac esté encendido. Si se cae vuelve sola, pero no parte después de reiniciar el Mac: es a propósito, para no abrirla en cualquier wifi (R-1) | baja | integrador | al publicar | Vercel más un servidor de trabajo (W16) |
| R-7 | Al publicar la rama `redesign-ui`, los planos que guarde no los abre la versión anterior: los muestra en blanco. No se puede volver atrás solo cambiando de versión | alta al publicar | pendiente del dueño | antes de publicar esa rama | respaldo de la base justo antes, y probar que se restaura |
| R-8 | Al dictar, el navegador puede mandar la voz a Apple o a Google para pasarla a texto | media | pendiente del dueño | antes de publicar esa rama | aceptarlo y nombrarlos en `CONTEXT.md`, o usar un servicio contratado |
