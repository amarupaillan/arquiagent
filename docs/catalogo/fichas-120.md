# Las fichas de los 120 equipos

Leídas el 2026-12-23 en páginas públicas, sin cuentas y sin gastar créditos.

## Cómo se cargan

En el Mac: **Librería → Proveedores → "Agregar las 120 fichas"**. No sale a internet. Se puede repetir: no duplica, sigue si se cortó y completa lo que falte en equipos ya guardados sin confirmar. Si alguien quitó uno de la librería, el botón vuelve a ofrecerlo.

Cada equipo entra **por confirmar**, sin foto ni 3D. La ficha enlaza su fuente y, cuando la hay, la página con su foto. En la maqueta usa la forma genérica con su tamaño, o una caja si su tipo todavía no tiene forma propia.

## Qué se encontró

| Dato | Equipos que lo tienen |
|---|---|
| Medidas | 88 |
| Alguna conexión o consumo | 98 |
| Peso neto | 42 |
| Medidas, conexión o peso (cuentan "con ficha") | 111 |

Un equipo sin medidas está en la librería, pero no se puede poner en un plano hasta escribirlas.

## Reglas que se siguieron

- Cada dato lleva la frase y la página de donde salió. Una prueba compara cada medida con su frase.
- Si dos lecturas no calzan, el dato queda vacío y la ficha explica por qué.
- El peso con embalaje no se anota como peso del equipo.
- Solo una hoja del fabricante publicada en un sitio suyo lo marca "Certificado". Las demás dicen "Sin certificar".
- Las fotos no se guardaron: falta permiso.

## Qué hay que revisar

- **Voltaje.** Varias fichas son de Estados Unidos (115, 120 o 208 V, 60 Hz). La nota lo dice. Hay que pedir la versión para Chile.
- **Familias y equipos a medida.** Campanas, extractor, canaleta, estantería, placa fría, lámpara de calor y espresso esperan que se elija el tamaño.
- **Hojas en sitios de distribuidores.** Pueden no ser la última edición.

## Sitios con condiciones

- **True:** la ficha sale de un distribuidor. Una lectura abrió por error 7 hojas PDF del sitio de True, que pide permiso escrito. Se borraron y sus datos no se usaron.
- También se abrieron una o dos páginas de sitios que prohíben programas automáticos antes de leer sus condiciones: Metro, Bunn, Cambro (su servidor de archivos), Vulcan y Hobart (Estados Unidos), catering-appliance.com y gofoodservice.com (su servidor de archivos). No se volvió a entrar y nada de eso se usó.
- No en todos los sitios se pudieron leer las condiciones; en varios solo se revisó `robots.txt`.

Los datos están en `apps/web/lib/library/sheets.json`. Los cambios van ahí.
