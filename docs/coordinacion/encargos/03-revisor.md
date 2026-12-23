# Encargo: Revisor

- **Chat:** "Integration diagnosis and unblocking" → **Revisor**. Rama `claude/focused-ptolemy-vne4s9`, solo si tienes que dejar una prueba.
- **Meta:** que nada entre a `main` sin que otro par de ojos lo haya mirado. Ya no diagnosticas ni arreglas la integración.

## Contexto que necesitas

- Tu diagnóstico en `estado.md` y `docs/handoff/integracion.md` en la rama del Integrador.
- El Integrador va a abrir un PR de `claude/nifty-sagan-v4eh6o` a `main`. Son más de 500 archivos: no se lee entero.

## Pasos

1. Cuando el Integrador lo pida en `pedidos.md`, revisa el PR mirando, en este orden:
   - los archivos donde hubo choques al unir (`workspace.tsx`, `properties.tsx`, `scene-pane.tsx`, materiales y terminaciones);
   - `supabase/paquete/etapa-0-aplicar.sql`: que solo agregue, que se pueda correr dos veces y que su orden calce con las migraciones;
   - que un plano guardado con la versión de `main` se abra con la nueva;
   - que los PDF de clientes no vengan en el PR.
2. Corre las pruebas en tu contenedor y compara con lo que dice el Integrador.
3. Deja lo que encuentres en `avisos.md`, cada hallazgo con archivo, línea y qué pasaría. Di claro: "se puede unir" o "no se puede unir, por esto".
4. Repite con cada PR de la segunda tanda.

## No toques

No arregles tú lo que encuentres: lo arregla el dueño de la rama.

## Terminado cuando

Cada PR a `main` tiene tu veredicto escrito antes de unirse.
