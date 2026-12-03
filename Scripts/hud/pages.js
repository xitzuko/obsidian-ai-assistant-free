'use strict';
// pages.js: editable pages, Notion-style. Loaded after app.js and uses its helpers and state (S, STUDY, NAME…).
// Each page is a 12-column grid of widgets, saved to Scripts/hud/layout.json (POST /api/layout).
// Hover a widget: "+" adds one below it, "⋮⋮" drags it (a click opens its menu), the bottom-right corner resizes it.

const COLS = 12, ROW = 40, GAP = 14;
let LAYOUT = null;          // { version, pages: [{ id, title, icon, cover, widgets: [{ id, type, x, y, w, h, o }] }] }
let layoutSeen = null;      // last layout.json text seen from the server (or written by us)
let layoutTimer = null;     // pending save
let CTX = null;             // data shared by the widgets of the page being rendered
let busy = false;           // dragging or resizing: the page must not re-render
const undoStack = [];
const uid = () => Math.random().toString(36).slice(2, 9);
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const hint = s => `<p class="empty">${s} <button class="lnk" data-wact="config">Configurar</button></p>`;
const GRIP = '<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.5"/><circle cx="7.5" cy="3" r="1.5"/><circle cx="2.5" cy="8" r="1.5"/><circle cx="7.5" cy="8" r="1.5"/><circle cx="2.5" cy="13" r="1.5"/><circle cx="7.5" cy="13" r="1.5"/></g></svg>';
const PLUS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 2.5v11M2.5 8h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

// ── Shared data ───────────────────────────────────────────
function pageCtx() {
  const base = S.todayNote || S.latest;
  return {
    base, dt: datedTasks(), st: STUDY ? study() : null,
    top: base ? base.tasks.filter(t => /^top 3/i.test(t.section) && t.text.trim()) : [],
    rest: base ? base.tasks.filter(t => !/^top 3/i.test(t.section) && isOpen(t) && t.text.trim()) : [],
  };
}
const ago = s => { const n = dayDiff(S.today, s.slice(0, 10)); return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : `hace ${n} d`; };
const hhmm = v => `${Math.floor(v)}:${pad(Math.round((v % 1) * 60))}`;

// Class schedule: one per line, "Lun 07:00-08:30 Cálculo | Aula 1101"
const DAY_RE = [[/^dom/i, 0], [/^lun/i, 1], [/^mar/i, 2], [/^mi[eé]/i, 3], [/^jue/i, 4], [/^vie/i, 5], [/^s[aá]b/i, 6]];
function parseSchedule(txt) {
  const out = [];
  for (const line of String(txt || '').split(/\r?\n/)) {
    const m = line.trim().match(/^(\S+)\s+(\d{1,2}:\d{2})\s*[-–a]+\s*(\d{1,2}:\d{2})\s+(.+)$/);
    if (!m) continue;
    const d = DAY_RE.find(([re]) => re.test(m[1]));
    if (!d) continue;
    const [subj, room] = m[4].split('|').map(s => s.trim());
    out.push({ d: d[1], f: hm(m[2]), t: hm(m[3]), from: m[2], to: m[3], subj, room: room || '' });
  }
  return out.sort((a, b) => a.d - b.d || a.f - b.f);
}

// Pomodoro (one timer for the whole HUD; survives reloads)
const POMO_KEY = 'hud.pomo';
const pomo = Object.assign({ mode: 'work', end: 0, left: 0, day: '', n: 0, work: 25, rest: 5 }, JSON.parse(localStorage.getItem(POMO_KEY) || '{}'));
const pomoSave = () => localStorage.setItem(POMO_KEY, JSON.stringify(pomo));
const pomoLen = () => (pomo.mode === 'work' ? pomo.work : pomo.rest) * 60;
const pomoLeft = () => pomo.end ? Math.max(0, Math.round((pomo.end - Date.now()) / 1000)) : (pomo.left || pomoLen());
function pomoBeep() {
  try {
    const a = new AudioContext(), o = a.createOscillator(), g = a.createGain();
    o.connect(g); g.connect(a.destination); o.frequency.value = 660; g.gain.value = .08;
    o.start(); o.stop(a.currentTime + .6);
  } catch { }
}
function pomoTick() {
  if (pomo.day !== S?.today) { pomo.day = S?.today || ''; pomo.n = 0; }
  if (pomo.end && Date.now() >= pomo.end) {
    if (pomo.mode === 'work') pomo.n++;
    pomo.mode = pomo.mode === 'work' ? 'rest' : 'work';
    pomo.end = 0; pomo.left = 0; pomoSave(); pomoBeep();
  }
  const left = pomoLeft();
  document.querySelectorAll('[data-pomo]').forEach(el => {
    el.querySelector('.pomo-t').textContent = `${pad(Math.floor(left / 60))}:${pad(left % 60)}`;
    el.querySelector('.pomo-m').textContent = pomo.mode === 'work' ? 'Enfoque' : 'Descanso';
    el.querySelector('[data-pomo-act="go"]').textContent = pomo.end ? 'Pausa' : left < pomoLen() ? 'Seguir' : 'Empezar';
    el.querySelector('.pomo-n').textContent = `${pomo.n} pomodoro${pomo.n === 1 ? '' : 's'} hoy`;
    el.classList.toggle('run', !!pomo.end);
    el.classList.toggle('rest', pomo.mode === 'rest');
  });
}
setInterval(pomoTick, 1000);

