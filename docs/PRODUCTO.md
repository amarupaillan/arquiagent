# Producto: ArquiAgent, versión simple

Estado: pedido por el dueño el 2026-12-11 (D50). Esta página lo ordena; falta su visto bueno.
Nivel: 1 interna. Por qué: la usan 2 personas conocidas, en el wifi de la casa, y no está publicada.

## En una frase

El arquitecto usa ArquiAgent para pasar la foto de un croquis a un plano con medidas, en vez de dibujarlo a mano en un programa de CAD.

## Lo central

Que la app entienda el croquis y las palabras del arquitecto, y que **avise** cuando algo no calza. Si lee mal callada, el resto no sirve.

## Cómo se usa

1. Saca una foto del croquis (o elige una imagen o PDF) y la explica escribiendo o dictando. Si el plano ya viene de un CAD (PDF, DXF, DWG, DWF, DWFx o SVG), entra con sus medidas reales: ve la vista previa, confirma la escala y lo crea.
2. La app propone el plano en azul, dice qué entendió, qué supuso y qué número le dejó dudas. Si hay dos formas de entender algo, pregunta con botones.
3. Él corrige en palabras simples: "corre la puerta 50 cm". Acepta o deshace.
4. Abre el PDF a escala o guarda el DXF.
5. Cuando explica una palabra o costumbre suya, la app ofrece recordarla para los croquis que vienen.

## Roles y permisos

| Quién | Puede | No puede |
|---|---|---|
| Arquitecto | crear planos, corregir, aceptar, deshacer, exportar, enseñarle a la app | borrar planos, cambiar cuentas |
| Dueño (admin) | todo lo anterior y las cuentas | |
| Solo lectura | ver los planos | crear, cambiar, exportar ni enseñar |
| La IA | proponer y preguntar | aplicar un cambio, recordar algo o exportar sin que una persona toque el botón |

## Criterios

- AC-1 El arquitecto manda una foto con una explicación y ve un plano con muros, puertas, ventanas, equipos y medidas.
- AC-2 Cada número escrito en el croquis aparece en una lista y la app comprueba con cálculo si el plano lo respeta. El que no calza o no se lee queda avisado.
- AC-3 Si una instrucción se puede entender de dos formas, la app pregunta y no cambia nada hasta tener respuesta.
- AC-4 El arquitecto corrige con una frase y ve en azul lo que cambió y en rojo lo que se borra.
- AC-5 "Deshacer" vuelve a la versión anterior, las veces que haga falta. Ninguna versión se pierde.
- AC-6 El PDF sale a escala, con viñeta, y el DXF abre en milímetros sin quedar espejado.
- AC-9 Un PDF, DXF, DWG, DWFx o SVG exportado de CAD entra con los muros, vanos y equipos en sus medidas. Si la escala no se puede comprobar, la app pide una medida antes de crear.
- AC-7 Lo que el arquitecto enseña se usa en los croquis siguientes y se puede borrar.
- AC-8 Si la IA falla, la foto y lo escrito no se pierden: se puede volver a intentar.
- AC-9 Nadie de otra organización puede ver ni cambiar un plano, una foto o lo aprendido.

## Diseño

Una mesa de dibujo. Tres pantallas: mis planos, plano nuevo y el plano con la conversación al lado. Azul es propuesta, negro es lo aceptado, rojo es lo que se borra. Letra grande, botones de 48 px para el dedo, textos de usted.

## Arquitectura

```
iPad (Safari) ── wifi ──> Mac: app web ──> claude -p (suscripción del dueño)
                           │    └────────> exportador Python (DXF y PDF)
                           └──> Supabase: cuentas, planos, versiones y fotos
```

- La IA devuelve operaciones (`ops-schema`). `plan-core` las aplica en una copia, comprueba las medidas y, si algo no cierra, se lo devuelve una vez.
- Una versión del plano nunca se edita: aceptar o deshacer crea otra.
- Cada cambio dice qué estaba viendo la persona. Si la pantalla quedó atrás, no se aplica nada y se muestra la última versión.
- La app no usa la clave maestra de la base: trabaja con la sesión de cada persona y mandan las reglas de la base.

## Datos personales

| Dato | Para qué | Quién lo ve | Cuánto se guarda |
|---|---|---|---|
| Correo y contraseña (cifrada) | entrar | el dueño ve el correo | mientras exista la cuenta |
| Fotos de croquis y lo que se explica | dibujar el plano | su organización; la foto y el texto van a Claude | sin plazo todavía (RIESGOS R-3) |

## Fuera de la primera versión

- 3D y render. Vuelve cuando el arquitecto haya usado esta parte con croquis suyos.
- Dibujar con el lápiz dentro de la app. Vuelve si corregir con palabras no le alcanza.
- Envío al cliente. La lista de equipos y la cotización entraron el 2026-12-22 (`docs/partes/lista-y-cotizacion.md`).
- Publicarla en internet y venderla. Necesita pagar la IA por uso: la suscripción personal no se puede usar en un producto vendido (D44).

## Cómo sabremos que sirve

Con los primeros 10 croquis reales: al menos 7 quedan correctos con 3 correcciones o menos, y ninguna medida escrita se lee mal sin aviso (D50).

## Supuestos

| Supuesto | Qué cambia si es falso | Cómo y cuándo se comprueba |
|---|---|---|
| La IA entiende la letra y los símbolos del arquitecto | se ajustan las instrucciones o se le pide un croquis más ordenado | con sus fotos, la noche del 2026-12-11 |
| Corregir con palabras es más cómodo que dibujar | se agrega marcar sobre el plano con el dedo | mirándolo usar la app |
| La suscripción del dueño alcanza | se pasa a pago por uso | si aparece el aviso de límite de uso |
