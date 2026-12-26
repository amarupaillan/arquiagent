# Encargo: actualizar la app en el Mac

- **Dónde:** un hilo de T3 en el Mac de Amaru. Ninguna sesión de la nube llega al Mac.
- **Cuándo:** cada vez que `avisos.md` diga "`main` actualizado a <commit>".
- **Meta:** que el papá abra la versión nueva en su iPad por Tailscale.

## Pasos

1. En la carpeta del repo: `git switch main` y `git pull`. Comprueba que el commit es el del aviso.
2. `infra/local-app.sh status`: anota la versión que está corriendo, para poder volver.
3. **Respaldo:** `infra/backup-db.sh`. Pide la dirección y la contraseña de la base: las escribe Amaru, no se guardan. Si el respaldo no pasa su propia comprobación, se detiene todo aquí.
4. **Base de datos:** si el aviso nombra un archivo de `supabase/paquete/`, Amaru lo pega en el editor de SQL de Supabase. Solo si el archivo dice arriba que solo agrega. Si modifica o borra datos, se le pregunta antes.
5. `infra/local-app.sh start` y después `status`.
6. Prueba en el Mac antes de avisar: entra, abre un plano que ya existía y sube un PDF de CAD por "Nuevo plano".
7. Abre la dirección de Tailscale en el iPad.
8. Escribe en `estado.md` qué versión quedó y qué probaste.

## Si algo falla

Vuelve a la versión anotada en el paso 2 (`infra/README.md` dice cómo) y avisa. Un plano guardado con la versión nueva puede no abrirse con la anterior.

## No toques

No leas ni copies `.env.local`. No apliques nada a la base sin el respaldo comprobado.