// ── Widget catalog ────────────────────────────────────────
// bare: no title band · single: one per page (it uses element ids) · opts: fields of its settings dialog
const WIDGETS = {
  greeting: {
    label: 'Saludo y pregunta', icon: '❦', group: 'General', w: 12, h: 3, minW: 4, minH: 2, bare: true, single: true,
    render(o, c) {
      const now = new Date(), hr = now.getHours();
      const greet = hr < 5 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : hr < 19 ? 'Buenas tardes' : 'Buenas noches';
      const open = c.rest.length + c.top.filter(isOpen).length;
      const hello = `${hi(greet)}. ${cap(DIAS[now.getDay()])} ${now.getDate()} de ${MESES[now.getMonth()]}: `
        + `${open} pendientes, <span class="${c.dt.over.length ? 'late' : ''}">${c.dt.over.length} vencidas</span>${c.st ? `, racha de estudio de ${c.st.streak}` : ''}.`
        + (S.todayNote ? '' : ` <span class="muted">Aún no hay nota de hoy (muestro la de ${esc(S.latest?.name || '—')}); dígale <code>morning</code> a ${esc(NAME)}.</span>`);
      return `<div class="hello"><span class="hello-i">❦</span><div>${hello}</div></div>
        <div class="ask">
          <input id="ask-in" placeholder="Pregúntele algo a ${esc(NAME)}… o hable con Ctrl Espacio" autocomplete="off" spellcheck="true" lang="es">
          <button class="mic" data-act="mic" title="Hablar (Ctrl Espacio)">${MIC_SVG}</button>
          <a href="#/chat" class="faint small">${chat.job ? `${esc(NAME)} está respondiendo…` : chat.msgs.length ? 'Ver conversación' : 'Abrir chat'} →</a>
        </div>`;
    },
  },
  clock: { label: 'Reloj', icon: '◷', group: 'General', w: 4, h: 4, minW: 2, minH: 2, bare: true, single: true, render: () => clockHtml() },
  countdown: {
    label: 'Cuenta regresiva', icon: '⏳', group: 'General', w: 4, h: 3, minW: 2, minH: 2, bare: true,
    opts: [{ k: 'label', l: 'Texto', ph: 'días para…' }, { k: 'date', l: 'Fecha', type: 'date' }, { k: 'note', l: 'Nota al pie (opcional)' }],
    render(o) {
      const cd = STUDY?.countdown || {};
      const date = o.date || cd.date, label = o.label || cd.label || 'días';
      if (!date) return hint('Sin fecha.');
      const n = dayDiff(date, S.today), note = o.note ?? (o.date ? '' : cd.note || '');
      return `<div class="mini"><div class="n">${Math.max(0, n)}</div><div class="l">${esc(label)}</div>${note ? `<div class="faint small">${esc(note)}</div>` : ''}</div>`;
    },
  },
  study: {
    label: 'Sesión de estudio', icon: '✎', group: 'Estudio', w: 4, h: 4, minW: 3, minH: 3, bare: true,
    render(o, c) {
      const st = c.st;
      if (!st) return '<p class="empty">Sin plan de estudio (dashboard.json → study).</p>';
      return `<a class="card" href="#/study"><div class="ch">${esc(STUDY.title)}</div>
        <div class="big ${st.status.live ? 'live' : ''}">${esc(st.status.text)}</div>
        <div class="muted small">${st.over ? 'Plan completo' : st.phase && st.started ? `${esc(st.phase.topic)} · hasta el ${fmtShort(st.phase.to)}` : `El plan empieza el ${fmtShort(STUDY.start)}`}</div>
        ${bar(st.pct)}</a>`;
    },
  },
  streak: {
    label: 'Racha de estudio', icon: '🔥', group: 'Estudio', w: 5, h: 3, minW: 3, minH: 2, bare: true,
    render(o, c) {
      if (!c.st) return '<p class="empty">Sin plan de estudio.</p>';
      return `<div class="stats">${stat(c.st.streak, 'racha')}${stat(c.st.sessions, 'sesiones')}${stat(c.st.daysLeft, 'días de plan')}</div>`;
    },
  },
  studyplan: {
    label: 'Plan de estudio', icon: '☰', group: 'Estudio', w: 12, h: 8, minW: 4, minH: 3, title: 'Plan',
    render(o, c) {
      if (!STUDY) return '<p class="empty">Sin plan de estudio (dashboard.json → study).</p>';
      const ph = (p, cls, when) => `<div class="phase ${cls}"><div class="w">${when}</div><div><div class="pt">${esc(p.topic)}</div>`
        + `${p.what ? `<div class="muted small">${esc(p.what)}</div>` : ''}${p.res ? `<div class="faint small">${esc(p.res)}</div>` : ''}</div></div>`;
      const notes = c.st && c.st.started && !c.st.over ? STUDY.notes.map(n => `<p class="muted small">${esc(fillWeek(n, c.st.week))}</p>`).join('') : '';
      return notes + STUDY.phases.map(p => ph(p, S.today >= p.from && S.today <= p.to ? 'cur' : S.today > p.to ? 'past' : '', `${fmtShort(p.from)} → ${fmtShort(p.to)}`)).join('')
        + STUDY.parallel.map(p => ph(p, '', esc(p.label || 'en paralelo'))).join('')
        + STUDY.after.map(p => ph(p, S.today >= p.from ? 'cur' : '', `${fmtShort(p.from)} → ${fmtShort(p.to)}`)).join('');
    },
  },
  events: {
    label: 'Próximos días', icon: '🎂', group: 'General', w: 4, h: 4, minW: 3, minH: 2,
    render() {
      const ev = events();
      return ev.length ? ev.map(e => `<div class="evl">${e.icon} ${esc(e.txt)} <span class="faint">· ${relDays(e.days)}</span></div>`).join('')
        : '<p class="empty">Sin fechas especiales en 14 días.</p>';
    },
  },
  decide: {
    label: 'Decida hoy', icon: '⚠', group: 'Tareas', w: 4, h: 4, minW: 3, minH: 2,
    render() {
      const red = dragging().filter(x => x.days >= 3);
      return red.length ? `${taskList(red.map(x => x.t))}<div class="hint faint small">Hacer hoy · reprogramar · matar con <code>kill:</code></div>`
        : '<p class="empty">Nada lleva 3 días o más arrastrándose.</p>';
    },
  },
  habits: {
    label: 'Hábitos', icon: '✔', group: 'General', w: 4, h: 8, minW: 3, minH: 4,
    render: () => `<div class="tbl-cap">Semana del ${fmtShort(weekDays()[0])}</div>${habitTable()}`,
  },
  pending: { label: 'Pendientes', icon: '☐', group: 'Tareas', w: 4, h: 7, minW: 3, minH: 2, render: (o, c) => taskList(c.rest) },
  top3: {
    label: 'Prioridades de hoy', icon: '★', group: 'Tareas', w: 4, h: 5, minW: 3, minH: 2,
    render: (o, c) => (c.top.length ? taskList(c.top) : '<p class="empty">Sin Top 3 todavía.</p>')
      + (!S.todayNote && c.base && c.top.length ? `<div class="faint small">de ${esc(c.base.name)}</div>` : ''),
  },
  dated: {
    label: 'Con fecha', icon: '📅', group: 'Tareas', w: 4, h: 6, minW: 3, minH: 2,
    render(o, c) { const d = [...c.dt.over, ...c.dt.today, ...c.dt.soon]; return d.length ? taskList(d) : '<p class="empty">Nada con fecha esta semana.</p>'; },
  },
  briefing: {
    label: 'Briefing del día', icon: '❧', group: 'Tareas', w: 4, h: 6, minW: 3, minH: 3,
    render(o, c) {
      const b = c.base ? sectionText(c.base, /briefing/i) : null;
      return b ? `<div class="doc small">${mdIn(c.base.path, b)}</div>` : '<p class="empty">La nota del día no tiene briefing.</p>';
    },
  },
  calendar: { label: 'Calendario', icon: '▦', group: 'General', w: 4, h: 7, minW: 3, minH: 5, bare: true, single: true, render: () => `<div class="cal" id="cal">${calendarInner()}</div>` },
  projects: {
    label: 'Proyectos', icon: '▤', group: 'Tareas', w: 6, h: 6, minW: 3, minH: 3,
    render() {
      const ps = S.projects.filter(p => (p.fm.status || 'active') === 'active').sort((a, b) => a.name.localeCompare(b.name));
      return ps.length ? ps.map(p => {
        const open = p.tasks.filter(isOpen);
        return `<a class="wrow" href="${noteHref(p.path)}"><span class="wr-t">${esc(p.name)}</span><span class="faint small">${open[0] ? plain(open[0].text) : 'Sin siguiente acción'}</span></a>`;
      }).join('') : '<p class="empty">Sin proyectos activos.</p>';
    },
  },
  schedule: {
    label: 'Horario de clases', icon: '🕘', group: 'Estudio', w: 7, h: 8, minW: 4, minH: 4,
    opts: [{ k: 'rows', l: 'Clases, una por línea: día hora-hora materia | salón', type: 'textarea', ph: 'Lun 07:00-08:30 Cálculo | Aula 1101\nLun 08:30-10:00 Fundamentos de programación | Lab 3\nMar 07:00-08:30 Matemáticas discretas' }],
    render(o) {
      const cls = parseSchedule(o.rows);
      if (!cls.length) return hint('Agregue sus clases, una por línea: <code>Lun 07:00-08:30 Cálculo | Aula 1101</code>.');
      const now = new Date(), wd = now.getDay(), h = now.getHours() + now.getMinutes() / 60;
      const today = cls.filter(c => c.d === wd);
      const cur = today.find(c => h >= c.f && h < c.t), next = today.find(c => c.f > h);
      const line = cur ? `<b>Ahora:</b> ${esc(cur.subj)}${cur.room ? ` · ${esc(cur.room)}` : ''} <span class="faint">hasta las ${cur.to}</span>`
        : next ? `<b>Siguiente:</b> ${esc(next.subj)} a las ${next.from}${next.room ? ` · ${esc(next.room)}` : ''}`
        : today.length ? 'Ya no hay clases hoy.' : 'Hoy no hay clases.';
      const days = [1, 2, 3, 4, 5, 6, 0].filter(d => cls.some(c => c.d === d));
      const col = d => `<div class="sch-d ${d === wd ? 'now' : ''}"><div class="sch-h">${cap(DIAS[d]).slice(0, 3)}</div>${cls.filter(c => c.d === d).map(c =>
        `<div class="sch-c ${c === cur ? 'live' : ''}" title="${esc(`${c.from}–${c.to} ${c.subj}${c.room ? ' · ' + c.room : ''}`)}"><span class="faint">${c.from}</span> ${esc(c.subj)}</div>`).join('')}</div>`;
      return `<div class="sch-now ${cur ? 'live' : ''}">${line}</div><div class="sch" style="grid-template-columns:repeat(${days.length},minmax(0,1fr))">${days.map(col).join('')}</div>`;
    },
  },
  deadlines: {
    label: 'Entregas y exámenes', icon: '⏰', group: 'Estudio', w: 6, h: 7, minW: 3, minH: 3,
    opts: [{ k: 'filter', l: 'Solo tareas que contengan (texto, #etiqueta o carpeta; vacío = todas)', ph: '#escuela' }, { k: 'days', l: 'Días hacia adelante', type: 'number', ph: '30' }],
    render(o) {
      const lim = addDays(S.today, +o.days || 30), f = (o.filter || '').trim().toLowerCase();
      const src = S.files.filter(x => !/^(templates|raw)\//i.test(x.path) && (!x.path.startsWith('Daily/') || x === S.latest));
      const ts = src.flatMap(x => x.tasks).filter(t => isOpen(t) && t.due && t.due <= lim
        && (!f || t.text.toLowerCase().includes(f) || t.path.toLowerCase().includes(f))).sort((a, b) => a.due.localeCompare(b.due));
      if (!ts.length) return `<p class="empty">Nada con fecha en ${+o.days || 30} días${f ? ` que contenga «${esc(f)}»` : ''}. Las fechas se ponen con <code>📅 AAAA-MM-DD</code>.</p>`;
      return `<ul class="tasks">${ts.map(t => {
        const n = dayDiff(t.due, S.today);
        const b = n < 0 ? `vencida ${-n} d` : n === 0 ? 'hoy' : n === 1 ? 'mañana' : `${n} d`;
        return taskHtml(t, { source: true, prefix: `<span class="dl ${n < 0 ? 'late' : n <= 2 ? 'soon' : ''}">${b}</span>` });
      }).join('')}</ul>`;
    },
  },
  apuntes: {
    label: 'Apuntes recientes', icon: '✐', group: 'Estudio', w: 6, h: 7, minW: 3, minH: 3,
    opts: [{ k: 'folder', l: 'Carpeta', ph: 'Apuntes' }, { k: 'n', l: 'Cuántos', type: 'number', ph: '8' }],
    render(o) {
      const fo = (o.folder || 'Apuntes').replace(/\/+$/, '');
      const fs = S.files.filter(f => f.path.startsWith(fo + '/')).sort((a, b) => b.mtime.localeCompare(a.mtime)).slice(0, +o.n || 8);
      return (fs.length ? fs.map(f => `<a class="wrow" href="${noteHref(f.path)}"><span class="wr-t">${esc(f.name)}</span><span class="faint small">${ago(f.mtime)}</span></a>`).join('')
        : `<p class="empty">Todavía no hay notas en ${esc(fo)}/.</p>`) + '<button class="lnk w-more" data-wact="new-note">+ Nuevo apunte</button>';
    },
  },
  pomodoro: {
    label: 'Pomodoro', icon: '◴', group: 'Estudio', w: 5, h: 5, minW: 3, minH: 4, single: true, title: 'Pomodoro',
    opts: [{ k: 'work', l: 'Minutos de enfoque', type: 'number', ph: '25' }, { k: 'rest', l: 'Minutos de descanso', type: 'number', ph: '5' }],
    render(o) {
      const wk = +o.work || 25, rs = +o.rest || 5;
      if (pomo.work !== wk || pomo.rest !== rs) { pomo.work = wk; pomo.rest = rs; if (!pomo.end) pomo.left = 0; pomoSave(); }
      return `<div class="pomo" data-pomo><div class="pomo-m"></div><div class="pomo-t">--:--</div>
        <div class="pomo-b"><button data-pomo-act="go">Empezar</button><button data-pomo-act="reset">Reiniciar</button><button data-pomo-act="skip">Saltar</button></div>
        <div class="pomo-n faint small"></div></div>`;
    },
  },
  text: {
    label: 'Texto', icon: '¶', group: 'Contenido', w: 6, h: 4, minW: 2, minH: 1, bare: true,
    opts: [{ k: 'text', l: 'Texto (Markdown)', type: 'textarea', ph: '## Título\nUna lista, una cita, un enlace [[Nota]]…' }],
    render: o => o.text ? `<div class="doc">${md(o.text)}</div>` : '<p class="empty">Bloque de texto vacío. Doble clic para escribir.</p>',
  },
  note: {
    label: 'Nota de la bóveda', icon: '❐', group: 'Contenido', w: 6, h: 8, minW: 3, minH: 3,
    opts: [{ k: 'note', l: 'Nota (nombre)', type: 'note' }],
    render(o) {
      const f = o.note ? S.byName[String(o.note).toLowerCase()] : null;
      if (!f) return hint(o.note ? `No encontré «${esc(o.note)}».` : 'Elija qué nota mostrar.');
      return `<a class="faint small w-open" href="${noteHref(f.path)}">Abrir ${esc(f.name)} ↗</a><div class="doc small">${mdIn(f.path, f.body)}</div>`;
    },
  },
};

// ── Default pages ─────────────────────────────────────────
const mk = ([type, x, y, w, h, o]) => ({ id: uid(), type, x, y, w, h, o: o || {} });
const PAGE_TPL = {
  home: () => ({
    id: 'home', title: S.dash.title || 'Inicio', icon: '◐', cover: true, widgets: [
      ['greeting', 0, 0, 12, 3], ['clock', 0, 3, 4, 4], ['countdown', 0, 7, 4, 3], ['study', 0, 10, 4, 4], ['events', 0, 14, 4, 4],
      ['habits', 4, 3, 4, 9], ['pending', 4, 12, 4, 7], ['decide', 4, 19, 4, 4], ['briefing', 4, 23, 4, 6],
      ['calendar', 8, 3, 4, 7], ['top3', 8, 10, 4, 5], ['dated', 8, 15, 4, 6],
    ].map(mk),
  }),
  student: () => ({
    id: 'student', title: 'Student dashboard', icon: '✎', cover: false, widgets: [
      ['clock', 0, 0, 3, 4], ['countdown', 3, 0, 3, 4], ['study', 6, 0, 6, 4],
      ['schedule', 0, 4, 7, 8], ['pomodoro', 7, 4, 5, 5], ['streak', 7, 9, 5, 3],
      ['deadlines', 0, 12, 6, 7], ['apuntes', 6, 12, 6, 7],
      ['studyplan', 0, 19, 12, 8],
    ].map(mk),
  }),
  blank: () => ({ id: uid(), title: 'Página nueva', icon: '◇', cover: false, widgets: [mk(['text', 0, 0, 12, 3, { text: 'Use **+ Añadir widget** o el **+** que aparece al pasar el cursor sobre un bloque.' }])] }),
};

function normLayout(L) {
  const pages = Array.isArray(L?.pages) ? L.pages.filter(p => p && p.id) : [];
  if (!pages.some(p => p.id === 'home')) pages.unshift(PAGE_TPL.home());
  if (!L) pages.push(PAGE_TPL.student());
  for (const p of pages) {
    p.title = String(p.title ?? 'Sin título'); p.icon = String(p.icon || '◇'); p.cover = !!p.cover;
    p.widgets = (Array.isArray(p.widgets) ? p.widgets : []).filter(w => w && w.type).map(w => {
      const W = clamp(+w.w || 4, 1, COLS);
      return { id: String(w.id || uid()), type: String(w.type), x: clamp(+w.x || 0, 0, COLS - W), y: Math.max(0, +w.y || 0), w: W, h: Math.max(1, +w.h || 3), o: w.o && typeof w.o === 'object' ? w.o : {} };
    });
    settle(p.widgets);
  }
  return { version: 1, pages };
}

// Called by app.js on every load: take the server's layout unless ours is waiting to be saved
function syncLayout() {
  const raw = S.layoutRaw || '';
  if (LAYOUT && (raw === layoutSeen || layoutTimer)) return;
  layoutSeen = raw;
  let L = null;
  try { L = raw ? JSON.parse(raw) : null; } catch { L = null; }
  LAYOUT = normLayout(L);
}

function saveLayout() {
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(async () => {
    const txt = JSON.stringify(LAYOUT, null, 1);
    try {
      const r = await fetch('/api/layout', { method: 'POST', headers: { 'X-Hollis': '1', 'Content-Type': 'application/json' }, body: txt });
      if (!r.ok) throw new Error(await r.text());
      layoutSeen = txt;
      syncNote('Diseño guardado');
    } catch (e) { syncNote('No se pudo guardar el diseño'); console.error(e); }
    layoutTimer = null;
  }, 500);
}
const snap = () => clone(LAYOUT.pages);
function commit(before) {
  undoStack.push(before);
  if (undoStack.length > 60) undoStack.shift();
  saveLayout();
}

// ── Pages ─────────────────────────────────────────────────
const pageHref = id => id === 'home' ? '#/home' : `#/p/${encodeURIComponent(id)}`;
function currentPageId() {
  const [view, id] = (location.hash || '#/home').slice(2).split('/');
  return !view || view === 'home' ? 'home' : view === 'p' ? decodeURIComponent(id || '') : null;
}
const curPage = () => LAYOUT?.pages.find(p => p.id === currentPageId()) || null;
const pageBusy = () => busy || !!$('#wmenu') || !$('#modal').hidden || document.activeElement?.hasAttribute?.('data-ptitle');

function renderPages() {
  const box = $('#pages');
  if (!box || !LAYOUT) return;
  const cur = currentPageId();
  box.innerHTML = LAYOUT.pages.map(p => `<a href="${pageHref(p.id)}" class="pg ${p.id === cur ? 'active' : ''}" data-pid="${esc(p.id)}">`
    + `<span class="ic">${esc(p.icon)}</span><span class="pg-t">${esc(p.title || 'Sin título')}</span>`
    + `<button class="pg-more" data-pact="menu" title="Opciones de la página">···</button></a>`).join('');
}

const areaVal = w => `${w.y + 1} / ${w.x + 1} / span ${w.h} / span ${w.w}`;
function widgetHtml(w) {
  const d = WIDGETS[w.type];
  let body;
  if (!d) body = `<p class="empty">Widget desconocido: ${esc(w.type)}</p>`;
  else try { body = d.render(w.o || {}, CTX, w); } catch (e) { console.error(e); body = `<p class="empty">Error: ${esc(e.message)}</p>`; }
  const title = d && !d.bare ? (w.o?.title || d.title || d.label) : '';
  return `<div class="w ${d?.bare ? 'bare' : ''}" data-wid="${esc(w.id)}" data-type="${esc(w.type)}" style="grid-area:${areaVal(w)}">
    <div class="w-hd"><button class="w-add" data-wact="add" title="Añadir un widget debajo">${PLUS}</button><button class="w-drag" data-wact="drag" title="Arrastrar para mover · clic para opciones">${GRIP}</button></div>
    <div class="w-body">${title ? `<div class="blk-h band">${esc(title)}</div>` : ''}${body}</div>
    <div class="w-rs" data-wact="resize" title="Arrastrar para cambiar el tamaño"></div></div>`;
}

function viewPage(id) {
  const p = LAYOUT.pages.find(x => x.id === id);
  if (!p) return head('Página no encontrada', 'Quizá se borró.') + '<p><a class="wl" href="#/home">Volver a Inicio</a></p>';
  CTX = pageCtx();
  const nc = p.cover ? '' : 'nocover';
  const icon = p.id === 'home' ? iconHtml(nc) : `<div class="dicon pic ${nc}" data-pact="icon" title="Cambiar el icono">${esc(p.icon)}</div>`;
  return `${p.cover ? coverHtml() : ''}
    <div class="dash" data-page="${esc(p.id)}">
      ${icon}
      <h1 class="dtitle" contenteditable="plaintext-only" spellcheck="false" data-ptitle title="Clic para renombrar">${esc(p.title)}</h1>
      <div class="wgrid" id="wgrid">${p.widgets.map(widgetHtml).join('')}</div>
      <button class="w-addend" data-wact="add-end">${PLUS}<span>Añadir widget</span></button>
      <p class="faint small foot-note">${p.id === 'home' && CTX.st && STUDY.countdown?.note ? `${esc(STUDY.countdown.note)} ` : ''}Pase el cursor sobre un bloque: <b>+</b> agrega otro debajo, <b>⋮⋮</b> lo mueve (clic: opciones) y la esquina cambia su tamaño. <kbd>Ctrl Z</kbd> deshace.</p>
    </div>`;
}

// ── Grid engine ───────────────────────────────────────────
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// Gravity: every widget floats up until something is in the way. "pinned" keeps its place (the one being moved).
function settle(ws, pinned) {
  const placed = pinned ? [pinned] : [];
  for (const w of ws.filter(w => w !== pinned).sort((a, b) => a.y - b.y || a.x - b.x)) {
    w.y = 0;
    while (placed.some(o => hit(w, o))) w.y++;
    placed.push(w);
  }
}
function applyAreas(p, ph) {
  for (const w of p.widgets) {
    const el = document.querySelector(`.w[data-wid="${CSS.escape(w.id)}"]`);
    if (!el) continue;
    if (el.classList.contains('dragging')) { if (ph) ph.style.gridArea = areaVal(w); }
    else el.style.gridArea = areaVal(w);
  }
}
const colW = g => (g.width - GAP * (COLS - 1)) / COLS;
const narrow = () => ($('#wgrid')?.offsetWidth || 0) < 640;

function startDrag(e, el) {
  const p = curPage(), w = p?.widgets.find(x => x.id === el.dataset.wid);
  if (!w) return;
  e.preventDefault();
  const grid = $('#wgrid'), r0 = el.getBoundingClientRect(), before = snap();
  const sx = e.clientX, sy = e.clientY, offX = sx - r0.left, offY = sy - r0.top;
  let moved = false, ph = null;
  const move = ev => {
    if (!moved) {
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 5 || narrow()) return;
      moved = true; busy = true;
      ph = document.createElement('div'); ph.className = 'w-ph'; ph.style.gridArea = areaVal(w); grid.appendChild(ph);
      el.classList.add('dragging'); el.style.width = `${r0.width}px`; el.style.height = `${r0.height}px`;
      document.body.classList.add('w-busy');
    }
    el.style.left = `${ev.clientX - offX}px`; el.style.top = `${ev.clientY - offY}px`;
    const g = grid.getBoundingClientRect(), cw = colW(g);
    const x = clamp(Math.round((ev.clientX - offX - g.left) / (cw + GAP)), 0, COLS - w.w);
    const y = Math.max(0, Math.round((ev.clientY - offY - g.top) / (ROW + GAP)));
    if (x !== w.x || y !== w.y) { w.x = x; w.y = y; settle(p.widgets, w); applyAreas(p, ph); }
    autoScroll(ev.clientY);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    if (!moved) { openWidgetMenu(el, w); return; }
    el.classList.remove('dragging'); el.style.width = el.style.height = el.style.left = el.style.top = '';
    ph.remove(); settle(p.widgets); applyAreas(p);
    document.body.classList.remove('w-busy'); busy = false;
    commit(before);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up, { once: true });
}
function autoScroll(y) {
  const m = $('#main'), r = m.getBoundingClientRect();
  if (y < r.top + 50) m.scrollTop -= 14; else if (y > r.bottom - 50) m.scrollTop += 14;
}

