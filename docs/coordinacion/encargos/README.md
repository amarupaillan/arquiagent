# Plan de ejecución

Escrito el 2026-12-23, 16:35 (Chile), por el chat coordinador ("Monitor"). El qué y el porqué están en `../plan-maestro.md`. Aquí está quién hace qué ahora.

## Chats y encargos

| Chat de hoy | Nombre nuevo | Encargo | Estado |
|---|---|---|---|
| Integration session A merge | Integrador | `01-integrador.md` | Parte ya |
| Integration session B importer | Lector de planos | `02-lector.md` | Parte ya |
| Integration diagnosis and unblocking | Revisor | `03-revisor.md` | Parte cuando el Integrador abra su PR |
| ArquiAgent supplier scraper design | Catálogo | `04-catalogo.md` | Parte ya |
| Levanta v2 cloud integration | Levanta y 3D | `05-levanta-y-3d.md` | Parte ya |
| ArquiAgent mesa F nocturno | Asistente | `06-asistente.md` | Parte ya |
| ArquiAgent instalaciones trabajo E | Instalaciones | `07-instalaciones.md` | Parte ya |
| Tres trabajos ArquiAgent | Cierre de Tres trabajos | `08-cierre-tres-trabajos.md` | Guarda y termina |
| Modal render test con plano CAD | Render | `09-render.md` | Tarea corta |
| ArquiAgent design session | Diseño | `10-diseno.md` | Tarea corta y espera |
| ArquiAgent Claude Code Cloud flow test | – | – | Terminó; se puede archivar |
| Hilo de T3 en el Mac | – | `11-despliegue-mac.md` | Cuando `main` cambie |

**Modelos:** los chats que ya existen siguen con el que tienen (los que revisé usan Opus 5.6); cambiarlo a mitad de camino sale más caro que dejarlo. Los chats nuevos de las etapas 3 (Componentes) y 6 (Maqueta) se abren con Opus 5.6 cuando su etapa parta.

## Orden

1. **Ahora, en paralelo:** Integrador (etapa 0), Lector, Catálogo, Levanta y 3D, Asistente, Instalaciones, Render, Diseño y el cierre de Tres trabajos. No comparten carpetas: cada uno prepara lo suyo contra la rama de integración.
2. **Cuando el Integrador abra el PR:** el Revisor lo mira. Con pruebas en verde y su veredicto, entra a `main`.
3. **Mac:** `11-despliegue-mac.md`. El papá prueba un PDF en el iPad.
4. **Segunda tanda:** el Integrador une una rama por vez, en el orden de su encargo. Después de cada una, las que siguen se ponen al día.
5. **Chats nuevos:** Componentes (etapa 3) cuando termine la segunda tanda; Maqueta (etapa 6) cuando termine la 3.

## Lo que hace Amaru

1. Aprobar el permiso pendiente en el Integrador y en el Lector, y dejar los chats en modo Auto.
2. Si un chat pregunta si sigue el encargo del coordinador: sí.
3. En el Mac, cuando `main` cambie: contraseña para el respaldo y pegar un archivo en Supabase.
4. Probar en el iPad con el papá.
| – (nuevo) | Maqueta y componentes | `12-expertos.md` parte D | Parte el 24 dic |

Desde el 24 dic manda además `12-expertos.md`: lectura por capas y zonas, bases de conocimiento, librería bloqueada y diseñador de componentes.
| 13 | [Datos: fichas, librería, cortes y BIM](13-datos-y-bim.md) | Lector, Catálogo, Maqueta, Instalaciones | 26 dic |
