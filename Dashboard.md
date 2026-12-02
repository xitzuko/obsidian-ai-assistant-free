---
type: hud
created: 2026-12-02
updated: 2026-12-02
cssclasses: [asistente-hud]
---

```dataviewjs
// ── Dashboard (versión Obsidian del dashboard web, http://localhost:7777) ──────
// Lee lo mismo que la web: Scripts/hud/dashboard.json (título, icono, hábitos) y Scripts/hud/banner/.
// Escribe solo dos cosas, igual que la web: la línea "hábitos::" de la nota de un día que ya existe,
// y marcar una tarea como hecha (- [x] … ✅ fecha). Nunca crea notas.
const A = app, V = A.vault, root = dv.container;
const DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const now = moment(), today = now.format('YYYY-MM-DD'), base0 = now.clone().startOf('day');
const isOpen = t => t.status === ' ' || t.status === '/';
const el = (parent, tag, cls, text) => { const e = parent.createEl(tag, { cls }); if (text != null) e.setText(text); return e; };
const plain = s => String(s).replace(/\*\(carried[^)]*\)\*/gi, '').replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, a, b) => b || a).replace(/\s+/g, ' ').trim();
const rerender = () => setTimeout(() => A.workspace.trigger('dataview:refresh-views'), 400);

// Configuración compartida con la web
let dash = { title: 'command center', icon: '♜', habits: [] };
try { dash = Object.assign(dash, JSON.parse(await V.adapter.read('Scripts/hud/dashboard.json'))); } catch (e) {}
const NAME = dash.assistant || 'Asistente', SAL = dash.salutation ?? '', TAG = (dash.tag || NAME).toLowerCase();
const hi = s => SAL ? `${s}, ${SAL}` : s;
const TAGRE = new RegExp('#' + TAG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
// Plan de estudio (opcional): dashboard.json → "study". Sin él, la tarjeta y la racha no aparecen.
const S0 = dash.study;
const STUDY = S0 && S0.enabled !== false && S0.start && S0.end ? {
  ...S0, days: S0.days ?? [1, 2, 3, 4, 6], from: S0.from ?? '14:00', to: S0.to ?? '17:00',
  off: new Set(S0.off ?? []), phases: S0.phases ?? [],
  monday1: moment(S0.start).subtract((moment(S0.start).day() + 6) % 7, 'days') } : null;
const hmOf = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };

// Datos
const dailies = dv.pages('"Daily"').where(p => /^\d{4}-\d{2}-\d{2}$/.test(p.file.name)).sort(p => p.file.name, 'asc');
const byDate = new Map(dailies.array().map(p => [p.file.name, p]));
const todayNote = byDate.get(today), latest = dailies.last(), baseNote = todayNote ?? latest;
const projTasks = dv.pages('"Projects"').file.tasks;
const dueKey = t => t.due ? t.due.toFormat('yyyy-MM-dd') : null;
const dated = projTasks.concat(baseNote ? baseNote.file.tasks : []).where(t => isOpen(t) && t.due).array();
const limite = now.clone().add(7, 'days').format('YYYY-MM-DD');
const over = dated.filter(t => dueKey(t) < today), hoyT = dated.filter(t => dueKey(t) === today);
const soon = dated.filter(t => dueKey(t) > today && dueKey(t) <= limite);

// Racha de estudio (días de estudio con la tarea de estudio marcada)
const esDia = m => !!STUDY && STUDY.days.includes(m.day()) && !STUDY.off.has(m.format('YYYY-MM-DD'));
let streak = 0;
if (STUDY && STUDY.task) {
  const taskRe = new RegExp(STUDY.task, 'i');
  const studied = new Set(dailies.where(p => p.file.tasks.some(t => t.completed && taskRe.test(t.text))).map(p => p.file.name).array());
  let d = base0.clone(); if (!studied.has(today)) d.subtract(1, 'day');
  for (let i = 0; i < 400; i++) { if (!esDia(d)) { d.subtract(1, 'day'); continue; } if (!studied.has(d.format('YYYY-MM-DD'))) break; streak++; d.subtract(1, 'day'); }
}

// Cumpleaños y aniversarios (About Me)
const about = (await dv.io.load('About Me.md')) ?? '';
const fixed = [], monthly = [];
for (const line of about.split('\n')) {
  let m = line.match(/^- (?:Birthday|Cumpleaños):\s*(\d{2})\/(\d{2})/i); if (m) fixed.push({ icon: '🎂', txt: 'Su cumpleaños', dd: +m[1], mm: +m[2] });
  m = line.match(/^- ([^:]+?):.*?(?:Birthday|Cumpleaños) (\d{2})\/(\d{2})/i); if (m) fixed.push({ icon: '🎂', txt: m[1], dd: +m[2], mm: +m[3] });
  const a = line.match(/^- ([^:]+?):.*?(?:anniversary on the|aniversario (?:mensual )?(?:el|los)) (\d{1,2})/i); if (a) monthly.push({ icon: '💞', txt: `Mesiversario con ${a[1]}`, dd: +a[2] });
}
const events = [];
for (let i = 0; i <= 14; i++) {
  const x = base0.clone().add(i, 'days');
  for (const e of fixed) if (e.dd === x.date() && e.mm === x.month() + 1) events.push({ ...e, days: i });
  for (const e of monthly) if (e.dd === x.date()) events.push({ ...e, days: i });
}
const rel = n => n === 0 ? 'hoy' : n === 1 ? 'mañana' : `en ${n} días`;

// Lo que se arrastra (mismo criterio que el audit del morning)
const norm = s => s.replace(/\*\(carried[^)]*\)\*/gi, '').replace(/[📅✅❌⏳🛫➕]\s*\d{4}-\d{2}-\d{2}/gu, '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const first = new Map();
for (const p of dailies) for (const t of p.file.tasks) { const k = norm(t.text); if (k && !first.has(k)) first.set(k, p.file.name); }
const drag = !latest ? [] : latest.file.tasks.where(isOpen).array().map(t => {
  const byDate = base0.diff(moment(first.get(norm(t.text)) ?? latest.file.name), 'days');
  const m = t.text.match(/carried (\d+) day/i);
  return { t, days: Math.max(byDate, m ? +m[1] + base0.diff(moment(latest.file.name), 'days') : 0) };
}).filter(x => x.days >= 3);

// Estado del estudio
let week = 0, weeks = 0, phase = null, started = false, finished = false, studyTxt = '', live = false, pct = 0;
if (STUDY) {
  week = Math.max(1, Math.floor(base0.diff(STUDY.monday1, 'days') / 7) + 1);
  weeks = Math.floor(moment(STUDY.end).diff(STUDY.monday1, 'days') / 7) + 1;
  phase = STUDY.phases.filter(f => f.from <= today).pop() ?? null;
  started = !now.isBefore(STUDY.start, 'day'); finished = now.isAfter(STUDY.end, 'day');
  const mins = now.hour() * 60 + now.minute(), f0 = hmOf(STUDY.from), t0 = hmOf(STUDY.to);
  if (esDia(now) && started && !finished && mins >= f0 && mins < t0) {
    live = true; studyTxt = `En sesión · faltan ${t0 - mins} min`;
  } else if (!finished) {
    let m = moment.max(base0.clone(), moment(STUDY.start)); if (!(esDia(m) && (!m.isSame(base0, 'day') || mins < f0))) { m.add(1, 'day'); for (let i = 0; i < 60 && !esDia(m); i++) m.add(1, 'day'); }
    studyTxt = `Siguiente: ${m.isSame(now, 'day') ? 'hoy' : m.diff(base0, 'days') === 1 ? 'mañana' : DIAS[m.day()] + ' ' + m.format('D/M')}, ${STUDY.from}`;
  } else studyTxt = STUDY.overText || 'Plan terminado';
  pct = Math.min(100, Math.max(0, moment(today).diff(STUDY.start, 'days') / Math.max(1, moment(STUDY.end).diff(STUDY.start, 'days')) * 100));
}

// ── Escritura (lo mismo que permite la web) ───────────────────────────────
// Marca o desmarca (done = true/false). Obsidian Git sube el cambio a GitHub al minuto.
async function toggleTask(t, done) {
  const f = V.getAbstractFileByPath(t.path); if (!f) return;
  await V.process(f, txt => {
    const nl = txt.includes('\r\n') ? '\r\n' : '\n', lines = txt.split(/\r?\n/), L = lines[t.line];
    if (!L || !/^\s*[-*] \[[ \/xX]\]/.test(L)) return txt;           // la línea cambió o está matada: no tocar
    const body = L.replace(/\s*✅\s*\d{4}-\d{2}-\d{2}/u, '').trimEnd();
    lines[t.line] = done ? body.replace(/\[[ \/]\]/, '[x]') + ` ✅ ${today}` : body.replace(/\[[xX]\]/, '[ ]');
    return lines.join(nl);
  });
  rerender();
}
async function toggleHabit(date, id, on) {
  const f = V.getAbstractFileByPath(`Daily/${date}.md`); if (!f) return;  // nunca crea la nota
  await V.process(f, txt => {
    const nl = txt.includes('\r\n') ? '\r\n' : '\n';
    const m = txt.match(/^h.bitos::[ \t]*([^\r\n]*)/im);
    let cur = m ? m[1].split(',').map(s => s.trim()).filter(Boolean) : [];
    cur = cur.filter(x => x !== id); if (on) cur.push(id);
    const line = `hábitos:: ${cur.join(', ')}`;
    return m ? txt.slice(0, m.index) + line + txt.slice(m.index + m[0].length) : txt.trimEnd() + nl + nl + '## Hábitos' + nl + line + nl;
  });
  rerender();
}
const openNote = (path, ev) => A.workspace.openLinkText(path, '', ev && (ev.ctrlKey || ev.metaKey));

// ── Piezas ───────────────────────────────────────────────────────────────
const block = (parent, title) => { const b = el(parent, 'div', 'hh-blk'); if (title) el(b, 'div', 'hh-bh', title); return b; };
function taskList(parent, tasks, opts = {}) {
  if (!tasks.length) { el(parent, 'p', 'hh-empty', opts.empty ?? 'Nada por aquí.'); return; }
  const ul = el(parent, 'ul', 'hh-tasks');
  for (const t of tasks) {
    const li = el(ul, 'li', t.completed ? 'done' : '');
    const cb = li.createEl('input', { type: 'checkbox' }); cb.checked = !!t.completed;
    if (t.status === '-') cb.disabled = true;
    else cb.onclick = e => { e.preventDefault(); const done = !t.completed; cb.checked = done; li.toggleClass('done', done); toggleTask(t, done); };
    const sp = el(li, 'span', 'hh-tt');
    if (opts.days) el(sp, 'span', 'hh-days ' + (opts.days(t) >= 3 ? 'red' : ''), `${opts.days(t)} d`);
    sp.appendText(plain(t.text.replace(/\s*[📅✅]\s*\d{4}-\d{2}-\d{2}/gu, '').replace(TAGRE, '')));
    const k = dueKey(t); if (k) el(sp, 'span', 'hh-due ' + (k < today ? 'late' : k === today ? 'now' : ''), moment(k).format('D MMM'));
    if (TAGRE.test(t.text)) el(sp, 'span', 'hh-tag', TAG);
    const src = el(li, 'a', 'hh-src', '↗'); src.title = t.path; src.onclick = e => openNote(t.path, e);
  }
}

// ── Página ───────────────────────────────────────────────────────────────
root.addClass('hh-root');
// Banner (el primero de Scripts/hud/banner, igual que la web)
try {
  const ls = await V.adapter.list('Scripts/hud/banner');
  const img = ls.files.filter(f => /\.(gif|png|jpe?g|webp)$/i.test(f)).sort()[0];
  if (img) { const c = el(root, 'div', 'hh-cover'); c.style.backgroundImage = `url("${V.adapter.getResourcePath(img)}")`; }
} catch (e) {}
const page = el(root, 'div', 'hh-dash');
// Icono: foto de perfil de Scripts/hud/icon/ (la misma que la web), o el icono de texto si no hay
let iconImg = null;
try { iconImg = (await V.adapter.list('Scripts/hud/icon')).files.filter(f => /\.(gif|png|jpe?g|webp|avif)$/i.test(f)).sort()[0]; } catch (e) {}
if (iconImg) { const ic = el(page, 'div', 'hh-icon photo'); ic.createEl('img', { attr: { src: V.adapter.getResourcePath(iconImg), alt: '' } }); }
else el(page, 'div', 'hh-icon', dash.icon);
el(page, 'h1', 'hh-title', dash.title);
const hr = now.hour(), greet = hr < 5 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : hr < 19 ? 'Buenas tardes' : 'Buenas noches';
const top = baseNote ? baseNote.file.tasks.where(t => /^top 3/i.test(t.section?.subpath ?? '')).array() : [];
const rest = baseNote ? baseNote.file.tasks.where(t => isOpen(t) && !/^top 3/i.test(t.section?.subpath ?? '')).array() : [];
const hello = el(page, 'div', 'hh-hello');
el(hello, 'span', 'hh-hello-i', '❦');
const hd = el(hello, 'div');
hd.appendText(`${hi(greet)}. ${DIAS[now.day()].replace(/^./, c => c.toUpperCase())} ${now.date()} de ${MESES[now.month()]}: ${rest.length + top.filter(isOpen).length} pendientes, `);
el(hd, 'span', over.length ? 'late' : '', `${over.length} vencidas`);
hd.appendText(STUDY ? `, racha de estudio de ${streak}.` : '.');
if (!todayNote) el(hd, 'span', 'hh-muted', ` Aún no hay nota de hoy (muestro ${latest?.file.name ?? '—'}); dígale "morning" a ${NAME}.`);

const grid = el(page, 'div', 'hh-grid');
const L = el(grid, 'div', 'hh-col'), C = el(grid, 'div', 'hh-col'), R = el(grid, 'div', 'hh-col');

// Izquierda: reloj, cuenta regresiva, estudio, próximos días
const clock = el(L, 'div', 'hh-clock');
const tick = () => {
  if (!clock.isConnected && clock._seen) return clearInterval(clock._iv);
  if (clock.isConnected) clock._seen = true;
  const m = moment(), h12 = m.hour() % 12 || 12;
  clock.empty();
  for (const part of [String(h12).padStart(2, '0'), m.format('mm')]) {
    const card = el(clock, 'div', 'hh-flip'); el(card, 'span', null, part);
  }
  el(clock, 'div', 'hh-ampm', m.hour() < 12 ? 'AM' : 'PM');
};
tick(); clock._iv = setInterval(tick, 1000 * 15);
const cd = STUDY?.countdown;
if (cd?.date) {
  const mini = el(L, 'div', 'hh-mini');
  el(mini, 'div', 'n', String(Math.max(0, moment(cd.date).diff(base0, 'days'))));
  el(mini, 'div', 'l', cd.label || 'días');
}
if (STUDY) {
  const sc = block(L, STUDY.title || 'Estudio'); sc.addClass('hh-card'); if (STUDY.note) sc.onclick = e => openNote(STUDY.note, e);
  el(sc, 'div', 'hh-big' + (live ? ' live' : ''), studyTxt);
  el(sc, 'div', 'hh-muted hh-small', finished ? 'Plan completo' : started ? `${phase ? phase.topic + ' · ' : ''}semana ${week} de ${weeks}` : `El plan empieza el ${moment(STUDY.start).date()} de ${MESES[moment(STUDY.start).month()]}`);
  const bar = el(sc, 'div', 'hh-bar'); el(bar, 'div').style.width = pct + '%';
}
const ev = block(L, 'Próximos días');
if (events.length) for (const e of events) { const r = el(ev, 'div', 'hh-evl', `${e.icon} ${e.txt} `); el(r, 'span', 'hh-faint', `· ${rel(e.days)}`); }
else el(ev, 'p', 'hh-empty', 'Sin fechas especiales en 14 días.');

// Centro: decida hoy, hábitos, pendientes, briefing
if (drag.length) {
  const co = el(C, 'div', 'hh-callout');
  el(co, 'div', 'hh-ct', 'Decida hoy');
  const daysOf = new Map(drag.map(x => [x.t, x.days]));
  taskList(co, drag.map(x => x.t), { days: t => daysOf.get(t) });
  el(co, 'div', 'hh-hint', 'Hacer hoy · reprogramar · matar con "kill:"');
}
const hb = block(C, 'Hábitos');
const monday = base0.clone().subtract((base0.day() + 6) % 7, 'days');
el(hb, 'div', 'hh-cap', `✔ Semana del ${monday.date()} de ${MESES[monday.month()]}`);
const tbl = el(hb, 'table', 'hh-habits');
const hrow = el(el(tbl, 'thead'), 'tr'); el(hrow, 'th');
const week7 = [...Array(7)].map((_, i) => monday.clone().add(i, 'days'));
for (const x of week7) el(hrow, 'th', x.isSame(base0, 'day') ? 'now' : '', 'LMMJVSD'[(x.day() + 6) % 7]);
const tb = el(tbl, 'tbody');
for (const h of dash.habits ?? []) {
  const tr = el(tb, 'tr');
  el(tr, 'td', 'hh-hn', `${h.icon ?? ''} ${h.label}`);
  for (const x of week7) {
    const k = x.format('YYYY-MM-DD'), note = byDate.get(k);
    const td = el(tr, 'td');
    let on;
    if (h.auto) on = !!note && note.file.tasks.some(t => t.completed && new RegExp(h.auto, 'i').test(t.text));
    else { const raw = note ? (note['hábitos'] ?? note['habitos'] ?? '') : ''; on = String(raw).split(',').map(s => s.trim()).includes(h.id); }
    const cell = el(td, 'span', 'hh-hc' + (on ? ' on' : '') + (!note || h.auto || x.isAfter(base0, 'day') ? ' ro' : ''), on ? '✓' : '');
    cell.title = h.auto ? 'Automático: se marca con la tarea de estudio' : !note ? 'No hay nota de ese día' : on ? 'Quitar' : 'Marcar';
    if (note && !h.auto && !x.isAfter(base0, 'day')) cell.onclick = () => { cell.toggleClass('on', !on); cell.setText(on ? '' : '✓'); toggleHabit(k, h.id, !on); };
  }
}
const pb = block(C, 'Pendientes'); taskList(pb, rest, { empty: 'Nada pendiente. Sospechoso, pero bien.' });
if (baseNote) {
  const txt = await dv.io.load(baseNote.file.path);
  const m = txt?.match(/^## [^\n]*Briefing[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (m) {
    const det = el(C, 'details', 'hh-brief'); el(det, 'summary', null, `Briefing de ${NAME} · ${baseNote.file.name}`);
    const body = el(det, 'div', 'hh-doc');
    await require('obsidian').MarkdownRenderer.render(A, m[1].trim(), body, baseNote.file.path, dv.component);
  }
}

// Derecha: calendario, Top 3, con fecha
const cal = el(R, 'div', 'hh-cal');
let calM = now.clone().startOf('month');
const drawCal = () => {
  cal.empty();
  const h = el(cal, 'div', 'hh-cal-h');
  const prev = el(h, 'button', null, '‹'), lab = el(h, 'span', null, `${MESES[calM.month()]} ${calM.year()}`), next = el(h, 'button', null, '›');
  prev.onclick = () => { calM.subtract(1, 'month'); drawCal(); };
  next.onclick = () => { calM.add(1, 'month'); drawCal(); };
  lab.onclick = () => { calM = now.clone().startOf('month'); drawCal(); };
  const g = el(cal, 'div', 'hh-cal-g');
  for (const w of ['L','M','M','J','V','S','D']) el(g, 'div', 'hh-cw', w);
  const start = calM.clone().subtract((calM.day() + 6) % 7, 'days');
  for (let i = 0; i < 42; i++) {
    const x = start.clone().add(i, 'days'), k = x.format('YYYY-MM-DD'), note = byDate.get(k);
    const evs = [...fixed.filter(e => e.mm === x.month() + 1 && e.dd === x.date()), ...monthly.filter(e => e.dd === x.date())];
    const dd = dated.filter(t => dueKey(t) === k);
    const c = el(g, 'div', `hh-cd${x.month() !== calM.month() ? ' out' : ''}${k === today ? ' now' : ''}${note ? ' has' : ''}`, String(x.date()));
    c.title = [...evs.map(e => `${e.icon} ${e.txt}`), ...dd.map(t => `📅 ${plain(t.text)}`), note ? 'Nota del día' : ''].filter(Boolean).join('\n');
    if (note || evs.length || dd.length) {
      const dots = el(c, 'span', 'hh-dots');
      if (note) el(dots, 'i'); if (evs.length) el(dots, 'i', 'ev'); if (dd.length) el(dots, 'i', 'due');
    }
    if (note) c.onclick = e => openNote(note.file.path, e);
  }
};
drawCal();
const tp = block(R, 'Prioridades de hoy'); taskList(tp, top, { empty: 'Sin Top 3 todavía.' });
if (!todayNote && baseNote && top.length) el(tp, 'div', 'hh-faint hh-small', `de ${baseNote.file.name}`);
const fd = block(R, 'Con fecha'); taskList(fd, [...over, ...hoyT, ...soon], { empty: 'Nada con fecha esta semana.' });

el(page, 'p', 'hh-faint hh-small hh-foot', `${cd?.note ? cd.note + ' ' : ''}Título, icono, hábitos y plan de estudio se configuran en Scripts/hud/dashboard.json, y las fotos del banner en Scripts/hud/banner/; los mismos archivos que usa el HUD web.`);
```

