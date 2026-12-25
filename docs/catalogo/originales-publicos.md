# Equipos originales que se pueden bajar sin cuenta

Buscados el 2026-12-25 en los sitios de 20 marcas. La lista completa, con el enlace de cada archivo y de su página, está en [`originales-publicos.json`](originales-publicos.json). Los archivos no están en el repositorio.

**Todavía no se cargó ninguno en la librería.** Falta el permiso anotado de cada marca (quién lo dio y cuándo) y el botón que los baje en el Mac de Amaru.

| Marca | Formato | En la lista | Se ve en 3D | Permiso |
| --- | --- | --- | --- | --- |
| Coreco | DWG 3D | 561 modelos | Sí. Probados 9: 5 se abren completos o casi, 4 no tienen archivo | Su sitio no dice nada: hay que anotarlo |
| CaptiveAire | Revit (RFA) | 84 familias | No, solo la imagen y las medidas | No encontré condiciones: hay que anotarlo |

## Qué dice cada estado en la lista

- `opens`: se bajó y se ve en 3D.
- `listed`: la página del fabricante muestra el enlace. No se bajó.
- `guessed`: el enlace se armó con el código del modelo, igual que en las 76 páginas de Coreco que sí se leyeron. No se comprobó.
- `missing`: el enlace responde, pero sin archivo.

En Coreco, que la página muestre el botón no asegura que haya archivo. No se puede prometer cuántos de los 561 lo tienen.

## Revit

**Ningún lector gratuito saca la forma 3D de un equipo en Revit.** El mejor que hay, [`rvt-rs`](https://github.com/DrunkOnJava/rvt-rs) (Apache 2.0), declara que de una familia entrega datos, imagen y medidas, no la forma. No se probó. Los que sí leen la forma son de pago: Autodesk y Open Design Alliance.

Lo que se puede hacer sin pagar: guardar el RFA original intacto, mostrar su imagen y leer sus medidas. Los de CaptiveAire traen además una tabla de texto con los tamaños, en pulgadas.

Para verlos en la maqueta conviene pedir a la marca el DWG 3D del mismo equipo.

## Lo que quedó fuera

| Marca | Por qué |
| --- | --- |
| Distform | Lista 80 DWG 3D, pero hoy los enlaces dan error. Su aviso legal pide permiso escrito para copiar o transformar |
| Greenheck | Su sitio pide a los programas no entrar a la carpeta de planos |
| Atosa y Vollrath | Mandan a la biblioteca KCL, que rechaza programas. Vollrath tiene enlaces directos en sus fichas, sin revisar |
| Sammic | Pide registrarse. Ya hay 25 DWG de esta marca entre los 155 |
| Welbilt, Hatco y Metro | Sus condiciones prohíben los programas automáticos |
| True | Exige permiso escrito |