function startResize(e, el) {
  const p = curPage(), w = p?.widgets.find(x => x.id === el.dataset.wid);
  if (!w || narrow()) return;
  e.preventDefault(); e.stopPropagation();
  const d = WIDGETS[w.type] || {}, grid = $('#wgrid'), before = snap(), w0 = w.w, h0 = w.h;
  busy = true; el.classList.add('resizing'); document.body.classList.add('w-busy', 'w-sizing');
  const move = ev => {
    const g = grid.getBoundingClientRect(), cw = colW(g);
    const nw = clamp(Math.round((ev.clientX - g.left - w.x * (cw + GAP) + GAP) / (cw + GAP)), Math.min(d.minW || 2, COLS - w.x), COLS - w.x);
    const nh = Math.max(d.minH || 2, Math.round((ev.clientY - g.top - w.y * (ROW + GAP) + GAP) / (ROW + GAP)));
    if (nw !== w.w || nh !== w.h) { w.w = nw; w.h = nh; settle(p.widgets, w); applyAreas(p); }
    autoScroll(ev.clientY);
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    el.classList.remove('resizing'); document.body.classList.remove('w-busy', 'w-sizing'); busy = false;
    settle(p.widgets); applyAreas(p);
    if (w.w !== w0 || w.h !== h0) commit(before);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up, { once: true });
}

