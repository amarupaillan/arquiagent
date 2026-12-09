# Informe del spike S1 (W06): CADCraft sin interfaz

Estado: **prueba técnica desechable**. Esto **no** es el resultado de W04 (Sculta) y no está integrado con Sculta. La planta de prueba se construyó desde la lista de elementos de W04 en `raven/BRIEFS.md` (4 muros, 1 puerta, 1 ventana, cielo a 2650 mm, 1 cenefa, 4 equipos como cajas). Las coordenadas y nombres son de este spike.

Convención de rutas: `<HERRAMIENTAS>` es la carpeta fuera del repo donde está el zip y el binario extraído (`<HERRAMIENTAS>/cadcraft-0.21.0/`). Cada cifra de este informe sale de un JSON que genera el código: `out/run-final/run_report.json`, `out/public/public_report.json` y `out/probes/xdata_probes.json`.

## 1. Procedencia de CADCraft

| Dato | Valor | Cómo se verificó |
|---|---|---|
| Repositorio | `github.com/storytold/cadcraft` (oficial) | `gh repo view` |
| Versión fijada | **v0.21.0**, release estable (no prerelease), publicada 2026-11-28 | `gh release view v0.21.0` |
| Commit | `8c0f7658a3cadea9c9b303bd1cc80b5108328bc6` | `gh api …/git/refs/tags/v0.21.0`; coincide con `cadcraft-cli --version` |
| Licencia | GitHub la detecta como **Apache-2.0**; el README dice **MIT OR Apache-2.0** | `gh repo view`, README |
| Plataforma | darwin, **arm64**, macOS 26.2 | `uname -m`, `sw_vers` |
| Artefacto | `cadcraft-cli-0.21.0-macos-universal.zip` (71 861 325 B); binario universal x86_64 + arm64 | descarga desde la release oficial |
| sha256 del zip | `18419d96cc384c04c1939c35e3e73fd1958f195440a36d67004469122ff4b202` | `provenance.py`: igual a la constante y a su línea en `SHA256SUMS.txt`; igual al digest de GitHub |
| sha256 de `cadcraft-cli` | `d429ec597ecf5f0968c2fcf99b9b8775419aed33ef5f6574cfc362a6c7b1de2a` | `provenance.py` extrae el binario a un directorio nuevo y lo compara; `run_spike.py` se niega a ejecutar otro hash |
| Firma GPG de `SHA256SUMS.txt` | **Good signature** | **Paso manual, no automatizado**: `gpg --import release-signing-key.asc && gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt` (gnupg instalado con Homebrew) |
| Clave de firma | `2B76 741B 414A AD6C D33E 6312 13A0 05C0 B9D7 C3ED` ("ArtCraft Linux Release Signing Key") | viene dentro de la release; sin certificar en mi keyring |
| Firma de código macOS | presente, sin cadena de autoridad visible en `codesign -dv` | no validé más allá de eso (no ejecuté `spctl`) |
| Compilación desde fuente | **no** | no hay `cargo` ni `rustc`; no hice `cargo build --locked` |

**Limitación de procedencia.** La integridad está confirmada (sha256 con tres fuentes). La autenticidad solo está confirmada contra una clave que viene en la misma release. `docs/releasing.md` no publica una huella independiente, así que no hay ancla externa.

## 2. Qué funciona y qué no

### 2.1 Interfaz real de v0.21.0

Fuente: `docs/mcp.md` **del tag v0.21.0** (blob `534f4f1c821da0a1bc63ffc3a1ed17d67a342bf5`; copia en `<HERRAMIENTAS>/cadcraft-0.21.0/mcp-v0.21.0.md`). Verificado también en vivo.

- `cadcraft-cli mcp` sin flag arranca una sesión headless con `--automation-read-root` y `--automation-write-root`. Responde al `initialize` con `serverInfo.version = 0.21.0`.
- Herramientas MCP en `tools/list`: `command_line`, `script`, `execute`, `list_commands`, `inspect_drawing`, `query_entities`, `render`, `find_text`, `new_drawing`, `open`, `save`, `cancel`.
- `saveas` **no** es herramienta: es comando de `execute` (`{"command":"saveas","params":{"path","version":"2018"}}`).
- Las rutas relativas se resuelven contra el `cwd` del servidor (el directorio de salida). Por eso `run_spike.py` usa rutas absolutas.
- Algunos comandos devuelven `error` dentro del resultado (p. ej. `lisp`) sin `isError`. El cliente lo trata como fallo, y `probe_xdata.py` lo registra tal cual.

