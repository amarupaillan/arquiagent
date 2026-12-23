# Comparar versiones

Rama `comparar-versiones`, desde `main`. Área: app (más una lámina nueva en `cad-worker`). Pedido y aprobado por el dueño el 2026-12-22: "qué cambió entre la propuesta 1 y la 2, para mostrársela al cliente".

## Qué resuelve

Se eligen dos versiones guardadas de un plano y se ve qué cambió: en el plano, en la maqueta y en palabras. Sale en un PDF para el cliente. Usa las versiones que ya existen (`revision`): no hay tablas ni migraciones nuevas.

## Criterios

- C-1 Desde el historial de la mesa y desde Entregas se abre `/planos/<id>/comparar`. Sin elegir, compara la versión vigente con la anterior. Las dos versiones van en la dirección: se puede guardar el enlace.
- C-2 El plano se ve lado a lado, a la misma escala, o superpuesto. Lo agregado, quitado, movido y cambiado va con color, tipo de línea y un número: el color nunca va solo.
- C-3 Los números son los de la lista en palabras. Mover un muro no llena la lista con los muros vecinos que se alargaron ni con la puerta que se fue con él.
- C-4 Una pieza igual con otro id (la IA volvió a leer el croquis) no cuenta como quitada y agregada.
- C-5 Lo que cambió y no se sabe describir igual se avisa. Cotas, notas corridas y datos internos se resumen en una línea.
- C-6 La maqueta se ve de a dos, con la misma cámara, o superpuesta.
- C-7 El cambio de material se compara solo si las dos versiones tienen terminaciones guardadas. Si no, se dice; no se inventa.
- C-8 El PDF se dibuja en el servidor desde las versiones guardadas. Del navegador recibe solo las terminaciones y las fotos de la maqueta, revisadas y con tope.

## Quién no puede

- `viewer`, `operator` y `trainer` ven la comparación, pero no bajan el PDF (403), igual que los demás archivos.
- Otra organización, un plano en la papelera o una versión de otro plano: "no existe" o el aviso de la papelera, también con la dirección directa.

## Si se repite, van dos a la vez o falla a la mitad

Solo lee: las versiones guardadas no cambian nunca.

## Límite conocido: las terminaciones

Los materiales viven en el navegador (`docs/pendientes/decisiones-2d-3d.md`, P8), no en la base. Desde esta parte, el navegador recuerda con qué terminaciones quedó cada versión. Por eso el cambio de material se ve solo en el equipo donde se eligió, solo desde ahora, y cambiar solo un material no crea una versión nueva. Se arregla de verdad con P8.

## Fuera de esta parte

Ponerle nombre a una versión ("Propuesta 1"). Comparar precios. Mandar el PDF por correo.