// ── Widget actions ────────────────────────────────────────
function rerender(focusId) {
  route();
  if (!focusId) return;
  const el = document.querySelector(`.w[data-wid="${CSS.escape(focusId)}"]`);
  if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 900); }
}
function addWidget(type, afterId) {
  const p = curPage(), d = WIDGETS[type], before = snap();
  const ref = afterId ? p.widgets.find(w => w.id === afterId) : null;
  const ww = Math.min(COLS, ref ? Math.max(d.minW || 2, Math.min(d.w, COLS)) : d.w);
  const x = ref ? clamp(ref.x, 0, COLS - ww) : 0;
  const y = ref ? ref.y + ref.h : p.widgets.reduce((m, o) => Math.max(m, o.y + o.h), 0);
  const w = { id: uid(), type, x, y, w: ww, h: d.h, o: {} };
  p.widgets.push(w);
  settle(p.widgets, w); settle(p.widgets);
  commit(before); rerender(w.id);
  if (d.opts?.length && ['note', 'schedule', 'text'].includes(type)) configWidget(w);
}
function removeWidget(w) {
  const p = curPage(), before = snap();
  p.widgets = p.widgets.filter(o => o !== w); settle(p.widgets);
  commit(before); rerender();
  syncNote('Widget eliminado · Ctrl Z para deshacer');
}
function dupWidget(w) {
  const p = curPage(), before = snap();
  const c = { ...clone(w), id: uid(), y: w.y + w.h };
  p.widgets.push(c); settle(p.widgets, c); settle(p.widgets);
  commit(before); rerender(c.id);
}
function setWidth(w, full) {
  const p = curPage(), before = snap(), d = WIDGETS[w.type] || {};
  if (full) { w.x = 0; w.w = COLS; } else { w.w = Math.min(d.w || 4, COLS); w.x = clamp(w.x, 0, COLS - w.w); }
  settle(p.widgets, w); settle(p.widgets);
  commit(before); rerender(w.id);
}
function moveToPage(w, pid) {
  const p = curPage(), q = LAYOUT.pages.find(x => x.id === pid), d = WIDGETS[w.type] || {};
  if (!q) return;
  if (d.single && q.widgets.some(o => o.type === w.type)) { syncNote(`«${q.title}» ya tiene ${d.label.toLowerCase()}`); return; }
  const before = snap();
  p.widgets = p.widgets.filter(o => o !== w); settle(p.widgets);
  w.y = q.widgets.reduce((m, o) => Math.max(m, o.y + o.h), 0); q.widgets.push(w); settle(q.widgets);
  commit(before); rerender();
  syncNote(`Movido a «${q.title}»`);
}