**Desfase de documentación (no corregido, solo registrado).** `docs/ARCHITECTURE.md` línea 74 cita `cadcraft-cli mcp --headless`. El flag no existe en v0.21.0 (`mcp --help` no lo lista; el tag dice "Headless: an in-process drawing session, no window"). `docs/mcp.md` **sí existe en `main`** (blob `34e39914eb2ba156f35d51d1b797d5e3474c3903`) y menciona `--headless`; el del tag no. `agent_folders` aparece en `main`, no en el tag ni en `tools/list`. `docs/ARCHITECTURE.md` línea 76 afirma que el ID estable va en XDATA del DXF; esto no se cumple con v0.21.0 (ver 2.2). No corregí ninguna de las dos líneas.

### 2.2 XDATA: qué se midió y qué no

Medido en la salida de CADCraft (`run_report.json`, `xdata_apps_cadcraft`):

- **XDATA de la aplicación `ARQUIAGENT` (nuestra): 0 entidades.** CADCraft no la escribió en esta planta.
- **XDATA de la aplicación `CADCRAFT`: 3 entidades**, las tres cotas (DIMENSION). Es XDATA propia de CADCraft, no es un fallo de la planta.

Sondeos con comandos exactos (`probe_xdata.py` → `out/probes/xdata_probes.json`, ejecutado en esta corrida):

| Sondeo | Respuesta de CADCraft |
|---|---|
| `lisp (regapp "ARQUIAGENT")` | `error: no function definition: REGAPP` (en `result.error`, `isError` falso) |
| `lisp (entmake (…) (list -3 (list "ARQUIAGENT" (cons 1000 "stable:probe"))))` | `value: nil`. El sondeo no comprueba si la entidad se creó |
| `lisp (entmake (…))` sin grupo `-3` | `value` con la lista de la LINE (sí funciona) |
| `block` con el handle `102` (en ese momento sin objeto válido; el `ATTDEF` quedó en `101`) | `block`: `no objects selected`. No aislé el caso de un `ATTDEF` solo |
| `rectang` + `block` sin `ATTDEF` + `insert` con `attribs` | `insert` devuelve `unknownTags: ["EQ_ID"]`: el atributo no se asigna |

Lo que **no** queda establecido: que XDATA de `ARQUIAGENT` sea imposible en CADCraft. Solo que no aparece con estos comandos en v0.21.0. Podría existir una vía que no encontré en la documentación del tag. Los sondeos de `-3` usan una sesión sin dibujo previo (`entlast` devolvió `nil` antes y después); no es una prueba de inserción sobre entidades existentes.

### 2.3 Lo que funciona

- Dibujo métrico, `units insunits=4` (`$INSUNITS` = 4 en el DXF), capas con `layer.new` y `layer.current`, rectángulos, texto, cotas lineales con `rotation`, `block` con rectángulo + `ATTDEF` y `keep:"delete"`, e `insert` con `attribs` (escribe `ATTRIB` `EQ_ID` = `E01`…`E04`).
- `saveas` a DXF 2018 (`AC1032`) y a DWG 2018 (cabecera `AC1032`). `export` a PDF (`%PDF-`).
- `cadcraft-cli convert` de DWG a DXF devolvió código 0.
- Los 39 pasos de la planta corrieron sin error (`steps_ok` 39 = `expected_steps` 39). Los handles aparecen en el DXF tal cual (`100`…`114`).

## 3. Planta de prueba: comparación por entidad

Corrida final: `out/run-final/` (ignorada por git). Datos de `run_report.json`:

- pasos OK **39 de 39**, errores de paso **0**, entidades esperadas **17**;
- **diferencias de contenido: 0** (`diffs_cadcraft` sin XDATA: 0);
- **diferencias de XDATA `ARQUIAGENT`: 17** (una por entidad, ver 2.2);
- copia sellada (postproceso ezdxf, no es salida de CADCraft): **0** diferencias de contenido y **0** de XDATA;
- entidades extra en el espacio modelo: **0**.

Tolerancias, explícitas en `compare.py`: **0,001 mm** para coordenadas y medidas lineales; **0,001 mm²** para el área del recinto (`AREA_TOL_MM2`).

**Tipos y capas.**

