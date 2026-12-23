# Levanta: la primera prueba con un celular de verdad

Para Amaru. Hasta hoy Levanta solo se ha probado con piezas inventadas: **nadie la ha abierto en un teléfono ni le ha dado fotos reales.** Esta prueba dice si el método sirve.

**Son dos pruebas separadas.** La app guarda las fotos dentro del teléfono y todavía no las puede sacar de ahí, porque subirlas está apagado. Por eso la primera prueba es de la app, y la segunda usa la cámara normal del teléfono y el Mac.

Nada de esto sube fotos a internet, usa IA ni cuesta plata. Use una pieza suya, no la de un cliente.

## Antes de partir

| Qué | Para cuál | Quién |
|---|---|---|
| **Expo Go** en el celular, desde la tienda de apps | 1 | Amaru |
| El repo en la rama `levanta-v2-integracion` y `pnpm install --frozen-lockfile` | 1 y 2 | Claude en el Mac |
| **`pycolmap` 4.2.1**, gratis: saca la forma desde las fotos. Unos 30 MB, en una carpeta propia que se puede borrar | 2 | **Falta el sí de Amaru.** Después lo instala Claude |
| Huincha o láser | 2 | Amaru |

El paquete de `pycolmap` se revisó para Mac con Apple Silicon (M1 en adelante). En un Mac con Intel hay que comprobarlo antes.

**Qué pieza.** Cerrada, de unos 3 a 5 m por lado, con luz pareja y cosas a la vista. Para partir, que no tenga espejos ni muros enteros blancos y lisos: es lo que más le cuesta. Si un muro es liso, pegue hojas con dibujos.

## Prueba 1: la app en el teléfono (10 minutos)

1. El celular y el Mac en el mismo wifi. En el Mac: `pnpm --filter @arquiagent/levanta start`.
2. Apunte la cámara al código QR y toque **Abrir en Expo Go**.
3. Toque **«Probar con la cocina de ejemplo»** y recórrala entera. Muestra cómo se verá el resultado.
4. Toque **«Levantar una pieza»** y dé una vuelta a la pieza siguiendo la voz.
5. A mitad de camino cierre la app y vuelva a abrirla.
6. Toque **«Ver las fotos»**.

**Debería pasar:** las fotos se sacan solas mientras camina. Avisa si va muy rápido o falta luz. Al volver a abrirla están todas. Las fotos se ven derechas. Termina en **«Guardar y volver»**, sin plano: es lo esperado.

**Anote:** modelo del celular, cuántas fotos sacó, si se calentó o se trabó, y qué frase no se entendió.

## Prueba 2: de fotos reales a medidas (45 minutos)

1. **Mida 10 cosas** con huincha o láser y anótelas: los muros, el alto del cielo, puertas y ventanas. Si no alcanza, por lo menos cuatro: **los dos muros más largos, el alto del cielo y una puerta.** Sin esas medidas la prueba no sirve, porque no se sabe cuánto se equivoca el celular.
2. **Saque de 60 a 120 fotos** con la cámara normal, en 1x y siempre con el celular en la misma posición. Camine pegado a los muros mirando hacia el centro y el muro del frente. Cada foto repite más de la mitad de la anterior. Termine donde empezó. Tienen que verse el piso, el cielo y las esquinas.
3. **Páselas al Mac** por AirDrop o cable, a una carpeta solo con esas fotos.
4. **Pídale a Claude en el Mac:** "corre la prueba 0B de `services/model-worker/README.md` con esta carpeta". Ahí están los comandos exactos.
5. Espere. Calculamos de 5 a 30 minutos; nadie lo ha medido. Se detiene solo a los 60.
6. **Compare** sus 10 medidas con las que salen. El programa no conoce los metros: se le da una medida suya, la del muro más largo, y con ella calcula las demás.

**Debería salir:** el contorno de la pieza cerrado, con sus muros, puertas, ventanas y alto del cielo, y una lista de avisos donde tenga dudas. **Todavía no salen** los equipos ni un plano dentro de ArquiAgent: eso necesita la IA y la base.

### Cómo leer el resultado

Ordene las 10 diferencias con la huincha, de menor a mayor. La del medio es la "diferencia típica".

| Resultado | Qué se hace |
|---|---|
| Salen todas las esquinas, la diferencia típica es de 3 cm o menos y la peor de 8 cm o menos | **Sirve.** Se repite en otras dos piezas |
| Alguna diferencia pasa de 8 cm y el programa no avisó | **Lo más importante de anotar:** se equivoca sin decirlo |
| No armó la pieza | Mire el código en la tabla del README y repita una vez con más fotos |

El criterio es el del plan: se sigue si pasa en **2 de 3 piezas**. Avisar de más es esperable: con piezas inventadas pasó en 1 de cada 4 buenas, y en casi todas las que tenían espejos.

**Para qué más sirve ese número.** Decide si se puede comparar con el plano real. En cocinas inventadas, un muro corrido 20 cm se encontró siempre con hasta 2,5 cm de error, en 2 de cada 3 casos con 5 cm y en 1 de cada 5 con 10 cm. Con 5 cm o más, la comparación solo sirve para diferencias grandes.

## Qué guardar

Las 10 medidas, las que calculó, cuántas fotos calzaron, cuánto se demoró y los avisos. **Las fotos se quedan en el Mac**, no van a GitHub.

## Lo que viene después, cada cosa con su permiso

1. **Subir las fotos desde la app:** aplicar `20261223160000_levanta_scan.sql` a la base y aprobar que se guarden fotos.
2. **Reconocer los equipos:** aprobar que las fotos vayan a la IA, y tener la lista de 20 a 30 equipos (`equipos-a-sembrar.md`). Saber el **año exacto** de un equipo todavía no está construido.
3. **Comparar con el plano real:** el cálculo está hecho y probado con cocinas inventadas (`packages/plan-match`, rama `plan-match`). Falta la pantalla, y conviene hacerla cuando esta prueba diga cuánto se equivoca el celular.