function openWidgetMenu(el, w) {
  const d = WIDGETS[w.type] || { label: w.type };
  const others = LAYOUT.pages.filter(p => p.id !== currentPageId());
  const items = [];
  if (d.opts?.length || !d.bare) items.push({ icon: '⚙', label: 'Configurar…', run: () => configWidget(w) });
  if (!d.single) items.push({ icon: '⧉', label: 'Duplicar', run: () => dupWidget(w) });
  items.push(w.w === COLS ? { icon: '↔', label: 'Ancho normal', run: () => setWidth(w, false) } : { icon: '↔', label: 'Ancho completo', run: () => setWidth(w, true) });
  for (const p of others) items.push({ icon: '↪', label: `Mover a ${p.title}`, run: () => moveToPage(w, p.id) });
  items.push({ icon: '✕', label: 'Eliminar', danger: true, run: () => removeWidget(w) });
  el.classList.add('menu-open');
  openMenu(el.querySelector('.w-drag'), { title: d.label, items, onClose: () => el.classList.remove('menu-open') });
}

function openPicker(anchor, afterId) {
  const p = curPage();
  const items = Object.entries(WIDGETS)
    .filter(([t, d]) => !(d.single && p.widgets.some(w => w.type === t)))
    .map(([t, d]) => ({ icon: d.icon, label: d.label, hint: d.group, run: () => addWidget(t, afterId) }));
  openMenu(anchor, { title: 'Añadir widget', search: true, items });
}

