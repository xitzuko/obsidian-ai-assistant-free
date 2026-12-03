# 🧠 Gemini + Obsidian: tu asistente personal con memoria

Un tutorial y una plantilla lista para convertir **Obsidian** en el cerebro de un asistente personal con **Gemini CLI**.

Gemini lee y escribe directo en tus notas. Con eso:
- organiza tu día con un briefing cada mañana, que puede correr solo al prender la PC;
- lleva tus proyectos y tareas;
- recuerda quién eres y cómo te gusta trabajar;
- y va construyendo un **wiki personal** que crece con cada artículo, video o nota que le des.

> **Dos ediciones:** esta es la **gratis**, con [Gemini CLI](https://github.com/google-gemini/gemini-cli) de Google, con una **API key gratis** de Google AI Studio. Si tienes Claude Pro/Max, usa la **[edición Claude](https://github.com/xitzuko/claude-obsidian-assistant)**, que es la original y la más capaz.
> Las dos tienen instalador automático (sección 3), y tus notas sirven en ambas: puedes cambiarte cuando quieras.

> No es una app ni un plugin. Son **carpetas de notas + un archivo de instrucciones (`GEMINI.md`)**. Todo es texto plano en tu PC y lo puedes cambiar como quieras.

---

## 📖 Índice
1. [Cómo funciona](#1-cómo-funciona)
2. [Qué necesitas](#2-qué-necesitas)
3. [Instalación (15 min)](#3-instalación-15-min)
4. [Primeros pasos](#4-primeros-pasos)
5. [Los comandos](#5-los-comandos)
6. [El wiki que se escribe solo](#6-el-wiki-que-se-escribe-solo)
7. [Extra: morning automático al prender la PC](#7-extra-morning-automático-al-prender-la-pc)
8. [Extra: sincronizar varias PCs con GitHub](#8-extra-sincronizar-varias-pcs-con-github)
9. [Extra: el dashboard](#9-extra-el-dashboard)
10. [Personalízalo](#10-personalízalo)
11. [Problemas comunes](#11-problemas-comunes)

---

## 1. Cómo funciona

```
      Tú ──"morning" / "ingest" / "ask: ..."──►  Gemini CLI
                                                    │
                       1. lee GEMINI.md (sus reglas y rutinas)
                       2. lee About Me.md (quién eres)
                       3. lee y escribe tus notas
                                                    │
                                                    ▼
                          ┌──────── Vault de Obsidian ────────┐
                          │ About Me.md   Daily/   Projects/  │
                          │ Inbox/        Raw/     Wiki/      │
                          └───────────────────────────────────┘
                                                    │
      Tú ◄──────── lees todo bonito en Obsidian ────┘
```

La clave es **`GEMINI.md`**. Gemini CLI lee automáticamente ese archivo al abrir una carpeta, así que ahí van su personalidad, sus reglas y sus rutinas. Escribes "morning" y Gemini sigue la receta que está ahí.

**Obsidian** es solo la ventana bonita para leer las notas: enlaces, grafo, checkboxes. Gemini no necesita Obsidian abierto; trabaja directo sobre los archivos `.md`.

### Las carpetas
| Carpeta | Quién escribe | Para qué |
|---|---|---|
| `GEMINI.md` | tú (y Gemini propone cambios) | El "cerebro": reglas, personalidad y rutinas |
| `About Me.md` | tú + Gemini | Quién eres, metas, personas, cumpleaños. Se lee en cada sesión. |
| `Inbox/` | tú | Capturas rápidas sin ordenar |
| `Daily/` | tú + Gemini | Una nota por día con briefing, tareas y log |
| `Projects/` | tú + Gemini | Un archivo por proyecto: objetivo, siguientes acciones y log |
| `Raw/` | tú (**Gemini nunca lo edita**) | Fuentes: artículos, transcripciones, PDFs |
| `Wiki/` | **solo Gemini** | Conocimiento compilado de Raw y de tus conversaciones |
| `Reference/` | tú | Tus manuales (la lista de comandos está aquí) |
| `Templates/` | tú | Plantillas para la nota diaria y los proyectos |
| `Scripts/` | tú + Gemini | Helpers de PowerShell (chequeo del wiki, del sistema, morning automático) y el dashboard web (`Scripts/hud/`) |

**La regla de oro:** `Daily/` y `Projects/` son para **hacer**. `Wiki/` es para **saber**.

---

## 2. Qué necesitas

- **Windows 10/11.** Los scripts son de PowerShell; en Mac o Linux todo lo demás funciona igual.
- **[Obsidian](https://obsidian.md)**, gratis.
- **[Gemini CLI](https://github.com/google-gemini/gemini-cli)**, el agente de terminal de Google. Necesita [Node.js](https://nodejs.org) (el instalador lo pone solo).
- **Una API key gratis de [Google AI Studio](https://aistudio.google.com/apikey).** Solo necesitas una cuenta de Google. El plan gratis usa los modelos **Flash** y tiene límite diario.

> ℹ️ **Desde el 18 de junio de 2026, Gemini CLI ya no acepta el login gratis con cuenta de Google** (sale *"This client is no longer supported for Gemini Code Assist for individuals"*). Por eso esta edición usa una API key. Google sugiere migrar a [Antigravity CLI](https://antigravity.google); si prefieres esa ruta, también lee `GEMINI.md`, pero esta plantilla no la cubre todavía.

> ⚠️ Los límites gratuitos los decide Google y pueden cambiar. Revísalos en la página de precios de la Gemini API. **La API key es secreta:** nunca la pegues en una nota del vault (terminaría en git).
> Si un día se te acaban, las rutinas ligeras (`capture:`, `morning`) gastan poco; deja `ingest` y `lint` para otro día.

---

## 3. Instalación (15 min)

### ⚡ Instalación automática (recomendada, Windows)
Abre **PowerShell** (no hace falta como administrador) y pega:
```powershell
irm https://raw.githubusercontent.com/xitzuko/obsidian-ai-assistant-free/main/install.ps1 | iex
```
El script:
1. te pregunta dónde crear el vault (por defecto `C:\Users\<tú>\Asistente`) y nunca escribe en una carpeta con archivos;
2. descarga esta plantilla;
3. deja Obsidian configurado: plugins Templater, Dataview y Tasks, notas diarias en `Daily/` y adjuntos en `Raw/assets`;
4. instala lo que falte: Obsidian y Node.js (con winget) y Gemini CLI (con npm);
5. opcional: activa el morning automático (sección 7).

Al terminar, abre una terminal nueva, entra a la carpeta y escribe `gemini`. La primera vez elige **Use Gemini API Key**. La key se crea gratis en [Google AI Studio](https://aistudio.google.com/apikey); guárdala con `powershell -ExecutionPolicy Bypass -File Scripts\set-gemini-key.ps1` (el instalador ya lo ofrece). Sigue en [4. Primeros pasos](#4-primeros-pasos).

> 💡 Antes de correr un script de internet, puedes leerlo: [install.ps1](install.ps1).
> Si Obsidian pregunta *"Trust author and enable plugins"*, elige confiar: son los 3 plugins de arriba.

### Instalación manual

### Paso 1: Descarga la plantilla
Elige una opción:
- **Opción A (fácil):** botón verde **Code → Download ZIP**, descomprímelo y renombra la carpeta. Por ejemplo, `C:\Asistente`.
- **Opción B (con git):** **Use this template** → crea tu repo **privado** → clónalo.

> 🔒 Si usas GitHub, que tu copia sea **privada**. Tus notas diarias y tu About Me son personales.

### Paso 2: Ábrela en Obsidian
1. Obsidian → **Open folder as vault** → elige tu carpeta.
2. Settings → **Community plugins** → **Turn on** → **Browse**, e instala y activa:
   - **Templater:** en sus opciones, *Template folder location* = `Templates`.
   - **Dataview:** sirve para tablas y consultas.
   - **Tasks:** checkboxes con fechas 📅.
3. Settings → **Daily notes** (plugin core): carpeta `Daily`, formato `YYYY-MM-DD`, plantilla `Templates/Nota diaria`.
4. Opcional: Settings → **Files and links** → *Default location for new attachments* = `Raw/assets`.

### Paso 3: Instala Gemini CLI
En PowerShell, instala Node.js y luego Gemini CLI (cierra y abre PowerShell entre los dos):
```powershell
winget install --id OpenJS.NodeJS.LTS -e
```
```powershell
npm.cmd install -g @google/gemini-cli
```

### Paso 4: Abre el vault en Gemini CLI
```powershell
cd C:\Asistente
```
```powershell
gemini
```
La primera vez elige **Use Gemini API Key**. La key se crea gratis en [Google AI Studio](https://aistudio.google.com/apikey); guárdala con `powershell -ExecutionPolicy Bypass -File Scripts\set-gemini-key.ps1` (el instalador ya lo ofrece).

Listo. Gemini ya leyó tu `GEMINI.md`.

---

## 4. Primeros pasos

1. **Preséntate.** Escribe:
   > entrevístame para llenar About Me

   Gemini te hace preguntas y llena el archivo. Entre más le cuentes (metas, horario, personas importantes y sus cumpleaños), mejores serán los briefings.
2. **Tu primer día.** Escribe `morning`. Crea la nota de hoy y te da tus 3 prioridades.
3. **Un proyecto.** Escribe `new project: Aprender guitarra`.
4. **Algo para el wiki.** Pega un artículo o la transcripción de un video en `Raw/` y escribe `ingest`.
5. **Al final del día,** escribe `end of day`.

---

## 5. Los comandos

| Escribe | Qué pasa |
|---|---|
| `morning` | Nota del día, tareas arrastradas (avisa si llevan días), fechas vencidas, cumpleaños cercanos y top 3 |
| `capture: <texto>` | Guarda una idea en `Inbox/` |
| `process inbox` | Propone a dónde va cada captura y la mueve cuando apruebas |
| `new project: <nombre>` | Crea un proyecto y te pregunta el objetivo |
| `end of day` | Resume el día y deja tareas para mañana |
| `weekly review` | Repasa los últimos 7 días y fija las 3 prioridades de la semana |
| `ingest` | Convierte lo nuevo de `Raw/` en páginas del wiki |
| `ask: <pregunta>` | Responde usando tu wiki, con citas |
| `lint` | Revisa la salud del wiki: contradicciones, links rotos, huecos |
| `system check` | Batería, disco, RAM y procesos pesados |
| `find big files in <carpeta>` | Los archivos más pesados |
| `hud` | Abre el dashboard web, con chat |
| `clean downloads` | Reporta qué sobra en Descargas (no borra sin preguntar) |

También puedes hablarle normal: *"¿qué tengo pendiente esta semana?"*, *"¿qué decidí sobre X?"*, *"muévele la fecha a esta tarea"*.

---

## 6. El wiki que se escribe solo

Está basado en el patrón **LLM Wiki**: tú juntas fuentes y la IA las compila en un wiki enlazado.

1. Guardas una fuente en `Raw/`: un artículo con el **Obsidian Web Clipper**, la transcripción de un video, un PDF o tus notas.
2. Escribes `ingest`.
3. Gemini:
   - te dice los puntos clave;
   - crea `Wiki/sources/src - <título>.md`;
   - actualiza o crea las páginas de **temas** y **entidades** relacionadas;
   - **marca las contradicciones** si algo choca con lo que ya sabías;
   - actualiza `Wiki/index.md` y `Wiki/log.md`.
4. Luego preguntas `ask: ...` y te responde citando tus propias fuentes.

Con el tiempo, abre la **vista de grafo** de Obsidian: verás cómo se conectan las ideas.

Las reglas que lo mantienen ordenado:
- `Raw/` nunca se edita: es la fuente de verdad.
- Todo en el wiki lleva su fuente.
- Las buenas respuestas se guardan en `Wiki/answers/`.
- `Scripts/wiki-status.ps1` detecta lo pendiente, las páginas huérfanas y los links rotos.

---

## 7. Extra: morning automático al prender la PC

Al iniciar sesión en Windows, Gemini corre el `morning` solo y te abre la nota del día con el briefing ya escrito.

Necesitas Gemini CLI instalado y haber iniciado sesión al menos una vez (escribe `gemini` con la API key guardada con `Scripts\set-gemini-key.ps1`: el morning automático la lee de ahí). En esta edición Gemini solo edita las notas; el script hace el commit de git por él. Luego corre:
```powershell
powershell -ExecutionPolicy Bypass -File C:\Asistente\Scripts\install-morning-task.ps1
```

Para probarlo sin reiniciar:
```powershell
Start-ScheduledTask -TaskName 'Assistant - Morning'
```

- Corre **una vez al día**. El log queda en `Scripts\logs\`.
- Para cambiar el idioma del briefing, agrega `-Language english` al comando de instalación.
- Para desactivarlo: Programador de tareas → *Assistant - Morning* → Deshabilitar.

---

## 8. Extra: sincronizar varias PCs con GitHub

Si usas el asistente en más de una PC (laptop + PC de escritorio):

1. Ten tu vault en un **repo privado** de GitHub (Paso 1, opción B).
2. En cada PC instala git y GitHub CLI, inicia sesión y clona:
   ```powershell
   winget install --id Git.Git -e
   ```
   ```powershell
   winget install --id GitHub.cli -e
   ```
   ```powershell
   gh auth login --web
   ```
   ```powershell
   gh auth setup-git
   ```
   ```powershell
   gh repo clone <tu-usuario>/<tu-repo> C:\Asistente
   ```
3. En Obsidian instala el plugin **Git** (de Vinzent03). En sus opciones activa *Auto commit-and-sync* cada 5 min, *Auto pull* cada 5 min y *Pull on startup*.
4. `GEMINI.md` ya trae la sección **Control de versiones**: Gemini hace `git pull` al empezar y commit + push después de cada rutina.

Si las dos PCs se prenden el mismo día, la primera escribe el briefing y la segunda solo lo descarga y abre la nota.

---

## 9. Extra: el dashboard

Dos paneles que leen las mismas notas:

| | Qué es | Cómo se abre |
|---|---|---|
| **Dashboard web** | Una página local (http://localhost:7777) con saludo, reloj, hábitos de la semana, pendientes, calendario, proyectos, editor de notas y **chat con Gemini** | Abre `hud://open` en el navegador (guárdalo como marcador), escribe `hud` en Gemini, o doble clic en `Scripts\hud.cmd` |
| **Dashboard de Obsidian** | La nota `Dashboard.md`: lo mismo dentro de Obsidian, más un mapa 3D de tu bóveda | Ábrela en Obsidian (usa Dataview, que el instalador deja listo) |

En los dos se marcan tareas y hábitos con un clic. Ninguno crea notas por su cuenta.

**El dashboard web se edita como Notion.**
- En el menú lateral, **Páginas** trae *Inicio* y un *Student dashboard* (horario de clases, pomodoro, entregas y exámenes, apuntes recientes, plan de estudio). Al pasar el cursor por el título de la sección aparece **+**, que crea una página nueva; **···** junto a cada página la renombra, le cambia el icono o la portada, la duplica o la borra.
- Cada página es una cuadrícula de bloques. Al pasar el cursor sobre uno aparecen **+** (agrega otro debajo) y **⋮⋮** (arrástralo para moverlo; un clic abre su menú: configurar, duplicar, ancho completo, mover a otra página, eliminar). La esquina inferior derecha cambia su tamaño, y **Ctrl Z** deshace.
- El horario se llena con doble clic, una clase por línea: `Lun 07:00-08:30 Cálculo | Aula 1101`.
- El diseño se guarda en `Scripts/hud/layout.json` (si lo borras, vuelve el diseño de fábrica). La nota `Dashboard.md` de Obsidian no cambia: es fija.

**Configúralo** en `Scripts/hud/dashboard.json` (lo leen los dos):
- `assistant`: el nombre de tu asistente. `salutation`: cómo te llama (`"sir"`, tu nombre, o vacío).
- `title`, `icon` y `quote`: el encabezado.
- `habits`: tus hábitos. Con `"auto": "texto"`, el hábito se marca solo cuando completas una tarea que contiene ese texto.
- `study`: un plan de estudio opcional, con horario, fases, racha y cuenta regresiva. Cambia `"enabled": false` a `true` y pon tus fechas.
- `music`: un link de Spotify para el reproductor del menú.
- Fotos: el banner va en `Scripts/hud/banner/` y tu foto de perfil en `Scripts/hud/icon/`.

**El chat** usa Gemini CLI con tu API key, así que cada mensaje cuenta para el límite diario gratis. En `dashboard.json` → `chat`, `permissionMode: "acceptEdits"` le deja editar notas, y `"default"` lo deja en solo lectura. `model` puede quedarse vacío (usa el de Gemini CLI) o llevar un modelo, por ejemplo `gemini-2.5-flash`.

**Voz (opcional):** `powershell -ExecutionPolicy Bypass -File Scripts\setup-voice.ps1` instala el dictado local (whisper.cpp) y voces gratis (edge-tts, necesita Python). Después, botón del micrófono o `Ctrl Espacio`.

**El enlace `hud://open`** arranca el servidor si está apagado y abre la página. El instalador lo registra; si instalaste a mano, corre una vez `powershell -ExecutionPolicy Bypass -File Scripts\register-hud-link.ps1` (en cada PC, y otra vez si mueves el vault). La primera vez el navegador pregunta si abrir *Windows PowerShell*: marca *permitir siempre*.

El servidor solo escucha en tu PC (localhost) y se apaga solo tras 30 min sin la página abierta. Para apagarlo ya: el botón ⏻ o `Scripts\hud.ps1 -Stop`. Si el vault tiene remoto de GitHub (sección 8), lo que marques en la web se sube solo.

---

## 10. Personalízalo

Todo vive en `GEMINI.md`. Ábrelo y cámbialo:
- **Personalidad:** formal, relajado, sarcástico, como un mayordomo inglés… tú decides.
- **Rutinas nuevas.** Agrega una sección como esta:
  ```markdown
  ### "gym"
  1. Lee Projects/Gym.md y dime qué toca hoy según el día de la semana.
  2. Cuando termine, anota peso y repeticiones en el log del proyecto.
  ```
- **Idioma:** Gemini responde en el idioma en que le escribas.
- **Que lo mejore solo:** dile *"esta rutina no me sirve, propón un cambio a GEMINI.md"*.

Idea de rutina divertida: una frase de despedida que apague la PC.
```markdown
### "buenas noches" (como despedida)
Apaga la PC en 10 s: `shutdown /s /t 10 /c "Buenas noches. Cancelar: shutdown /a"`, y responde con una línea.
No lo hagas si "buenas noches" es solo un saludo al empezar la conversación.
```

---

## 11. Problemas comunes

| Problema | Solución |
|---|---|
| Gemini no sigue las rutinas | Revisa que abriste **la carpeta del vault** (donde está `GEMINI.md`), no una subcarpeta. |
| Las plantillas salen con `<% tp... %>` | Templater no está activo, o su *Template folder* no es `Templates`. Gemini las rellena igual cuando él crea la nota. |
| "running scripts is disabled" en PowerShell | Usa `powershell -ExecutionPolicy Bypass -File <script>` como en los ejemplos. |
| `npm.ps1` / `gemini.ps1` "cannot be loaded because running scripts is disabled" | Windows bloquea los scripts de PowerShell. Opción 1: usa `npm.cmd` y `gemini.cmd` en vez de `npm` y `gemini`. Opción 2 (una vez, sin admin): `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. El instalador ya pregunta esto. |
| `gemini` no se reconoce | Cierra y abre la terminal. Si sigue, corre `npm.cmd install -g @google/gemini-cli` otra vez. |
| "This client is no longer supported for Gemini Code Assist for individuals" | Elegiste *Sign in with Google*, que Google cerró el 2026-06-18. Elige **Use Gemini API Key** y corre `Scripts\set-gemini-key.ps1`. Si ya habías elegido Google, escribe `/auth` dentro de Gemini para cambiarlo. |
| La key nueva dice cuota 0 / "limit: 0" | Algunas keys nuevas tardan en tener cuota o la piden activar en AI Studio. Revisa la key en [aistudio.google.com](https://aistudio.google.com/apikey); si sigue en 0, crea otra. |
| Error de cuota con un modelo Pro | El plan gratis es solo para modelos Flash. Escribe `/model` dentro de Gemini y elige uno Flash. |
| "Quota exceeded" / límite diario | Se acabó el nivel gratis de hoy. Espera al día siguiente o usa la [edición Claude](https://github.com/xitzuko/claude-obsidian-assistant). |
| El morning automático no corrió | Revisa `Scripts\logs\morning-<fecha>.log` y que exista la tarea *Assistant - Morning*. |
| `git push` rechazado | La otra PC subió algo. Corre `git pull --rebase` y después `git push`. |
| Obsidian Git dice "install Git for Windows" | Instala git (sección 8) y reinicia Obsidian. |
| `Dashboard.md` se ve como código | En Obsidian: *Settings → Dataview → Enable JavaScript Queries*. Y activa el snippet *asistente-hud* en *Appearance → CSS snippets*. |
| `hud://open` no hace nada | Corre `Scripts\register-hud-link.ps1` (falta registrarlo en esta PC, o moviste el vault). |
| El dashboard web no abre | Corre `Scripts\hud.ps1 -Stop` y vuelve a abrirlo. Si sigue, otro programa usa el puerto 7777: `Scripts\hud.ps1 -Port 7778`. |

---

### Créditos
- Patrón **LLM Wiki**: compilar fuentes en un wiki mantenido por la IA en lugar de solo buscar en ellas.
- Hecho con [Obsidian](https://obsidian.md) y [Gemini CLI](https://github.com/google-gemini/gemini-cli). Edición original: [claude-obsidian-assistant](https://github.com/xitzuko/claude-obsidian-assistant).

Licencia MIT: úsalo, cópialo y modifícalo libremente.
