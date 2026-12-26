# Instalaciones como datos del plano

**Propuesta para que Amaru la vea. Nada de esto está programado en esta rama.** Encargo 13, parte D, punto 3 (26-12-2026). El formato de salida lo define `bim-ifc.md`, de Maqueta.

La idea: agua, desagüe, gas, electricidad y extracción se guardan en el plano como datos, no como dibujos. Con eso salen el cuadro para el instalador, los avisos, la maqueta y el archivo BIM.

## Qué hay hoy

| Qué                                                                                     | Dónde                                                                                        | Estado                                                                  |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Conexiones en la ficha del producto                                                     | `catalog_item.requirements`; 98 de las 120 fichas de `sheets.json` traen alguna, con su cita | en `main`, pero solo se leen en la librería: no llegan al plano         |
| Guías: seis de normas y preguntas, `leer-plano-instalaciones` y `equipos-instalacion`   | `knowledge/`                                                                                 | en `main`                                                               |
| Necesidades por equipo, puntos con altura, canaletas y capas; plano, maqueta, PDF y DXF | rama `claude/gallant-johnson-5ts552`                                                         | hecho y probado, **sin unir**. Choca con `main` en 8 archivos de código |
| Redes (ductos, cañerías, canalizaciones)                                                | —                                                                                            | no existe                                                               |

Las etapas 1 y 2 están en buena parte hechas en esa rama. Conviene ponerla al día, no rehacerla.

## El modelo, por etapas

**1. Lo que pide cada equipo, con su fuente.** Hoy la rama guarda un texto por servicio ("3/4 pulg."). No alcanza: 58 fichas traen dos o más datos del mismo servicio, como "400 V trifásico" y "10,8 kW". Se cambia ahora, que ningún plano de `main` lo usa.

| Servicio                 | Datos, todos opcionales                                     |
| ------------------------ | ----------------------------------------------------------- |
| electricidad             | voltios, fases, hertz, kW, amperes, enchufe o conexión fija |
| gas                      | natural o licuado, kW, presión, diámetro                    |
| agua fría, agua caliente | diámetro, L/min, presión                                    |
| desagüe                  | diámetro, por gravedad o con bomba                          |
| extracción, inyección    | m³/h, medida del cuello                                     |

- Cada dato lleva su fuente: ficha (enlace, cita y fecha), persona o ninguna. Sin fuente es **provisional**.
- Se guarda también el texto original. Un número entra solo si se puede leer sin dudas; si no, queda el texto.
- Se agrega **inyección**, que no está entre los seis servicios actuales.

**2. Puntos en el plano.** Un punto va en muro, piso o cielo, con altura, y dice a qué equipos sirve. Sin altura dicha queda "por definir": la norma no la da. Falta agregar el **extremo del edificio**: tablero, medidor, llave general, desgrasador, cámara, salida al techo. Sin él una red no tiene dónde llegar.

**3. Redes.** Un tramo une dos puntos por un recorrido con alturas, y lleva sección y pendiente si alguien las dijo. Lo dibuja el arquitecto o lo propone la IA, y él acepta. La app revisa choques, extremos sueltos y pendiente contra la guía. **No calcula diámetros, caudales ni protecciones:** eso es del proyectista.

## Operaciones para `ops-schema`

| Operación                                       | Etapa | Estado                                                                |
| ----------------------------------------------- | ----- | --------------------------------------------------------------------- |
| `equipment.place` y `equipment.set` con `needs` | 1     | en la rama; cambia a datos por servicio, con fuente                   |
| `service.add`, `service.set`, `service.delete`  | 2     | en la rama; se agrega `role`: conexión o extremo                      |
| `route.add`, `route.set`, `route.delete`        | 3     | nuevas: `service`, `from`, `to`, `path`, `section`, `slope`, `source` |

`route` y no `run`, porque `run` ya es la canaleta. Todo va dentro del documento del plano: no pide migración.

## Cómo calza con IFC

Acordado con Maqueta (`bim-ifc.md`): IFC4, identificador estable por plano y pieza (`e1:power` para una conexión) y un conjunto de propiedades `ArquiAgent`. Clases comprobadas en el esquema IFC4 ADD2 TC1.

| Dato                                | Clase                                                        | Sistema (`IfcDistributionSystem`)              |
| ----------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| conexión de un equipo               | `IfcDistributionPort`, dentro del equipo                     | el de su servicio                              |
| enchufe, tablero                    | `IfcOutlet`, `IfcElectricDistributionBoard`                  | `ELECTRICAL`                                   |
| pileta o canaleta; desgrasador      | `IfcWasteTerminal`; `IfcInterceptor` (`GREASE`)              | `WASTEWATER`                                   |
| toma de agua; de gas                | `IfcValve`                                                   | `DOMESTICCOLDWATER`, `DOMESTICHOTWATER`; `GAS` |
| rejilla de extracción; de inyección | `IfcAirTerminal`                                             | `EXHAUST`; `VENTILATION`                       |
| tramo                               | `IfcDuctSegment`, `IfcPipeSegment`, `IfcCableCarrierSegment` | el de su servicio                              |

Un equipo con conexiones sale con su clase (`IfcElectricAppliance`, `IfcSanitaryTerminal`…), no como pieza genérica: así puede llevar sus conexiones. Fuente y provisional van en `Origen`, `Certeza` y `Provisional`. Un punto sin altura sale marcado, nunca a una altura inventada.

## Primera entrega, chica

**Cuadro de instalaciones del plano:** una fila por equipo y una columna por servicio, con lo que dice su ficha y su enlace. Sirve ya: es lo que piden el eléctrico, el gasfíter y el de la campana.

- Se calcula desde el plano y la librería, como la lista de equipos. No cambia el esquema ni depende de la rama atrasada.
- Tres estados que no se confunden: lo dice la ficha, la ficha dice que no lleva, y **sin dato**. Un equipo sin ficha sale entero "sin dato".
- Suma los kW eléctricos solo de lo que tiene dato, y dice cuántos faltan. No es el cálculo del empalme.
- Pantalla, PDF y Excel. Solo equipos nuevos; lo existente, aparte.

Después: (2) poner al día la rama con el modelo de la etapa 1, y que un equipo traiga sus datos al elegirlo de la librería; (3) extremos del edificio y salida de puntos a IFC; (4) redes, partiendo por el ducto de la campana.

## Lo que decide Amaru

1. ¿Parto por el cuadro? Lo recomiendo: es lo más rápido y no choca con nadie.
2. ¿Qué red importa primero? Propongo la extracción: es la que más choca con vigas y cielos.