// Settings dialog of one widget (title + its own fields)
function configWidget(w) {
  const d = WIDGETS[w.type];
  if (!d) return;
  const o = w.o || {};
  const fields = [...(d.bare ? [] : [{ k: 'title', l: 'Título', ph: d.title || d.label }]), ...(d.opts || [])];
  const input = f => {
    const v = esc(o[f.k] ?? ''), ph = esc(f.ph || '');
    if (f.type === 'textarea') return `<textarea class="dlg-in" data-k="${f.k}" rows="7" placeholder="${ph}" spellcheck="false">${v}</textarea>`;
    if (f.type === 'note') return `<input class="dlg-in" data-k="${f.k}" value="${v}" list="wcfg-notes" placeholder="Escriba para buscar…" autocomplete="off">`
      + `<datalist id="wcfg-notes">${S.files.map(x => `<option value="${esc(x.name)}">${esc(x.path)}</option>`).join('')}</datalist>`;
    return `<input class="dlg-in" data-k="${f.k}" type="${f.type || 'text'}" value="${v}" placeholder="${ph}" autocomplete="off">`;
  };
  const m = $('#modal');
  m.innerHTML = `<div class="dlg wcfg" role="dialog" aria-label="${esc(d.label)}">
    <div class="dlg-h">${esc(d.icon)} ${esc(d.label)}</div>
    ${fields.map(f => `<label class="dlg-f"><span>${esc(f.l)}</span>${input(f)}</label>`).join('')}
    <div class="dlg-btns"><button data-act="nn-cancel">Cancelar</button><button class="pri" id="wcfg-ok">Guardar</button></div></div>`;
  m.hidden = false;
  m.querySelector('[data-k]')?.focus();
  $('#wcfg-ok').addEventListener('click', () => {
    const before = snap(), n = {};
    m.querySelectorAll('[data-k]').forEach(i => { const v = i.value.trim(); if (v !== '') n[i.dataset.k] = i.type === 'number' ? +v : i.value; });
    w.o = n;
    closeModal(); commit(before); rerender(w.id);
  });
  m.querySelectorAll('input[data-k]').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') $('#wcfg-ok').click(); }));
}