## Proyectos

```dataviewjs
const ps = dv.pages('"Projects"').where(p => p.type === 'project').sort(p => (p.status === 'active' ? '0' : '1') + p.file.name);
dv.table(['Proyecto', 'Estado', 'Siguiente acción', 'Abiertas', 'Fecha'], ps.map(p => {
  const open = p.file.tasks.where(t => (t.status === ' ' || t.status === '/'));
  const next = open.length ? open[0].text.replace(/\s*📅\s*\d{4}-\d{2}-\d{2}/, '') : '—';
  return [p.file.link, p.status ?? '—', next, open.length, p.due ?? '—'];
}));
```

## Mapa de la bóveda

```dataviewjs
// Esfera 3D: cada nota es un punto, cada enlace una línea. Arrastrar = girar · cursor = nombre · clic = abrir
const files = app.vault.getMarkdownFiles().filter(f => !f.path.startsWith('Templates/')).sort((a, b) => a.path.localeCompare(b.path));
const N = files.length;
const idx = new Map(files.map((f, i) => [f.path, i]));
const deg = new Array(N).fill(0);
const links = [];
const seen = new Set();
for (const [src, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
  const i = idx.get(src);
  if (i === undefined) continue;
  for (const t of Object.keys(targets)) {
    const j = idx.get(t);
    if (j === undefined || j === i) continue;
    const k = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (seen.has(k)) continue;
    seen.add(k); links.push([i, j]); deg[i]++; deg[j]++;
  }
}
const group = f => { const p = f.path.split('/'); if (p.length === 1) return 'Raíz'; if (p[0] === 'Wiki' && p.length > 2) return `Wiki/${p[1]}`; return p[0]; };
// Paleta apagada, a juego con el HUD web
const PALETA = ['#9aa894','#c39d80','#8fa3b8','#c48079','#a99bb8','#c9b77d','#86aaa2','#b88fa3','#a89a8a','#8e9aa0'];
const grupos = [...new Set(files.map(group))];
const colorDe = new Map(grupos.map((g, i) => [g, PALETA[i % PALETA.length]]));
const col = files.map(f => colorDe.get(group(f)));
const GA = Math.PI * (3 - Math.sqrt(5));
const pts = files.map((_, i) => { const y = N === 1 ? 0 : 1 - (i / (N - 1)) * 2; const r = Math.sqrt(1 - y * y); return [Math.cos(GA * i) * r, y, Math.sin(GA * i) * r]; });
const wrap = dv.container.createDiv({ cls: 'hh-map' });
const canvas = wrap.createEl('canvas', { attr: { style: 'display:block;cursor:grab;touch-action:none' } });
const ctx = canvas.getContext('2d');
const H = 380; let W = 600;
const css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
const resize = () => { W = wrap.clientWidth || 600; const dpr = window.devicePixelRatio || 1; canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
resize(); new ResizeObserver(resize).observe(wrap);
let rotY = 0, rotX = -0.35, dragging = false, moved = false, lx = 0, ly = 0, hover = -1, mx = -1, my = -1;
const proj = new Array(N);
const project = ([x, y, z]) => {
  let c = Math.cos(rotY), s = Math.sin(rotY); [x, z] = [x * c - z * s, x * s + z * c];
  c = Math.cos(rotX); s = Math.sin(rotX); [y, z] = [y * c - z * s, y * s + z * c];
  const R = Math.min(W, H) * 0.40, k = 3 / (3 + z);
  return { x: W / 2 + x * R * k, y: H / 2 + y * R * k, z, k, front: (1 - z) / 2 };
};
const ring = fn => { ctx.beginPath(); for (let a = 0; a <= 64; a++) { const p = project(fn(a / 64 * Math.PI * 2)); a ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } ctx.stroke(); };
const draw = () => {
  const accent = css('--hh-accent') || '#9aa894', muted = css('--text-muted') || '#999';
  ctx.clearRect(0, 0, W, H);
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(127,127,127,.15)';
  ring(t => [Math.cos(t), 0, Math.sin(t)]); ring(t => [Math.cos(t), Math.sin(t), 0]); ring(t => [0, Math.sin(t), Math.cos(t)]);
  for (let i = 0; i < N; i++) proj[i] = project(pts[i]);
  for (const [i, j] of links) {
    const a = proj[i], b = proj[j], hot = hover === i || hover === j;
    ctx.strokeStyle = hot ? accent : `rgba(140,140,130,${0.06 + 0.22 * (a.front + b.front) / 2})`;
    ctx.lineWidth = hot ? 1.6 : 1;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  const order = [...proj.keys()].sort((a, b) => proj[b].z - proj[a].z);
  for (const i of order) {
    const p = proj[i], r = (2.5 + Math.sqrt(deg[i]) * 1.3) * p.k;
    ctx.globalAlpha = 0.25 + 0.75 * p.front; ctx.fillStyle = col[i];
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    if (i === hover) { ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
  ctx.font = '11px "Cascadia Mono", Consolas, monospace'; ctx.fillStyle = muted;
  ctx.fillText(`${N} notas · ${links.length} enlaces · ${deg.filter(x => x === 0).length} sin enlaces`, 12, 20);
  if (hover >= 0) {
    const f = files[hover], p = proj[hover], label = `${f.basename} · ${group(f)} · ${deg[hover]} enlaces`;
    const tw = ctx.measureText(label).width + 16, bx = Math.min(Math.max(p.x + 12, 4), W - tw - 4), by = Math.max(p.y - 30, 26);
    ctx.fillStyle = 'rgba(25,25,25,.85)'; ctx.fillRect(bx, by, tw, 22); ctx.fillStyle = '#eee'; ctx.fillText(label, bx + 8, by + 15);
  }
};
const pick = () => { let best = -1, bd = 1e9; for (let i = 0; i < N; i++) { const p = proj[i]; if (!p || p.front < 0.35) continue; const r = (2.5 + Math.sqrt(deg[i]) * 1.3) * p.k + 5; const dd = (p.x - mx) ** 2 + (p.y - my) ** 2; if (dd < r * r && dd < bd) { bd = dd; best = i; } } return best; };
canvas.addEventListener('pointerdown', e => { dragging = true; moved = false; lx = e.offsetX; ly = e.offsetY; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
canvas.addEventListener('pointermove', e => { mx = e.offsetX; my = e.offsetY; if (dragging) { const dx = mx - lx, dy = my - ly; if (Math.abs(dx) + Math.abs(dy) > 2) moved = true; rotY += dx * 0.008; rotX = Math.max(-1.4, Math.min(1.4, rotX + dy * 0.008)); lx = mx; ly = my; } else hover = pick(); });
canvas.addEventListener('pointerup', e => { dragging = false; canvas.style.cursor = 'grab'; if (!moved) { mx = e.offsetX; my = e.offsetY; const i = pick(); if (i >= 0) app.workspace.openLinkText(files[i].path, '', false); } });
canvas.addEventListener('pointerleave', () => { hover = -1; mx = my = -1; });
let frames = 0, wasConnected = false;
const loop = () => { frames++; if (canvas.isConnected) wasConnected = true; else if (wasConnected || frames > 300) return; if (!dragging && hover < 0) rotY += 0.0025; draw(); requestAnimationFrame(loop); };
requestAnimationFrame(loop);
const leg = dv.container.createDiv({ cls: 'hh-legend' });
for (const g of grupos) { const s = leg.createSpan(); s.createSpan({ cls: 'dot', attr: { style: `background:${colorDe.get(g)}` } }); s.appendText(`${g} (${files.filter(f => group(f) === g).length})`); }
```