| Tipo | Escrito (especificación) | Releído (DXF de CADCraft) |
|---|---|---|
| LWPOLYLINE | 8 (4 muros, puerta, ventana, cenefa, recinto) | 8 |
| INSERT (equipo) | 4 | 4 |
| DIMENSION | 3 | 3 |
| TEXT | 2 | 2 |

Capas de D17 escritas: `A-MURO`, `A-MURO-DEMOLER`, `A-MURO-NUEVO`, `A-VANO`, `A-CENEFA`, `E-EQUIPO`, `A-COTA`, `A-TEXTO`, `A-RECINTO`. Releídas: las nueve, más `0` y `Defpoints`. `$INSUNITS` escrito 4 y leído 4. `ACADVER` AC1032.

**Cotas.** La medida se calcula desde los puntos de definición 13/14 (`dimension_from_defpoints`), se compara con el valor guardado y con el esperado. Resultado: 4000, 3000 y 900 mm, sin discrepancias entre puntos, valor guardado y esperado.

**Auditoría ezdxf de la salida de CADCraft** (`run_report.json`, `audit_cadcraft`): **fixes 0, errors 0**.

**Reactores (medido, sin conclusión).** `reactors_cadcraft`: **7 referencias declaradas, 7 marcadas no recíprocas**, todas hacia objetos DIMASSOC (polilíneas 100, 101 y 104; cotas 110, 111 y 112). La comprobación marca todas las referencias de los DXF públicos originales (100 de 100 y 149 de 149; ver 5), así que **no distingue un defecto de CADCraft**. No afirmo nada sobre DIMASSOC con esta medición.

Tabla por entidad (de `comparison_cadcraft`):

| stable_id | handle | tipo | capa | XDATA `ARQUIAGENT` | diferencias de contenido |
|---|---|---|---|---|---|
| wall-01 … wall-04 | 100–103 | LWPOLYLINE | A-MURO | no | ninguna |
| opening-door-01 / -window-01 | 104 / 105 | LWPOLYLINE | A-VANO | no | ninguna |
| soffit-01 | 106 | LWPOLYLINE | A-CENEFA | no | ninguna |
| room-01 | 107 | LWPOLYLINE | A-RECINTO | no | ninguna (área incluida) |
| equipment-E01 … E04 | 10C–10F | INSERT | E-EQUIPO | no | ninguna |
| dim-01 / -02 / -03 | 110–112 | DIMENSION | A-COTA | no | ninguna |
| text-sky-01 / text-title-01 | 113 / 114 | TEXT | A-TEXTO | no | ninguna |

Los dos objetos temporales del bloque (`def-rect`, `def-attdef`) se borraron, como se esperaba.

**Limitación de la cifra 17.** El número 17 es fijo en `tests/test_spike_cadcraft.py` y corresponde a esta planta. Si cambia `plant_w04_spec.py`, cambia el número.

## 4. DWG, PDF y conversión: qué se midió y qué no

- **DWG**: ezdxf no lee DWG; **no hay relectura directa**. Medido: cabecera `AC1032` y tamaño (24 726 B). `cadcraft-cli convert` lo pasó a DXF con código 0. Eso es **conversión de CADCraft, no verificación independiente**: el mismo motor escribe y lee.
- **PDF**: solo cabecera `%PDF-` y tamaño (4 322 B). **No medí el contenido.**

## 5. Lectura de DXF públicos: qué se pierde

Fuentes (dos planos de piso, licencia MIT según la API de GitHub; no abrí el archivo LICENSE directamente):

| Archivo | Repositorio y commit | Bytes | sha256 | Fecha de descarga | Verificación |
|---|---|---|---|---|---|
| `test_plan_01.dxf` | `swethamo7/ConvertToFrame` @ `a7a3b60c2eea` | 230 441 | `6bf51aab5f4a6bc3c54ca15592fdd7e7fe59dd4328bd937ba2c7952407740e8c` | 2026-12-09 (`MANIFEST.json`) | blob SHA-1 de git coincide |
| `test_plan_02_gf.dxf` | ídem | 263 708 | `8fff41ffec274d8b83ad7faa29e281dc2d228944eb905ddd24db970ea61f8027` | 2026-12-09 | blob SHA-1 de git coincide |

Descargados por `inspect_public.py` con `curl` a `.cache/public-dxf-20261209/` (directorio nuevo, ignorado por git). Se leen con ezdxf en modo `python -I`.

