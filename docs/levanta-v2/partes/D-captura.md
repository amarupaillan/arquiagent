# D · Captura y conversación de escala, en Expo

Rama `levanta-v2-captura`, desde `levanta-v2-escala` (usa el motor). Área: `apps/levanta/**`. Diseño en `docs/levanta-v2/diseno/`, con los colores y la letra ya aprobados de Levanta (D-1). Expo SDK 58, que es el de Expo Go en la App Store: solo módulos que Expo Go trae.

## Criterios

- **AC-D1** Abre en Expo Go sin cuenta de Apple y sin servidor: hay un modo de prueba con la cocina en L inventada que recorre todo.
- **AC-D2 Fotos solas.** Con la cámara abierta, saca fotos mientras la persona camina, sin tocar nada. Se puede pausar. Dice cuántas lleva y qué falta (esquinas, dar la vuelta completa).
- **AC-D3 Fotos malas.** Movida, oscura, quemada o casi igual a la anterior: no se guarda y se dice en una frase. Lo decide código con una prueba por caso, con imágenes inventadas y umbrales como constantes.
- **AC-D4 Nada se pierde.** Las fotos quedan en el teléfono hasta que suben. Si se cierra la app a la mitad, la captura sigue donde iba.
- **AC-D5 Subida apagada.** Subir fotos requiere una opción que viene apagada hasta que Amaru apruebe guardarlas. Encendida: va al bucket privado `levanta`, ruta `<org>/<pieza>/<escaneo>-<foto>.jpg`, con la sesión de la persona; reintenta sin duplicar y sigue desde la que falló. JPEG sin ubicación (sin EXIF de GPS).
- **AC-D6 Escala.** La app dice qué referencia usa y con qué error. La persona corta con «Tengo una medida mejor», elige qué midió, toca los dos extremos, escribe el dato («2,40», «2.40 m», «240 cm») y ve las medidas cambiar en el acto. Con el 3D listo pregunta «¿Qué datos tienes para referenciarme?».
- **AC-D7 Contradicción.** Dos datos que no calzan: la app muestra los dos y pregunta cuál medir de nuevo.
- **AC-D8** Las frases son plantillas en un solo archivo. Ninguna llama a la IA. Una escala provisional se dice siempre.
- **AC-D9** Sin permiso de cámara, sin señal, sin espacio y con la letra grande del sistema: cada caso tiene su pantalla o su frase. Toques de 44 puntos o más.
- **AC-D10** Ninguna clave secreta en la app: solo la dirección y la clave publicable de Supabase, por variables de entorno. La sesión se guarda en el almacén seguro del teléfono.

**Fuera:** publicar en tiendas, voz en vivo, reconocer equipos en vivo, LiDAR.
