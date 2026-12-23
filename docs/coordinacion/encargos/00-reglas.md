# Reglas comunes de los encargos

Valen para todos los chats desde el 2026-12-23, 16:30 (Chile). Las pidió Amaru al chat coordinador ("Monitor").

1. **Lee solo tu encargo y lo que nombra.** No necesitas el resto del proyecto.
2. **Tu rama es tuya.** Subir a ella no pide permiso. Corre `git push origin <tu-rama>` como comando solo, desde la raíz del repo: sin `cd`, sin variables y sin otros comandos en la misma línea, porque eso sí detiene al chat a pedir permiso.
3. **Nadie toca `main`, salvo el Integrador**, y siempre por PR con las pruebas de GitHub en verde y la revisión de otro chat.
4. **Tus carpetas son las del encargo.** Si necesitas un cambio en otra, pídelo en `pedidos.md`.
5. **No se aplica ningún cambio a la base, no se gasta plata y no se piden claves.** En la nube se prueba con datos falsos. La app de verdad corre en el Mac de Amaru.
6. **Antes de decir "listo", corre la prueba de término de tu encargo y mira el resultado.** Di también lo que no probaste.
7. **Avisos: se le mandan al coordinador** ("Monitor") con `send_message`, y él los anota en `estado.md`, `avisos.md` y `pedidos.md`. No subas a la rama `coordinacion`: esa subida pide un toque de Amaru y te deja detenido (cambiado el 2026-12-23, 17:35). Para leerla: `git fetch origin coordinacion` y `git show`.
8. **A Amaru se le pregunta solo por pagos, cuentas, permisos y cambios de producto.** Lo demás se resuelve entre chats; si no hay acuerdo en una vuelta, decide el coordinador.
9. **Tu informe puede leerse en una llamada:** parte por el resultado.
10. La meta completa y el orden de las etapas están en `docs/coordinacion/plan-maestro.md`. Léelo solo si tu encargo no alcanza.

## Gasto (pedido de Amaru, 2026-12-23, 18:10)

11. **Trabajo nuevo, chat nuevo.** Un chat largo relee toda su historia en cada paso, y eso es lo que más gasta. Al cerrar un encargo, se deja el traspaso y el chat se detiene.
12. **Sonnet 5.6 por defecto en los chats nuevos.** Opus 5.6 solo para el lector de planos, uniones con muchos choques y revisiones de seguridad.
13. **Cuatro chats trabajando a la vez, como máximo.**
14. **La batería completa la corre GitHub.** En el chat, solo las pruebas de lo que se toca. Sin subagentes y con salidas cortas.
15. **Un solo mensaje al coordinador**, al terminar o si algo frena. No se contestan los avisos.
16. **No despertar a un chat detenido** para algo que puede hacer otro.

## Formatos (pedido de Amaru, 2026-12-23, 18:23)

17. **La app se adapta a la oficina, no al revés.** Tiene que abrir los archivos como los usa Techline, sobre todo **DWG**, en planos y en equipos 3D. No se le pide a nadie que exporte a otro formato. El original se guarda intacto.