// ── Page actions ──────────────────────────────────────────
function newPage(kind) {
  const before = snap();
  let p;
  if (kind === 'student' && !LAYOUT.pages.some(x => x.id === 'student')) p = PAGE_TPL.student();
  else if (kind === 'copy' && curPage()) p = { ...clone(curPage()), id: uid(), title: `${curPage().title} (copia)` };
  else if (kind === 'student') p = { ...PAGE_TPL.student(), id: uid() };
  else p = PAGE_TPL.blank();
  if (kind === 'copy') p.widgets.forEach(w => { w.id = uid(); });
  LAYOUT.pages.push(p);
  commit(before);
  location.hash = pageHref(p.id);
  setTimeout(() => { if (kind === 'blank') { const t = $('[data-ptitle]'); t?.focus(); document.getSelection()?.selectAllChildren(t); } }, 50);
}
function pageMenu(anchor, p) {
  const items = [
    { icon: '✎', label: 'Renombrar', run: () => { if (currentPageId() !== p.id) location.hash = pageHref(p.id); setTimeout(() => { const t = $('[data-ptitle]'); t?.focus(); document.getSelection()?.selectAllChildren(t); }, 60); } },
    { icon: '☺', label: 'Cambiar icono', run: () => setPageIcon(p) },
    { icon: '▭', label: p.cover ? 'Quitar portada' : 'Poner portada', run: () => { const b = snap(); p.cover = !p.cover; commit(b); route(); } },
    { icon: '⧉', label: 'Duplicar', run: () => { location.hash = pageHref(p.id); setTimeout(() => newPage('copy'), 30); } },
  ];
  if (PAGE_TPL[p.id]) items.push({ icon: '↺', label: 'Restaurar diseño original', run: () => {
    if (!confirm(`¿Volver «${p.title}» a su diseño original? Puede deshacerlo con Ctrl Z.`)) return;
    const b = snap(); p.widgets = PAGE_TPL[p.id]().widgets; commit(b); route();
  } });
  if (p.id !== 'home') items.push({ icon: '✕', label: 'Eliminar página', danger: true, run: () => {
    if (!confirm(`¿Eliminar la página «${p.title}»? Sus notas no se tocan; solo el diseño. Ctrl Z la recupera.`)) return;
    const b = snap(); LAYOUT.pages = LAYOUT.pages.filter(x => x !== p); commit(b);
    if (currentPageId() === p.id) location.hash = '#/home'; else route();
  } });
  openMenu(anchor, { title: p.title, items });
}
function setPageIcon(p) {
  const v = prompt('Icono de la página (un emoji o un carácter):', p.icon);
  if (v == null || !v.trim()) return;
  const b = snap(); p.icon = [...v.trim()].slice(0, 2).join(''); commit(b); route();
}

