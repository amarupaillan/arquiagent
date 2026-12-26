# Encargo: Integrador

- **Chat:** "Integration session A merge" → **Integrador**. Rama `claude/nifty-sagan-v4eh6o`.
- **Meta:** que lo unido llegue a `main` con pruebas, y después unir la segunda tanda, una rama por vez. Eres el único que une.

## Contexto que necesitas

- Ya tienes todo lo de la primera tanda. Amaru pidió el 23 dic que `main` no espere su aprobación, pero sí muchas pruebas.
- Tu recordatorio programado decía "si todo está en verde, une a `main` y sube". **Cambia:** a `main` se entra por PR, no con una subida directa.
- Las pruebas de GitHub están en rojo en `main`: fallan las de la web (la fecha vencida que ya arreglaste), el revisor de dependencias (osv-scanner) y el recorrido con navegador.

## Pasos

1. Une `origin/claude/great-curie-llgijw` (`eced4ef`): trae el respaldo de la base y el cambio de `.claude/settings.json` que deja subir a una rama sin pedir permiso. Sin choques.
2. Sube lo de C que ya uniste, y une `origin/claude/focused-shannon-ujd3jr` (`b8dcc52`), el lector de B.
3. Corre todo. Lee Plano A y Plano B a hoja completa y compáralos con el PDF, dibujando lo leído encima de la hoja.
4. Junta los tres cambios a la base en un solo archivo para pegar, `supabase/paquete/etapa-0-aplicar.sql`, con su `-deshacer.sql`. Que se pueda correr dos veces sin romper nada, y que diga arriba si solo agrega.
5. Abre el PR a `main`. Deja las pruebas de GitHub en verde: arregla lo que sea del código; lo que no puedas, dilo en `avisos.md`.
6. Pide la revisión al Revisor en `pedidos.md` y corrige lo que encuentre.
7. Une el PR. Si el comando pide permiso, lo aprueba Amaru con un toque: no busques otro camino para saltarlo.
8. Escribe en `avisos.md`: "`main` actualizado a <commit>; para el Mac: `supabase/paquete/etapa-0-aplicar.sql`".
9. Segunda tanda, en este orden y cada una con su PR: `convertir-3d`, catálogo (`claude/festive-hypatia-xmb9zr`), asistente (`claude/blissful-mayer-xtxlrn`), instalaciones (`claude/gallant-johnson-5ts552`), render (`una rama de pruebas ya borrada`) y la rama que deje "Tres trabajos". Cada dueño la pone al día y avisa; tú no resuelves sus choques.

## No toques

Los PDF de clientes no entran a `main`. No apliques cambios a la base.

## Terminado cuando

`main` tiene la primera tanda con las pruebas de GitHub en verde, y después cada rama de la segunda.