**Lo que ezdxf reporta al leer el original** (`public_report.json`, `sources[].read_with_ezdxf`):

| | test_plan_01 | test_plan_02_gf |
|---|---|---|
| `$INSUNITS` | 4 (mm) | **5 (cm)** |
| Capas | 12 | 11 |
| Espacio modelo | LINE 102, LWPOLYLINE 29, ARC 7, MULTILEADER 1, DIMENSION 24 | LINE 237, LWPOLYLINE 44, ARC 13, DIMENSION 28 |
| Bloques de usuario | 2 anónimos (14 LWPOLYLINE) | ninguno |
| Auditoría: errores / reparaciones | 0 / **1** (`Removed empty group "*A7"`) | 0 / **0** |

No hay HATCH, SPLINE, TEXT ni MTEXT en estos dos archivos, así que **no probé esos tipos**.

**Importación con CADCraft (conversión DXF→DXF), antes/después por entidad:**

| | test_plan_01 | test_plan_02_gf |
|---|---|---|
| Entidades antes / después | 163 / 163 | 322 / 322 |
| Iguales por handle y geometría | 163 de 163 | 322 de 322 |
| Cambiadas / faltantes / extra | **0 / 0 / 0** | **0 / 0 / 0** |
| `$INSUNITS` antes / después | 4 / 4 | 5 / 5 |
| Capas antes / después | 12 / 12, iguales | 11 / 11, iguales |
| **Reparaciones ezdxf en la salida de CADCraft** | **39** | **70** |
| Desglose de las reparaciones | 39 × `… does not have group as persistent reactor` (LWPOLYLINE 18, LINE 15, ARC 6) | 70 × `… does not have group as persistent reactor` (LINE 31, LWPOLYLINE 28, ARC 11) |

Lectura: el original de `test_plan_01` no tenía reparaciones de ese tipo (solo "Removed empty group"), y el original de `test_plan_02_gf` no tenía ninguna. **Después de pasar por CADCraft aparecen 39 y 70 reparaciones de reactor de GROUP.** Es lo único medido que cambia con la importación. No son errores de auditoría (0 en ambos casos).

**Reciprocidad de reactores en estos archivos:** `reactors_before` / `reactors_after`: 100/100 → 88/88 en `test_plan_01`, y 149/149 → 149/149 en `test_plan_02_gf`. La comprobación marca **todas** las referencias, también en el original, así que no la uso como evidencia (ver 3).

**Límites:** `DIMENSION` se compara por medida, capa y tipo; `MULTILEADER` solo por tipo y capa. Los bloques anónimos y los estilos se comparan por nombre y conteo, no por contenido.

## 6. Qué quedó sin medir, y por qué

- **Contenido de DWG**: no hay lector independiente (ezdxf solo lee DXF). Sin AutoCAD, no puedo verificarlo.
- **Contenido de PDF**: solo cabecera y tamaño.
- **XDATA `ARQUIAGENT` por otra vía en CADCraft**: no encontré una en la documentación del tag (ver 2.2).
- **HATCH, SPLINE, MTEXT, bloques dinámicos, fuentes TrueType**: no están en la planta ni en los dos DXF públicos.
- **Significado de los reactores DIMASSOC**: medido, no interpretado (ver 3).
- **Visores gratuitos y apertura en AutoCAD**: no hechos.
- **Windows y Linux**: fuera de alcance (esta máquina es macOS arm64).
- **Compilación desde fuente**: no hecha; se usó el binario firmado de la release.

## 7. Limitaciones

- Una planta sintética (17 entidades, número fijo en las pruebas) y dos planos públicos. La muestra es pequeña.
- CADCraft está en desarrollo temprano (README: "early development").
- La procedencia depende de una clave que viene en la misma release; la firma GPG sigue siendo un paso manual.
- El spike no prueba Sculta ni la integración con W04.
- `spikes/` queda fuera del workspace uv de la raíz. El CI de la raíz (`ruff check .`, `mypy` y `pytest` con `testpaths=services`) **no ejecuta** estas pruebas; las corrí con los mismos comandos dentro de `spikes/s1-cadcraft`.

## 8. Recomendación

**Recomendación explícita: ezdxf puro para escribir el DXF de la planta, y CADCraft solo como importador por ahora. Para DWG, la evidencia no alcanza para decidir.**

Con qué datos:

1. CADCraft escribió la planta sin diferencias de contenido en 17 de 17 entidades (tipos, capas, coordenadas, textos, medidas, bloques, atributos, `$INSUNITS`) y con 0 reparaciones de auditoría. Eso favorece a CADCraft como escritor de geometría.
2. **No escribe XDATA `ARQUIAGENT`** con los comandos probados (2.2). `docs/ARCHITECTURE.md` línea 76 guarda el ID estable en XDATA del DXF. Sin esa XDATA, el ID depende de un postproceso con ezdxf, y ezdxf queda en la ruta crítica.
3. Sobre DXF públicos, CADCraft conserva las entidades (163/163 y 322/322, sin cambios de geometría), pero añade **39 y 70 reparaciones de reactor de GROUP** que antes no había.
4. ezdxf escribe XDATA y `$INSUNITS`. En pruebas en memoria (`tests/builder.py`) produjo un documento con los 17 stable_id y 0 diferencias. Eso prueba la capacidad de ezdxf, **no** un flujo real de escritura de la planta.
5. DWG: solo tengo cabecera y una conversión de CADCraft consigo mismo. No puedo afirmar que CADCraft escriba DWG correctamente.

**Posible choque con `docs/DECISIONS.md` (bloqueo, no lo cambié):** D5 y D16 dicen que CADCraft es el motor de exportación, y `docs/ARCHITECTURE.md` lo deja como ruta principal, con ezdxf puro como plan B "si CADCraft falla el spike S1". Esta recomendación pide activar el plan B para el DXF, con CADCraft como importador. Eso cambia el rol de CADCraft en D5. **Decisión del orquestador o del dueño antes de cambiar D5.** Según el criterio de ROADMAP S1 ("ezdxf relee lo escrito sin diferencias"), CADCraft pasa en contenido y falla en XDATA; ese criterio hay que interpretarlo explícitamente.

## 9. Archivos, reproducción y pruebas

- Código: `spikes/s1-cadcraft/`: `cadcraft_mcp.py`, `plant_w04_spec.py`, `run_spike.py`, `compare.py`, `audit.py`, `inspect_public.py`, `probe_xdata.py`, `provenance.py`, `tests/`.
- Procedencia reproducible: `uv run python provenance.py --zip <HERRAMIENTAS>/cadcraft-0.21.0/cadcraft-cli-0.21.0-macos-universal.zip --sums <HERRAMIENTAS>/cadcraft-0.21.0/SHA256SUMS.txt --dest <HERRAMIENTAS>/cadcraft-0.21.0/provenance-check`. Binario resultante: `<HERRAMIENTAS>/cadcraft-0.21.0/provenance-check/cadcraft-cli` (el de trabajo está en `<HERRAMIENTAS>/cadcraft-0.21.0/extract/cadcraft-cli-0.21.0-macos-universal/cadcraft-cli`).
- Versiones: `versions.lock.md` (CADCraft y ezdxf 1.4.5). `spikes/s1-cadcraft/uv.lock` fija las dependencias del spike.
- Salidas ignoradas por git: `spikes/s1-cadcraft/out/` y `spikes/s1-cadcraft/.cache/`. `.DS_Store` se añadió al `.gitignore` de la raíz.
- Binario y zip: fuera del repo, en `<HERRAMIENTAS>/cadcraft-0.21.0/`.

Comandos ejecutados y resultados de la corrida de cierre:

- `cd spikes/s1-cadcraft && uv run pytest -v`: línea final `27 passed, 2 skipped`.
- Omitidas (2):
  - `tests/test_spike_cadcraft.py::test_cadcraft_plant_roundtrip`: falta la variable `CADCRAFT_CLI` (ruta al `cadcraft-cli` v0.21.0 verificado).
  - `tests/test_spike_public.py::test_public_plans_are_read_and_imported`: falta `CADCRAFT_CLI`; además, aunque hubiera binario, faltaría la caché de DXF públicos (ejecutar `inspect_public.py` para descargarla).
- `cd spikes/s1-cadcraft && uv run ruff check .`: `All checks passed!`.
- `cd spikes/s1-cadcraft && uv run mypy`: `Success: no issues found in 8 source files`.

**Alcance de esta corrida:** la comparación de 17 entidades, XDATA, DWG/PDF y la lectura de DXF públicos NO se re-ejecutaron en esta corrida (el binario CADCraft no estaba disponible). Esos resultados se apoyan en la corrida previa del autor, documentada en las secciones 2 a 5.
