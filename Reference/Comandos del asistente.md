# Comandos del asistente

Para empezar: abre una terminal en la carpeta del vault y escribe `gemini`. Luego escribe cualquiera de estos:

| Di | Qué pasa |
|---|---|
| `morning` | Crea la nota de hoy, arrastra las tareas y te da tu top 3 |
| `capture: <lo que sea>` | Lo guarda en Inbox |
| `process inbox` | Propone a dónde va cada captura y la mueve cuando apruebas |
| `new project: <nombre>` | Crea una nota de proyecto y te hace unas preguntas |
| `end of day` | Registra el día y lista las tareas para mañana |
| `weekly review` | Repasa la semana y fija las prioridades de la siguiente |
| `system check` | Batería, disco, memoria, procesos pesados y uptime |
| `find big files in <carpeta>` | Lista los archivos más grandes |
| `clean downloads` | Reporta archivos viejos o grandes en Descargas (pregunta antes de borrar) |
| `entrevístame para llenar About Me` | Arma tu perfil |
| `ingest` / `ingest <archivo>` | Convierte los archivos nuevos de `Raw/` en páginas del `Wiki/` |
| `ask: <pregunta>` | Responde desde tu wiki, con citas, y ofrece guardar las buenas respuestas |
| `lint` | Chequeo del wiki: contradicciones, huérfanas y links rotos → `Wiki/lint-report.md` |

También funcionan las peticiones naturales: "¿qué está alentando mi laptop?", "¿en qué trabajé la semana pasada?", "recuérdame qué decidí sobre X".

## Tu wiki
- Suelta cualquier fuente en **`Raw/`** sin tocarla y di `ingest`.
- **`Wiki/`** lo escribe el asistente; tú solo lo lees. Empieza en `Wiki/index.md` y usa la vista de grafo para ver las conexiones.
- Estado en cualquier momento: `powershell -ExecutionPolicy Bypass -File Scripts/wiki-status.ps1`