// ── Floating menu (shared by the picker, widget and page menus) ──
let menuState = null;
function closeMenu() {
  if (!menuState) return;
  const { el, keys, out, onClose } = menuState;
  menuState = null;
  el.remove();
  document.removeEventListener('keydown', keys, true);
  document.removeEventListener('mousedown', out, true);
  onClose?.();
}
function openMenu(anchor, { title, search, items, onClose }) {
  closeMenu();
  const el = document.createElement('div');
  el.id = 'wmenu'; el.className = 'pop wmenu';
  el.innerHTML = `${search ? '<input class="wm-q" placeholder="Buscar widget…" autocomplete="off" spellcheck="false">' : ''}${title ? `<div class="pop-h">${esc(title)}</div>` : ''}<div class="wm-list"></div>`;
  document.body.appendChild(el);
  let sel = 0, shown = items;
  const draw = () => {
    el.querySelector('.wm-list').innerHTML = shown.map((it, i) => `<div class="pop-i wm-i ${i === sel ? 'sel' : ''} ${it.danger ? 'danger' : ''}" data-i="${i}">`
      + `<span><span class="wm-ic">${esc(it.icon || '')}</span>${esc(it.label)}</span>${it.hint ? `<span class="faint">${esc(it.hint)}</span>` : ''}</div>`).join('')
      || '<div class="pop-h">Nada coincide</div>';
    el.querySelector('.wm-i.sel')?.scrollIntoView({ block: 'nearest' });
  };
  draw();
  const r = anchor.getBoundingClientRect(), mh = el.offsetHeight, mw = el.offsetWidth;
  el.style.left = `${clamp(r.left, 8, innerWidth - mw - 8)}px`;
  el.style.top = `${r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4}px`;
  const pick = i => { const it = shown[i]; if (!it) return; closeMenu(); it.run(); };
  el.addEventListener('mousedown', e => { const i = e.target.closest('.wm-i'); if (i) { e.preventDefault(); pick(+i.dataset.i); } });
  el.addEventListener('mousemove', e => { const i = e.target.closest('.wm-i'); if (i && +i.dataset.i !== sel) { sel = +i.dataset.i; draw(); } });
  const q = el.querySelector('.wm-q');
  if (q) {
    q.focus();
    q.addEventListener('input', () => { const s = q.value.trim().toLowerCase(); shown = items.filter(it => `${it.label} ${it.hint || ''}`.toLowerCase().includes(s)); sel = 0; draw(); });
  }
  const keys = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, shown.length); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + shown.length) % Math.max(1, shown.length); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(sel); }
  };
  const out = e => { if (!el.contains(e.target)) closeMenu(); };
  document.addEventListener('keydown', keys, true);
  setTimeout(() => document.addEventListener('mousedown', out, true));
  menuState = { el, keys, out, onClose };
}

// ── Events ────────────────────────────────────────────────
$('#page').addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const t = e.target.closest('[data-wact="drag"],[data-wact="resize"]');
  if (!t) return;
  const el = t.closest('.w');
  t.dataset.wact === 'drag' ? startDrag(e, el) : startResize(e, el);
});
$('#page').addEventListener('click', e => {
  const a = e.target.closest('[data-wact],[data-pact],[data-pomo-act]');
  if (!a) return;
  const el = a.closest('.w'), p = curPage(), w = el && p?.widgets.find(x => x.id === el.dataset.wid);
  const act = a.dataset.wact || a.dataset.pact || a.dataset.pomoAct;
  if (act === 'add') openPicker(a, w?.id);
  else if (act === 'add-end') openPicker(a, null);
  else if (act === 'config' && w) configWidget(w);
  else if (act === 'new-note') openNew();
  else if (act === 'icon' && p) setPageIcon(p);
  else if (a.dataset.pomoAct) {
    if (act === 'go') { if (pomo.end) { pomo.left = pomoLeft(); pomo.end = 0; } else pomo.end = Date.now() + pomoLeft() * 1000; }
    if (act === 'reset') { pomo.end = 0; pomo.left = 0; }
    if (act === 'skip') { pomo.mode = pomo.mode === 'work' ? 'rest' : 'work'; pomo.end = 0; pomo.left = 0; }
    pomoSave(); pomoTick();
  }
});
// Double-click a text-like widget to edit it
$('#page').addEventListener('dblclick', e => {
  const el = e.target.closest('.w');
  if (!el || e.target.closest('a, button, input, .task, .w-hd')) return;
  const w = curPage()?.widgets.find(x => x.id === el.dataset.wid);
  if (w && ['text', 'schedule', 'note'].includes(w.type)) configWidget(w);
});
// Page title: edit in place
$('#page').addEventListener('keydown', e => {
  if (e.target.hasAttribute?.('data-ptitle') && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); e.target.blur(); }
});
$('#page').addEventListener('focusout', e => {
  if (!e.target.hasAttribute?.('data-ptitle')) return;
  const p = curPage(), v = e.target.textContent.replace(/\s+/g, ' ').trim();
  if (!p || v === p.title) return;
  const b = snap(); p.title = v || 'Sin título'; commit(b); renderPages();
  document.title = p.title;
});
// Sidebar: pages
$('#pages').addEventListener('click', e => {
  const m = e.target.closest('[data-pact="menu"]');
  if (!m) return;
  e.preventDefault(); e.stopPropagation();
  const p = LAYOUT.pages.find(x => x.id === m.closest('.pg').dataset.pid);
  if (p) pageMenu(m, p);
});
$('#page-add').addEventListener('click', e => {
  const items = [
    { icon: '◇', label: 'Página en blanco', run: () => newPage('blank') },
    { icon: '✎', label: 'Student dashboard', run: () => newPage('student') },
  ];
  if (curPage()) items.push({ icon: '⧉', label: `Copia de ${curPage().title}`, run: () => newPage('copy') });
  openMenu(e.currentTarget, { title: 'Nueva página', items });
});
// Ctrl Z: undo the last layout change
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
  const t = e.target;
  if (t.closest?.('input, textarea, [contenteditable]') || !undoStack.length || currentPageId() == null) return;
  e.preventDefault();
  LAYOUT.pages = undoStack.pop();
  saveLayout();
  if (!curPage()) location.hash = '#/home'; else route();
  syncNote('Deshecho');
});
