'use strict';
// HUD: reads the whole vault from /api/vault and renders it.
// Everything personal (assistant name, how it addresses you, study plan, AI for the chat) lives in
// Scripts/hud/dashboard.json, so the same code serves any vault.

let VAULT = '';            // Obsidian vault name (the folder name; the server sends it)
let NAME = 'Asistente';    // dashboard.json -> assistant
let SAL = '';              // dashboard.json -> salutation ("sir", a name…); empty = none
let AI = 'claude';         // dashboard.json -> ai: claude | gemini
let TAG = 'asistente';     // dashboard.json -> tag: the assistant's own recommendations (#tag) in the Daily note
let STUDY = null;          // dashboard.json -> study (optional; null hides the study card and page)
const hi = s => SAL ? `${s}, ${SAL}` : s;
const AI_NAME = () => AI === 'gemini' ? 'Gemini CLI' : 'Claude Code';
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const hm = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h + (m || 0) / 60; };
const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Study plan from dashboard.json. Dates YYYY-MM-DD; days = weekdays (0 Sunday … 6 Saturday).
function buildStudy(s) {
  if (!s || s.enabled === false || !s.start || !s.end) return null;
  const mon = parseYmd(s.start); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
  return {
    title: s.title || 'Estudio', desc: s.desc || '', note: s.note || '', task: s.task || 'sesión de estudio',
    start: s.start, end: s.end, monday1: ymd(mon), days: s.days || [1, 2, 3, 4, 5],
    from: s.from || '14:00', to: s.to || '17:00', blocks: s.blocks || [], schedule: s.schedule || '',
    off: new Set(s.off || []), phases: s.phases || [], parallel: s.parallel || [], after: s.after || [],
    notes: s.notes || [], overText: s.overText || 'Plan terminado', countdown: s.countdown || null, foot: s.foot || '',
  };
}

// ── Utilities ─────────────────────────────────────────────
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dayDiff = (a, b) => Math.round((parseYmd(a) - parseYmd(b)) / 86400000);
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtShort = s => `${+s.slice(8)} ${MESES[+s.slice(5, 7) - 1].slice(0, 3)}`;
const isOpen = t => t.status === ' ' || t.status === '/';
const noteHref = p => `#/note/${encodeURIComponent(p)}`;
const editHref = p => `#/edit/${encodeURIComponent(p)}`;
// Raw/ is immutable and Wiki/ belongs to Hollis (CLAUDE.md); hidden folders and Scripts/ are off limits too
const editable = p => !/^(raw|wiki|scripts)\//i.test(p) && !/(^|\/)\./.test(p);
const relDays = n => n === 0 ? 'hoy' : n === 1 ? 'mañana' : `en ${n} días`;

const DASH_DEFAULT = { title: 'command center', icon: '♜', quote: '', clock24: false, music: '', habits: [] };

let S = null;            // parsed vault
let calOffset = 0;       // months shown away from the current one
let current = null;      // path of the open note
let lastHash = null;
let anim = 0;            // sphere animation token
let lastSig = '';        // signature of the vault (paths + mtimes)
const openFolders = new Set(JSON.parse(localStorage.getItem('hud.folders') || '["Projects","Wiki"]'));

// ── Parsing ───────────────────────────────────────────────
function parseFront(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const fm = {};
  if (!m) return { fm, body: content };
  for (const line of m[1].split(/\r?\n/)) {
    const k = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (k) fm[k[1]] = k[2].replace(/^["']|["']$/g, '').trim();
  }
  return { fm, body: content.slice(m[0].length) };
}

function parseTasks(path, content) {
  const out = [];
  let section = '', fence = false;
  content.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) return;
    const h = line.match(/^#{1,6}\s+(.*)/);
    if (h) { section = h[1].trim(); return; }
    const t = line.match(/^(\s*)[-*] \[(.)\] (.*)$/);
    if (!t) return;
    const due = (t[3].match(/📅\s*(\d{4}-\d{2}-\d{2})/u) || [])[1] || null;
    out.push({ path, line: i, raw: line, status: t[2], text: t[3], due, section });
  });
  return out;
}

function build(j) {
  const today = ymd(new Date());
  const files = j.files.map(f => {
    const { fm, body } = parseFront(f.content);
    const name = f.path.split('/').pop().replace(/\.md$/, '');
    return { ...f, name, fm, body, tasks: parseTasks(f.path, f.content), links: new Set() };
  }).sort((a, b) => a.path.localeCompare(b.path));
  const byPath = Object.fromEntries(files.map(f => [f.path, f]));
  const byName = {};
  for (const f of files) byName[f.name.toLowerCase()] ??= f;
  for (const f of files) {
    for (const m of f.content.matchAll(/\[\[([^\]|#^]+)/g)) {
      const t = byName[m[1].trim().toLowerCase()];
      if (t && t !== f) f.links.add(t.path);
    }
  }
  const dailies = files.filter(f => /^Daily\/\d{4}-\d{2}-\d{2}\.md$/.test(f.path)).sort((a, b) => a.name.localeCompare(b.name));
  let dash = {};
  try { dash = JSON.parse(j.dash || '{}'); } catch { dash = {}; }
  VAULT = j.vaultName || VAULT;
  NAME = dash.assistant || 'Asistente';
  SAL = dash.salutation ?? '';
  AI = dash.ai === 'gemini' ? 'gemini' : 'claude';
  TAG = (dash.tag || NAME).toLowerCase().replace(/\s+/g, '-');
  STUDY = buildStudy(dash.study);
  return {
    today, files, byPath, byName, dailies,
    dash: { ...DASH_DEFAULT, ...dash },
    voiceInfo: j.voice || {},
    banners: [].concat(j.banners || []),
    iconImg: j.iconImg || '',
    latest: dailies.at(-1) || null,
    todayNote: byPath[`Daily/${today}.md`] || null,
    projects: files.filter(f => f.path.startsWith('Projects/') && f.fm.type === 'project'),
    about: byPath['About Me.md'] || null,
  };
}

// ── Derived data ──────────────────────────────────────────
const norm = s => s
  .replace(/\*\(carried[^)]*\)\*/gi, '')
  .replace(/[📅✅❌⏳🛫➕]\s*\d{4}-\d{2}-\d{2}/gu, '')
  .replace(/#\S+/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();

function datedTasks() {
  const src = [...S.projects.flatMap(p => p.tasks), ...(S.latest ? S.latest.tasks : [])];
  const open = src.filter(t => isOpen(t) && t.due);
  const byDue = (a, b) => a.due.localeCompare(b.due);
  const lim = addDays(S.today, 7);
  return {
    over: open.filter(t => t.due < S.today).sort(byDue),
    today: open.filter(t => t.due === S.today),
    soon: open.filter(t => t.due > S.today && t.due <= lim).sort(byDue),
  };
}

function dragging() {
  if (!S.latest) return [];
  const first = new Map();
  for (const d of S.dailies) for (const t of d.tasks) {
    const k = norm(t.text);
    if (k && !first.has(k)) first.set(k, d.name);
  }
  return S.latest.tasks.filter(isOpen).map(t => {
    const byDate = dayDiff(S.today, first.get(norm(t.text)) || S.latest.name);
    const m = t.text.match(/carried (\d+) day/i);
    const byNote = m ? Number(m[1]) + dayDiff(S.today, S.latest.name) : 0;
    return { t, days: Math.max(byDate, byNote) };
  }).filter(x => x.days >= 2).sort((a, b) => b.days - a.days);
}

// Birthdays (dd/mm, yearly) and monthly anniversaries from About Me (English or Spanish wording)
function aboutDates() {
  const fixed = [], monthly = [];
  for (const line of (S.about?.content || '').split(/\r?\n/)) {
    let m = line.match(/^- (?:Birthday|Cumpleaños):\s*(\d{2})\/(\d{2})/i);
    if (m) fixed.push({ icon: '🎂', txt: 'Su cumpleaños', dd: m[1], mm: m[2] });
    m = line.match(/^- ([^:]+?):.*?(?:Birthday|Cumpleaños):? (\d{2})\/(\d{2})/i);
    if (m) fixed.push({ icon: '🎂', txt: m[1], dd: m[2], mm: m[3] });
    const a = line.match(/^- ([^:]+?):.*?(?:anniversary on the|aniversario (?:mensual )?(?:el|los)) (\d{1,2})/i);
    if (a) monthly.push({ icon: '♡', txt: `Mesiversario con ${a[1]}`, dd: +a[2] });
  }
  return { fixed, monthly };
}

function events() {
  const { fixed, monthly } = aboutDates();
  const y = +S.today.slice(0, 4);
  const ev = fixed.map(e => {
    let s = `${y}-${e.mm}-${e.dd}`;
    if (s < S.today) s = `${y + 1}-${e.mm}-${e.dd}`;
    return { icon: e.icon, txt: e.txt, days: dayDiff(s, S.today) };
  });
  for (const e of monthly) {
    const d = parseYmd(S.today);
    let t = new Date(d.getFullYear(), d.getMonth(), e.dd);
    if (ymd(t) < S.today) t = new Date(d.getFullYear(), d.getMonth() + 1, e.dd);
    ev.push({ icon: e.icon, txt: e.txt, days: dayDiff(ymd(t), S.today) });
  }
  return ev.filter(e => e.days <= 14).sort((a, b) => a.days - b.days);
}

const isStudyDay = s => { const w = parseYmd(s).getDay(); return STUDY.days.includes(w) && !STUDY.off.has(s) && s >= STUDY.start && s <= STUDY.end; };

function study() {
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  const fh = hm(STUDY.from), th = hm(STUDY.to);
  const week = Math.max(1, Math.floor(dayDiff(S.today, STUDY.monday1) / 7) + 1);
  // current phase, or the next one during a gap (holidays)
  const phase = STUDY.phases.find(p => S.today >= p.from && S.today <= p.to)
    || STUDY.phases.find(p => S.today < p.from) || null;
  const over = S.today > STUDY.end;
  let status;
  if (over) {
    status = { live: false, text: STUDY.overText };
  } else if (isStudyDay(S.today) && h >= fh && h < th) {
    const blk = STUDY.blocks.find(b => h < hm(b.until));
    status = { live: true, text: `En sesión · faltan ${Math.round((th - h) * 60)} min`, block: blk ? blk.name : '' };
  } else {
    let d = S.today;
    if (!(isStudyDay(d) && h < fh)) { d = addDays(d, 1); while (!isStudyDay(d) && d <= STUDY.end) d = addDays(d, 1); }
    const n = dayDiff(d, S.today);
    const when = n === 0 ? 'hoy' : n === 1 ? 'mañana' : `el ${DIAS[parseYmd(d).getDay()]} ${fmtShort(d)}`;
    status = { live: false, text: d > STUDY.end ? 'Sin más sesiones en el plan' : `Siguiente sesión ${when}, ${STUDY.from}` };
  }
  const taskRe = new RegExp(reEsc(STUDY.task), 'i');
  const done = new Set(S.dailies.filter(d => d.tasks.some(t => t.status.toLowerCase() === 'x' && taskRe.test(t.text))).map(d => d.name));
  let streak = 0, d = S.today;
  if (!done.has(d)) d = addDays(d, -1);
  for (let i = 0; i < 400; i++) {
    const w = parseYmd(d).getDay();
    if (!STUDY.days.includes(w) || STUDY.off.has(d)) { d = addDays(d, -1); continue; }
    if (!done.has(d)) break;
    streak++; d = addDays(d, -1);
  }
  const started = S.today >= STUDY.start;
  const pct = Math.min(100, Math.max(0, (dayDiff(S.today, STUDY.start) / dayDiff(STUDY.end, STUDY.start)) * 100));
  const daysLeft = Math.max(0, dayDiff(STUDY.end, S.today));
  const toGoal = STUDY.countdown?.date ? dayDiff(STUDY.countdown.date, S.today) : null;
  return { week, phase, status, streak, sessions: done.size, pct, started, over, daysLeft, toGoal };
}
// "{week}" and "{week-1}" in the plan's notes
const fillWeek = (s, week) => String(s).replace(/\{week-1\}/g, Math.max(0, week - 1)).replace(/\{week\}/g, week);

// ── Inline markdown ───────────────────────────────────────
function inline(s) {
  let h = esc(s);
  h = h.replace(/\*\(carried (\d+) days?\)\*/gi, '<span class="tag">arrastrada $1 d</span>');
  h = h.replace(/📅\s*(\d{4}-\d{2}-\d{2})/gu, (m, d) => `<span class="due ${d < S.today ? 'late' : d === S.today ? 'now' : ''}">${fmtShort(d)}</span>`);
  h = h.replace(/[✅❌]\s*\d{4}-\d{2}-\d{2}/gu, '');
  h = h.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, t, a) => {
    const f = S.byName[t.split('#')[0].trim().toLowerCase()];
    const label = a || t;
    return f ? `<a class="wl" href="${noteHref(f.path)}">${label}</a>` : `<span class="wl dead">${label}</span>`;
  });
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  h = h.replace(/(^|\s)#(?!\d+(?![\p{L}\w-]))([\p{L}\w-]+)/gu, '$1<span class="hashtag">#$2</span>');
  return h;
}
// Same, without links (for text inside a link)
function plain(s) {
  return esc(s)
    .replace(/\*\(carried[^)]*\)\*/gi, '')
    .replace(/[📅✅❌]\s*\d{4}-\d{2}-\d{2}/gu, '')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, t, a) => a || t)
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();
}

// ── Block markdown (for the note view) ────────────────────
let mdPath = null;       // note being rendered by md(), so its tasks can be ticked
function md(src, title) {
  const lines = src.split(/\r?\n/);
  let out = '', i = 0, firstHeading = true;
  const para = [];
  const flush = () => { if (para.length) { out += `<p>${inline(para.join(' '))}</p>`; para.length = 0; } };
  const listRe = /^\s*([-*+]|\d+\.)\s+/;
  while (i < lines.length) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      flush();
      const lang = l.trim().slice(3).trim();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out += /^dataview|^tasks/.test(lang)
        ? `<div class="dv">Vista dinámica de Obsidian (${esc(lang)}). Ábrala en Obsidian para verla.</div>`
        : `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
      continue;
    }
    if ((m = l.match(/^(#{1,6})\s+(.*)/))) {
      flush();
      i++;
      if (firstHeading && m[1].length === 1 && title && m[2].trim() === title) { firstHeading = false; continue; }
      firstHeading = false;
      const n = Math.min(m[1].length + 1, 6);
      out += `<h${n}>${inline(m[2])}</h${n}>`;
      continue;
    }
    if (/^\s*(---|\*\*\*|___)\s*$/.test(l)) { flush(); out += '<hr>'; i++; continue; }
    if (/^>/.test(l)) {
      flush();
      const buf = [];
      while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      const c = buf[0].match(/^\[!(\w+)\][+-]?\s*(.*)/);
      out += c
        ? `<div class="callout ${esc(c[1].toLowerCase())}"><div class="ct">${inline(c[2] || c[1])}</div>${md(buf.slice(1).join('\n'))}</div>`
        : `<blockquote>${md(buf.join('\n'))}</blockquote>`;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const body = rows.slice(1).filter(r => !/^[\s|:-]+$/.test(r));
      out += `<table><thead><tr>${cells(rows[0]).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>`
        + `<tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      continue;
    }
    if (listRe.test(l)) {
      flush();
      out += '<ul class="md-list">';
      while (i < lines.length && listRe.test(lines[i])) {
        const li = lines[i++];
        const lvl = Math.floor(li.match(/^\s*/)[0].replace(/\t/g, '    ').length / 2);
        const t = li.match(/^\s*[-*+] \[(.)\] (.*)$/);
        const style = lvl ? ` style="margin-left:${lvl * 1.4}em"` : '';
        if (t) {
          const cls = isOpen({ status: t[1] }) ? '' : t[1] === '-' ? 'killed' : 'done';
          out += `<li class="task ${cls}"${style}${taskAttrs(mdPath, li, -1)}><span class="box">${cls === 'done' ? '✓' : cls === 'killed' ? '–' : ''}</span><span class="tx">${inline(t[2])}</span></li>`;
        } else {
          const num = li.match(/^\s*(\d+)\./);
          out += `<li class="bul"${style}><span class="dot">${num ? num[1] + '.' : '•'}</span><span class="tx">${inline(li.replace(listRe, ''))}</span></li>`;
        }
      }
      out += '</ul>';
      continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    para.push(l.trim());
    i++;
  }
  flush();
  return out;
}

const mdIn = (path, src, title) => { mdPath = path; try { return md(src, title); } finally { mdPath = null; } };

// Section of a note between "## <heading>" and the next "## "
function sectionText(f, re) {
  const lines = f.body.split(/\r?\n/);
  const start = lines.findIndex(l => /^##\s/.test(l) && re.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, k) => k > start && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start + 1, end).join('\n').trim();
}

// ── Pieces ────────────────────────────────────────────────
const taskHtml = (t, { source = false, prefix = '' } = {}) => {
  const cls = isOpen(t) ? '' : t.status === '-' ? 'killed' : 'done';
  const src = source ? `<a class="src" href="${noteHref(t.path)}">${esc(t.path.split('/').pop().replace(/\.md$/, ''))}</a>` : '';
  return `<li class="task ${cls}"${taskAttrs(t.path, t.raw, t.line)}><span class="box">${cls === 'done' ? '✓' : cls === 'killed' ? '–' : ''}</span><span class="tx">${prefix}${inline(t.text)}</span>${src}</li>`;
};
// Clickable checkbox: the note's path, the exact line and a line hint (the server re-finds it if it moved)
function taskAttrs(path, raw, line) {
  if (!path || raw == null || !editable(path)) return '';
  return ` data-tpath="${esc(path)}" data-traw="${esc(raw)}" data-tline="${line}"`;
}
const taskList = (ts, opts) => ts.length ? `<ul class="tasks">${ts.map(t => taskHtml(t, opts)).join('')}</ul>` : '<p class="empty">Nada aquí.</p>';
const sec = (title, body) => `<section class="sec"><div class="sec-h">${esc(title)}</div>${body}</section>`;
const stat = (n, l, alert) => `<div class="stat ${alert ? 'alert' : ''}"><div class="n">${n}</div><div class="l">${esc(l)}</div></div>`;
const bar = pct => `<div class="bar"><div style="width:${pct}%"></div></div>`;
const head = (title, sub, eyebrow = '') => `${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h1>${esc(title)}</h1>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}`;

// ── Dashboard pieces ──────────────────────────────────────
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const blk = (title, body, band = false) => `<div class="blk"><div class="blk-h ${band ? 'band' : ''}">${esc(title)}</div>${body}</div>`;

// Dashboard icon: profile photo from Scripts/hud/icon/ if there is one, else the text icon.
function iconHtml(extra = '') {
  return S.iconImg
    ? `<div class="dicon photo ${extra}"><img src="/icon/${encodeURIComponent(S.iconImg)}" alt=""></div>`
    : `<div class="dicon ${extra}">${esc(S.dash.icon)}</div>`;
}

function coverHtml() {
  const imgs = S.banners;
  const doy = dayDiff(S.today, `${S.today.slice(0, 4)}-01-01`);
  const pick = [];
  for (let i = 0; i < Math.min(4, imgs.length); i++) pick.push(imgs[(doy + i) % imgs.length]);
  const tiles = pick.length
    ? pick.map(f => `<div class="tile" style="background-image:url('/banner/${encodeURIComponent(f)}')"></div>`).join('')
    : '<div class="tile ph1"></div><div class="tile ph2"></div><div class="tile ph3"></div><span class="cover-hint">Ponga sus fotos en Scripts/hud/banner/</span>';
  const quote = S.dash.quote ? `<div class="tile quote"><p>${esc(S.dash.quote)}</p></div>` : '';
  return `<div class="cover">${quote}${tiles}</div>`;
}

function clockHtml() {
  return `<div class="flip">
    <div class="fl"><span id="clk-h">--</span><small id="clk-ap"></small></div>
    <div class="fl"><span id="clk-m">--</span><small id="clk-d" class="r"></small></div>
  </div>`;
}
function setDigit(el, v) {
  if (el.textContent === v) return;
  const tile = el.parentElement;
  if (el.textContent !== '--') { tile.classList.remove('flipping'); void tile.offsetWidth; tile.classList.add('flipping'); }
  el.textContent = v;
}
function tickClock() {
  const h = $('#clk-h');
  if (!h || !S) return;
  const now = new Date(), c24 = !!S.dash.clock24;
  const hh = c24 ? now.getHours() : (now.getHours() % 12 || 12);
  setDigit(h, pad(hh));
  setDigit($('#clk-m'), pad(now.getMinutes()));
  $('#clk-ap').textContent = c24 ? '' : now.getHours() < 12 ? 'am' : 'pm';
  $('#clk-d').textContent = DIAS[now.getDay()];
}

// Habits: "hábitos:: a, b" in the Daily note, plus "auto" habits that come from a ticked task
const habitRe = /^h[áa]bitos::[ \t]*([^\r\n]*)/im;
function habitsDone(note) {
  const set = new Set();
  if (!note) return set;
  const m = note.content.match(habitRe);
  if (m) m[1].split(',').map(s => s.trim().toLowerCase()).filter(Boolean).forEach(s => set.add(s));
  for (const h of S.dash.habits) {
    if (h.auto && note.tasks.some(t => t.status.toLowerCase() === 'x' && t.text.toLowerCase().includes(h.auto.toLowerCase()))) set.add(h.id);
  }
  return set;
}
function weekDays() {
  const w = (parseYmd(S.today).getDay() + 6) % 7;
  const mon = addDays(S.today, -w);
  return [...Array(7)].map((_, i) => addDays(mon, i));
}
function habitTable() {
  const H = S.dash.habits;
  if (!H.length) return '<p class="empty">Sin hábitos. Se configuran en Scripts/hud/dashboard.json.</p>';
  const totals = H.map(() => 0);
  const rows = weekDays().map(d => {
    const note = S.byPath[`Daily/${d}.md`];
    const done = habitsDone(note);
    const future = d > S.today;
    const cells = H.map((h, i) => {
      const on = done.has(h.id);
      if (on) totals[i]++;
      const can = note && !future && !h.auto;
      const why = h.auto ? `Se marca sola al tachar «${h.auto}» en la nota del día` : future ? '' : !note ? 'No hay nota de ese día' : '';
      const attrs = can ? `data-date="${d}" data-habit="${esc(h.id)}"` : 'disabled';
      return `<td title="${esc(why)}"><button class="hb ${on ? 'on' : ''} ${h.auto ? 'auto' : ''}" ${attrs}>${on ? '✓' : ''}</button></td>`;
    }).join('');
    const label = note ? `<a href="${noteHref(note.path)}">${DIAS[parseYmd(d).getDay()]}</a>` : DIAS[parseYmd(d).getDay()];
    return `<tr class="${d === S.today ? 'today' : ''} ${future ? 'future' : ''}"><th>${label}</th>${cells}</tr>`;
  }).join('');
  return `<table class="habits">
    <thead><tr><th><span class="hi">Aa</span>día</th>${H.map(h => `<th title="${esc(h.label)}"><span class="hi">${esc(h.icon || '')}</span>${esc(h.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><th>semana</th>${totals.map(n => `<td>${n}/7</td>`).join('')}</tr></tfoot>
  </table>`;
}

function calendarInner() {
  const base = parseYmd(S.today);
  const first = new Date(base.getFullYear(), base.getMonth() + calOffset, 1);
  const y = first.getFullYear(), m = first.getMonth();
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const weeks = Math.ceil((lead + days) / 7);
  const { fixed, monthly } = aboutDates();
  const due = [...S.projects.flatMap(p => p.tasks), ...(S.latest ? S.latest.tasks : [])].filter(t => isOpen(t) && t.due);
  let cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(w => `<div class="wd">${w}</div>`).join('');
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(y, m, 1 - lead + i), s = ymd(d);
    const note = S.byPath[`Daily/${s}.md`];
    const ev = [...fixed.filter(e => +e.mm === d.getMonth() + 1 && +e.dd === d.getDate()), ...monthly.filter(e => e.dd === d.getDate())];
    const dd = due.filter(t => t.due === s);
    const tip = [...ev.map(e => `${e.icon} ${e.txt}`), ...dd.map(t => `📅 ${plain(t.text)}`), note ? 'Nota del día' : ''].filter(Boolean).join('\n');
    const dots = (note ? '<i></i>' : '') + (ev.length ? '<i class="ev"></i>' : '') + (dd.length ? '<i class="due"></i>' : '');
    const cls = `cd ${d.getMonth() !== m ? 'out' : ''} ${s === S.today ? 'now' : ''}`;
    const inner = `${d.getDate()}${dots ? `<span class="dots">${dots}</span>` : ''}`;
    cells += note
      ? `<a class="${cls}" href="${noteHref(note.path)}" title="${esc(tip)}">${inner}</a>`
      : `<div class="${cls}" title="${esc(tip)}">${inner}</div>`;
  }
  return `<div class="cal-h"><button data-cal="-1" title="Mes anterior">‹</button><span data-cal="0" title="Volver a hoy">${MESES[m]} ${y}</span><button data-cal="1" title="Mes siguiente">›</button></div>
    <div class="cal-g">${cells}</div>`;
}

// Music link → embeddable player (YouTube Music / YouTube / Spotify)
function musicEmbed(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m)\./, '');
  const ok = s => /^[\w-]+$/.test(s || '');
  if (host === 'open.spotify.com') {
    const m = u.pathname.match(/^\/(?:intl-[a-z]+\/)?(?:embed\/)?(playlist|album|track|artist|show|episode)\/([A-Za-z0-9]+)/);
    return m ? { kind: 'spotify', src: `https://open.spotify.com/embed/${m[1]}/${m[2]}` } : null;
  }
  if (['youtube.com', 'music.youtube.com', 'youtu.be'].includes(host)) {
    const list = u.searchParams.get('list');
    const v = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
    if (ok(v)) return { kind: 'yt', src: `https://www.youtube.com/embed/${v}${ok(list) ? `?list=${list}` : ''}` };
    if (ok(list)) return { kind: 'yt', src: `https://www.youtube.com/embed/videoseries?list=${list}` };
  }
  return null;
}

// The player lives in the sidebar, outside the page, so it keeps playing while you navigate.
let musicSrc = null;
function renderMusic() {
  const box = $('#music');
  const mu = musicEmbed(S.dash.music || S.dash.spotify);
  const src = mu ? mu.src : '';
  if (src === musicSrc) return;
  musicSrc = src;
  const closed = localStorage.getItem('hud.music') === 'closed';
  box.className = `music ${closed ? 'closed' : ''}`;
  box.innerHTML = mu
    ? `<div class="music-h"><button data-act="music-toggle">♪ Música <span class="chev">›</span></button><button data-act="music-clear" class="faint" title="Cambiar enlace">cambiar</button></div>
       <div class="music-b"><iframe class="${mu.kind}" src="${esc(mu.src)}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe></div>`
    : `<div class="music-h"><span>♪ Música</span></div>
       <input id="music-in" class="search music-in" placeholder="Enlace de YouTube Music…" autocomplete="off" spellcheck="false" title="Pegue el enlace de una playlist, canción o álbum de YouTube Music, YouTube o Spotify y presione Enter">`;
}

// ── Views ─────────────────────────────────────────────────
function viewHome() {
  const now = new Date();
  const hr = now.getHours();
  const greet = hr < 5 ? 'Buenas noches' : hr < 12 ? 'Buenos días' : hr < 19 ? 'Buenas tardes' : 'Buenas noches';
  const dt = datedTasks(), dr = dragging(), st = STUDY ? study() : null, ev = events();
  const base = S.todayNote || S.latest;
  const top = base ? base.tasks.filter(t => /^top 3/i.test(t.section) && t.text.trim()) : [];
  const rest = base ? base.tasks.filter(t => !/^top 3/i.test(t.section) && isOpen(t) && t.text.trim()) : [];
  const brief = base ? sectionText(base, /briefing/i) : null;
  const red = dr.filter(x => x.days >= 3);
  const open = rest.length + top.filter(isOpen).length;
  const dated = [...dt.over, ...dt.today, ...dt.soon];

  const hello = `${hi(greet)}. ${cap(DIAS[now.getDay()])} ${now.getDate()} de ${MESES[now.getMonth()]}: `
    + `${open} pendientes, <span class="${dt.over.length ? 'late' : ''}">${dt.over.length} vencidas</span>${st ? `, racha de estudio de ${st.streak}` : ''}.`
    + (S.todayNote ? '' : ` <span class="muted">Aún no hay nota de hoy (muestro la de ${esc(S.latest?.name || '—')}); dígale <code>morning</code> a ${esc(NAME)}.</span>`);

  const left = `
    ${clockHtml()}
    ${st && st.toGoal != null ? `<div class="mini"><div class="n">${Math.max(0, st.toGoal)}</div><div class="l">${esc(STUDY.countdown.label || 'días')}${STUDY.countdown.note ? '*' : ''}</div></div>` : ''}
    ${st ? `<a class="card" href="#/study"><div class="ch">${esc(STUDY.title)}</div>
      <div class="big ${st.status.live ? 'live' : ''}">${esc(st.status.text)}</div>
      <div class="muted small">${st.over ? 'Plan completo' : st.phase && st.started ? `${esc(st.phase.topic)} · hasta el ${fmtShort(st.phase.to)}` : `El plan empieza el ${fmtShort(STUDY.start)}`}</div>
      ${bar(st.pct)}</a>` : ''}
    ${blk('Próximos días', ev.length
      ? ev.map(e => `<div class="evl">${e.icon} ${esc(e.txt)} <span class="faint">· ${relDays(e.days)}</span></div>`).join('')
      : '<p class="empty">Sin fechas especiales en 14 días.</p>')}`;

  const center = `
    ${red.length ? `<div class="callout warn"><div class="ct">Decida hoy</div>${taskList(red.map(x => x.t))}<div class="hint">Hacer hoy · reprogramar · matar con <code>kill:</code></div></div>` : ''}
    ${blk('Hábitos', `<div class="tbl-cap">✔ Semana del ${fmtShort(weekDays()[0])}</div>${habitTable()}`, true)}
    ${blk('Pendientes', taskList(rest), true)}
    ${brief ? `<details class="brief"><summary>Briefing de ${esc(NAME)} · ${esc(base.name)}</summary><div class="doc">${mdIn(base.path, brief)}</div></details>` : ''}`;

  const right = `
    <div class="cal" id="cal">${calendarInner()}</div>
    ${blk('Prioridades de hoy', (top.length ? taskList(top) : '<p class="empty">Sin Top 3 todavía.</p>')
      + (!S.todayNote && base && top.length ? `<div class="faint small">de ${esc(base.name)}</div>` : ''))}
    ${blk('Con fecha', dated.length ? taskList(dated) : '<p class="empty">Nada con fecha esta semana.</p>')}`;

  return `${coverHtml()}
    <div class="dash">
      ${iconHtml()}
      <h1 class="dtitle">${esc(S.dash.title)}</h1>
      <div class="hello"><span class="hello-i">❦</span><div>${hello}</div></div>
      <div class="ask">
        <input id="ask-in" placeholder="Pregúntele algo a ${esc(NAME)}… o hable con Ctrl Espacio" autocomplete="off" spellcheck="true" lang="es">
        <button class="mic" data-act="mic" title="Hablar (Ctrl Espacio)">${MIC_SVG}</button>
        <a href="#/chat" class="faint small">${chat.job ? `${esc(NAME)} está respondiendo…` : chat.msgs.length ? 'Ver conversación' : 'Abrir chat'} →</a>
      </div>
      <div class="dgrid"><div class="col">${left}</div><div class="col">${center}</div><div class="col">${right}</div></div>
      <p class="faint small foot-note">${st && STUDY.countdown?.note ? `* ${esc(STUDY.countdown.note)} ` : ''}Nombre, hábitos, plan de estudio, icono y título: <code>Scripts/hud/dashboard.json</code>. Fotos: <code>Scripts/hud/banner/</code>. Foto de perfil: <code>Scripts/hud/icon/</code>.</p>
    </div>`;
}

function viewTasks() {
  const dt = datedTasks();
  let html = head('Tareas', 'Con fecha (proyectos y nota del día) y lo abierto hoy.');
  html += sec(`Vencidas · ${dt.over.length}`, taskList(dt.over, { source: true }));
  html += sec(`Para hoy · ${dt.today.length}`, taskList(dt.today, { source: true }));
  html += sec(`Próximos 7 días · ${dt.soon.length}`, taskList(dt.soon, { source: true }));
  if (S.latest) html += sec(`Abiertas en ${S.latest.name}`, taskList(S.latest.tasks.filter(isOpen)));
  for (const p of S.projects) {
    const open = p.tasks.filter(isOpen);
    if (open.length) html += sec(p.name, taskList(open));
  }
  return html;
}

function viewAcc() {
  const dr = dragging();
  let html = head('Accountability', 'Lo que se arrastra, mis recomendaciones y lo que se decidió soltar.');
  html += sec('Se está arrastrando', dr.length
    ? `<ul class="tasks">${dr.map(x => taskHtml(x.t, { prefix: `<span class="days ${x.days >= 3 ? 'red' : ''}">${x.days} d</span>` })).join('')}</ul>
       <p class="faint" style="font-size:13px">2 días: aviso. 3 o más: se decide ese día (hacer · reprogramar · <code>kill:</code>).</p>`
    : '<p class="empty">Nada se arrastra. Siga así.</p>');
  const recRe = new RegExp(`#${reEsc(TAG)}\\b`, 'i');
  const recs = S.latest ? S.latest.tasks.filter(t => isOpen(t) && recRe.test(t.text)) : [];
  html += sec(`Recomendaciones de ${esc(NAME)} · ${recs.length}`, recs.length ? taskList(recs) : `<p class="empty">Ninguna abierta. Son las tareas con <code>#${esc(TAG)}</code> en la nota del día.</p>`);
  const since = addDays(S.today, -7);
  const killed = [...S.dailies.filter(d => d.name >= since).flatMap(d => d.tasks), ...S.projects.flatMap(p => p.tasks)].filter(t => t.status === '-');
  html += sec(`Matadas · ${killed.length}`, killed.length ? taskList(killed, { source: true }) : '<p class="empty">Ninguna. Matar una tarea también es decidir.</p>');
  return html;
}

function viewProjects() {
  const ps = S.projects.slice().sort((a, b) => ((a.fm.status === 'active' ? 0 : 1) - (b.fm.status === 'active' ? 0 : 1)) || a.name.localeCompare(b.name));
  const rows = ps.map(p => {
    const open = p.tasks.filter(isOpen);
    return `<a class="row" href="${noteHref(p.path)}">
      <div class="r-title">${esc(p.name)}</div>
      <div class="r-next">${open[0] ? plain(open[0].text) : '<span class="faint">Sin siguiente acción</span>'}</div>
      <div class="r-meta"><span class="pill">${esc(p.fm.status || '—')}</span><span class="faint">${open.length} abiertas</span>${p.fm.due ? `<span class="faint">${fmtShort(p.fm.due)}</span>` : ''}</div>
    </a>`;
  }).join('');
  return head('Proyectos', 'Lo que está en marcha y su siguiente paso.') + `<div class="rows">${rows || '<p class="empty">Sin proyectos.</p>'}</div>`;
}

function viewStudy() {
  if (!STUDY) return head('Estudio', 'No hay plan de estudio configurado.')
    + '<p class="muted">Agréguelo en <code>Scripts/hud/dashboard.json</code> → <code>study</code> (fechas, días, horario y temas) y ponga <code>"enabled": true</code>.</p>';
  const st = study();
  const phaseHtml = (p, cls, when) => `<div class="phase ${cls}"><div class="w">${when}</div><div><div class="pt">${esc(p.topic)}</div>`
    + `${p.what ? `<div class="muted">${esc(p.what)}</div>` : ''}${p.res ? `<div class="faint" style="font-size:13px">${esc(p.res)}</div>` : ''}</div></div>`;
  let html = head(STUDY.title, STUDY.desc || `${STUDY.from}–${STUDY.to}`);
  html += `<div class="stats">${stat(st.daysLeft, 'días de plan')}${stat(st.streak, 'racha')}${stat(st.sessions, 'sesiones')}`
    + `${st.toGoal != null ? stat(Math.max(0, st.toGoal), STUDY.countdown.label || 'días') : ''}</div>`;
  html += `<div class="callout ${st.status.live ? 'note' : ''}"><div class="ct ${st.status.live ? 'live' : ''}">${esc(st.status.text)}</div>`
    + (st.status.live ? `<span class="muted">${st.status.block ? `Bloque actual: ${esc(st.status.block)}. ` : ''}Teléfono lejos.</span>` : STUDY.schedule ? `<span class="muted">${esc(STUDY.schedule)}</span>` : '')
    + `${bar(st.pct)}</div>`;
  if (st.phase && st.started && !st.over) {
    html += sec(S.today >= st.phase.from ? 'Ahora' : 'Lo siguiente', `<p><strong>${esc(st.phase.topic)}</strong> (${fmtShort(st.phase.from)} → ${fmtShort(st.phase.to)})${st.phase.what ? `: ${esc(st.phase.what)}` : ''}.</p>
      ${st.phase.res ? `<p class="muted">Recursos: ${esc(st.phase.res)}</p>` : ''}
      ${STUDY.notes.map(n => `<p class="muted">${esc(fillWeek(n, st.week))}</p>`).join('')}`);
  }
  html += sec('Plan', STUDY.phases.map(p => phaseHtml(p, S.today >= p.from && S.today <= p.to ? 'cur' : S.today > p.to ? 'past' : '', `${fmtShort(p.from)} → ${fmtShort(p.to)}`)).join('')
    + STUDY.parallel.map(p => phaseHtml(p, '', esc(p.label || 'en paralelo'))).join('')
    + STUDY.after.map(p => phaseHtml(p, S.today >= p.from ? 'cur' : '', `${fmtShort(p.from)} → ${fmtShort(p.to)}`)).join(''));
  const plan = STUDY.note ? S.byName[STUDY.note.toLowerCase()] : null;
  html += `<p class="faint" style="font-size:13px;margin-top:24px">${esc(STUDY.foot)}${plan ? ` Plan completo: <a class="wl" href="${noteHref(plan.path)}">${esc(plan.name)}</a>.` : ''}</p>`;
  return html;
}

function viewVault() {
  const edges = S.files.reduce((n, f) => n + f.links.size, 0);
  return head('Bóveda', `${S.files.length} notas. Arrastre para girar; clic en un punto para abrir la nota.`)
    + `<div class="sphere-wrap" id="sw"><canvas id="sphere"></canvas></div><div class="legend" id="legend"></div>`
    + `<p class="faint" style="font-size:13px;margin-top:14px">${edges} enlaces salientes.</p>`;
}

function viewNote(path) {
  const f = S.byPath[path];
  if (!f) return head('Nota no encontrada', path);
  const back = S.files.filter(o => o.links.has(f.path));
  const props = Object.entries(f.fm);
  const folder = path.split('/').slice(0, -1).join(' / ');
  return `<div class="crumbs">${esc(folder || 'Bóveda')}</div>
    <h1 class="title">${esc(f.name)}</h1>
    ${props.length ? `<div class="props">${props.map(([k, v]) => `<div class="prop"><span class="pk">${esc(k)}</span><span class="pv">${inline(v)}</span></div>`).join('')}</div>` : ''}
    <div class="actions">${editable(path)
      ? `<a class="act-pri" href="${editHref(path)}">Editar</a> · `
      : `<span class="faint">${/^wiki\//i.test(path) ? `El wiki lo mantiene ${esc(NAME)}` : 'Fuente inmutable'} · </span>`}
      <a href="obsidian://open?vault=${encodeURIComponent(VAULT)}&file=${encodeURIComponent(path.replace(/\.md$/, ''))}">Abrir en Obsidian ↗</a>
      ${editable(path) ? ` · <button class="lnk" data-act="trash">Mover a la papelera</button>` : ''}
      <span class="faint"> · modificada ${esc(f.mtime.replace('T', ' ').slice(0, 16))}</span></div>
    <article class="doc" ${editable(path) ? 'title="Doble clic para editar"' : ''}>${mdIn(path, f.body, f.name)}</article>
    ${back.length ? `<div class="backlinks"><div class="label">Enlazada desde</div>${back.map(b => `<a href="${noteHref(b.path)}">${esc(b.name)}</a>`).join('')}</div>` : ''}`;
}

// ── Editor ────────────────────────────────────────────────
let editing = null;      // { path, mtime, timer, dirty, saving }

async function api(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'X-Hollis': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(t || `HTTP ${r.status}`);
  return t;
}

function viewEdit(path) {
  const f = S.byPath[path];
  if (!f) return head('Nota no encontrada', path);
  if (!editable(path)) return head('Solo lectura', `Raw/ es inmutable y el wiki lo mantiene ${esc(NAME)}.`);
  const folder = path.split('/').slice(0, -1).join(' / ');
  return `<div class="crumbs">${esc(folder || 'Bóveda')}</div>
    <input id="ed-title" class="title title-in" value="${esc(f.name)}" placeholder="Sin título" spellcheck="false" autocomplete="off">
    <div class="ed-bar"><span id="ed-status" class="faint">Guardado</span>
      <span class="faint ed-tips"><kbd>/</kbd> bloques · <kbd>[[</kbd> enlazar · <kbd>Ctrl B</kbd> <kbd>Ctrl I</kbd> · <kbd>Esc</kbd> terminar</span>
      <a id="ed-view" class="act-pri" href="${noteHref(path)}">Listo</a></div>
    <textarea id="ed" class="ed" spellcheck="true" lang="es" placeholder="Escriba, o pulse / para insertar un bloque…">${esc(f.content)}</textarea>`;
}

function edStatus(text, bad = false, extra = '') {
  const s = $('#ed-status');
  if (s) { s.className = bad ? 'late' : 'faint'; s.innerHTML = esc(text) + extra; }
}

function edGrow() {
  const ta = $('#ed'), main = $('#main');
  if (!ta) return;
  const keep = main.scrollTop;
  ta.style.height = 'auto';
  ta.style.height = (ta.scrollHeight + 2) + 'px';
  main.scrollTop = keep;
}

function setupEditor(path) {
  const f = S.byPath[path], ta = $('#ed'), title = $('#ed-title');
  if (!f || !ta) return;
  editing = { path, mtime: f.mtime, timer: 0, dirty: false, saving: null };
  edGrow();
  ta.addEventListener('input', () => {
    edGrow();
    editing.dirty = true;
    edStatus('Sin guardar…');
    clearTimeout(editing.timer);
    editing.timer = setTimeout(() => saveNow(), 700);
    updatePop();
  });
  ta.addEventListener('keydown', edKey);
  ta.addEventListener('click', updatePop);
  ta.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ta) hidePop(); }, 150));
  title.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); ta.focus(); }
    if (e.key === 'Escape') { title.value = editing.path.split('/').pop().replace(/\.md$/, ''); ta.focus(); }
  });
  title.addEventListener('change', () => renameNote(title.value));
  if (sessionStorage.getItem('hud.newnote') === path) {
    sessionStorage.removeItem('hud.newnote');
    ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  }
}

// Saves the editor's text. `value` is read before the page is replaced, so leaving the editor never loses text.
async function saveNow(value = $('#ed')?.value, force = false) {
  const ed = editing;
  if (!ed || value === undefined || (!ed.dirty && !force)) return;
  clearTimeout(ed.timer);
  ed.dirty = false;
  if (ed.saving) await ed.saving;
  edStatus('Guardando…');
  ed.saving = api('/api/note/save', { path: ed.path, content: value, mtime: force ? null : ed.mtime })
    .then(t => { ed.mtime = t; edStatus('Guardado'); })
    .catch(err => {
      ed.dirty = true;
      if (err.message === 'changed') {
        edStatus(`La nota cambió fuera del HUD (Obsidian o ${esc(NAME)}).`, true, ' <button class="lnk" data-act="ed-force">Guardar mi versión</button> · <button class="lnk" data-act="ed-reload">Descartar y recargar</button>');
      } else edStatus(`No se pudo guardar: ${err.message}`, true);
    })
    .finally(() => { ed.saving = null; });
  return ed.saving;
}

async function renameNote(raw) {
  const ed = editing, title = $('#ed-title');
  if (!ed || !title) return;
  const old = ed.path.split('/').pop().replace(/\.md$/, '');
  const name = raw.trim().replace(/\.md$/i, '');
  if (!name || name === old) { title.value = old; return; }
  if (/[\\/:*?"<>|#^[\]]/.test(name)) { edStatus('El título no puede llevar \\ / : * ? " < > | # ^ [ ]', true); title.value = old; return; }
  const back = S.files.filter(o => o.links.has(ed.path)).length;
  if (back) { edStatus(`${back} nota(s) enlazan aquí: cámbiele el nombre en Obsidian para que se actualicen los enlaces.`, true); title.value = old; return; }
  await saveNow();
  const to = ed.path.replace(/[^/]+$/, `${name}.md`);
  try {
    ed.mtime = await api('/api/note/rename', { from: ed.path, to });
    ed.path = to;
    history.replaceState(null, '', editHref(to));
    lastHash = location.hash;
    current = to;
    $('#ed-view').href = noteHref(to);
    edStatus('Renombrada');
  } catch (e) {
    title.value = old;
    edStatus(e.message === 'exists' ? 'Ya existe una nota con ese nombre.' : `No se pudo renombrar: ${e.message}`, true);
  }
}

// Replace text a..b with `text` (keeps Ctrl Z working), caret at a + caret
function edReplace(ta, a, b, text, caret = text.length) {
  ta.focus();
  ta.setSelectionRange(a, b);
  if (!document.execCommand('insertText', false, text)) {
    ta.setRangeText(text, a, b, 'end');
    ta.dispatchEvent(new Event('input'));
  }
  ta.setSelectionRange(a + caret, a + caret);
}

function edKey(e) {
  const ta = e.target;
  if (pop.open && popKey(e)) return;
  const mod = e.ctrlKey || e.metaKey;
  const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(ta.value, true); return; }
  if (mod && (e.key.toLowerCase() === 'b' || e.key.toLowerCase() === 'i')) {
    e.preventDefault();
    const w = e.key.toLowerCase() === 'b' ? '**' : '*';
    const sel = v.slice(s, en);
    edReplace(ta, s, en, w + sel + w, sel ? w.length * 2 + sel.length : w.length);
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); location.hash = noteHref(editing.path); return; }
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  if (e.key === 'Tab') {
    e.preventDefault();
    if (e.shiftKey) {
      const m = v.slice(ls).match(/^(\t| {1,4})/);
      if (m) { edReplace(ta, ls, ls + m[1].length, ''); ta.setSelectionRange(Math.max(ls, s - m[1].length), Math.max(ls, s - m[1].length)); }
    } else if (/^\s*([-*+] |\d+\. )/.test(v.slice(ls))) { edReplace(ta, ls, ls, '\t'); ta.setSelectionRange(s + 1, s + 1); }
    else edReplace(ta, s, en, '\t');
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey && !mod && s === en) {
    const line = v.slice(ls, s);
    const m = line.match(/^(\s*)([-*+] \[.\] |[-*+] |(\d+)\. |> )(.*)$/);
    if (!m) return;
    e.preventDefault();
    if (!m[4].trim()) { edReplace(ta, ls, s, ''); return; }            // empty item: end the list
    let p = m[2];
    if (m[3]) p = `${+m[3] + 1}. `;
    else if (/\[.\]/.test(p)) p = p.replace(/\[.\]/, '[ ]');
    edReplace(ta, s, s, `\n${m[1]}${p}`);
  }
}

// ── Pop-up menu: "/" blocks and "[[" note links ──
const BLOCKS = [
  ['Título 1', '# '], ['Título 2', '## '], ['Título 3', '### '],
  ['Lista', '- '], ['Lista numerada', '1. '], ['Tarea', '- [ ] '], ['Tarea con fecha', () => `- [ ]  📅 ${S.today}`, 6],
  ['Cita', '> '], ['Callout', '> [!note] '], ['Aviso', '> [!warning] '],
  ['Código', '```\n\n```', 4], ['Divisor', '---\n'], ['Tabla', '| Columna | Columna |\n| --- | --- |\n|  |  |', 40],
  ['Enlace a nota', '[['], ['Fecha de hoy', () => S.today], ['Hora', () => new Date().toTimeString().slice(0, 5)],
];
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const pop = { open: false, kind: '', start: 0, items: [], sel: 0 };

function updatePop() {
  const ta = $('#ed');
  if (!ta || ta.selectionStart !== ta.selectionEnd) return hidePop();
  const pos = ta.selectionStart, before = ta.value.slice(0, pos);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  let m, items = [];
  if ((m = before.match(/\[\[([^\]\n|#]*)$/))) {
    const q = fold(m[1]);
    items = S.files.filter(f => fold(f.name).includes(q))
      .sort((a, b) => (fold(b.name).startsWith(q) - fold(a.name).startsWith(q)) || a.name.localeCompare(b.name))
      .slice(0, 8).map(f => ({ label: f.name, sub: f.path.split('/').slice(0, -1).join('/'), name: f.name }));
    Object.assign(pop, { kind: 'link', start: pos - m[1].length });
  } else if ((m = line.match(/(?:^|\s)\/([\p{L}\d ]{0,18})$/u))) {
    const q = fold(m[1]);
    items = BLOCKS.filter(b => fold(b[0]).includes(q)).map(b => ({ label: b[0], block: b }));
    Object.assign(pop, { kind: 'slash', start: pos - m[1].length - 1 });
  }
  if (!items.length) return hidePop();
  pop.items = items; pop.sel = Math.min(pop.sel, items.length - 1); pop.open = true;
  const el = $('#pop');
  el.innerHTML = `<div class="pop-h">${pop.kind === 'link' ? 'Enlazar nota' : 'Bloques'}</div>` + items.map((it, i) =>
    `<div class="pop-i ${i === pop.sel ? 'sel' : ''}" data-i="${i}">${esc(it.label)}${it.sub ? `<span class="faint">${esc(it.sub)}</span>` : ''}</div>`).join('');
  const { x, y } = caretXY(ta);
  el.hidden = false;
  el.style.left = Math.min(x, innerWidth - el.offsetWidth - 12) + 'px';
  el.style.top = (y + el.offsetHeight + 30 > innerHeight ? y - el.offsetHeight - 6 : y + 24) + 'px';
}
function hidePop() { pop.open = false; pop.sel = 0; $('#pop').hidden = true; }
function popKey(e) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    pop.sel = (pop.sel + (e.key === 'ArrowDown' ? 1 : -1) + pop.items.length) % pop.items.length;
    updatePop();
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); popPick(pop.sel); return true; }
  if (e.key === 'Escape') { e.preventDefault(); hidePop(); return true; }
  return false;
}
function popPick(i) {
  const ta = $('#ed'), it = pop.items[i];
  if (!ta || !it) return;
  const end = ta.selectionStart;
  hidePop();
  if (pop.kind === 'link') {
    const close = ta.value.slice(end, end + 2) === ']]';
    edReplace(ta, pop.start, end + (close ? 2 : 0), `${it.name}]]`);
  } else {
    const [, ins, caret] = it.block;
    const text = typeof ins === 'function' ? ins() : ins;
    edReplace(ta, pop.start, end, text, caret ?? text.length);
    if (text === '[[') updatePop();
  }
}
// Caret position on screen, via a hidden copy of the textarea
function caretXY(ta) {
  const cs = getComputedStyle(ta), div = document.createElement('div');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'tabSize'])
    div.style[p] = cs[p];
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', width: ta.clientWidth + 'px', top: 0, left: 0 });
  div.textContent = ta.value.slice(0, ta.selectionStart);
  const mark = document.createElement('span');
  mark.textContent = '​';
  div.appendChild(mark);
  document.body.appendChild(div);
  const r = ta.getBoundingClientRect();
  const out = { x: r.left + mark.offsetLeft, y: r.top + mark.offsetTop - ta.scrollTop };
  div.remove();
  return out;
}

// ── New note ──
const FOLDERS = [
  { v: 'Apuntes', l: 'Apuntes' }, { v: 'Inbox', l: 'Inbox (captura rápida)' },
  { v: 'Projects', l: 'Projects (proyecto nuevo)' }, { v: 'Reference', l: 'Reference' }, { v: '', l: 'Raíz de la bóveda' },
];
function openNew() {
  const last = localStorage.getItem('hud.newfolder') ?? 'Apuntes';
  const m = $('#modal');
  m.innerHTML = `<div class="dlg" role="dialog" aria-label="Nueva nota">
    <div class="dlg-h">Nueva nota</div>
    <input id="nn-title" class="dlg-in" placeholder="Título" autocomplete="off" spellcheck="false">
    <div class="dlg-row"><label for="nn-folder">Carpeta</label>
      <select id="nn-folder">${FOLDERS.map(f => `<option value="${f.v}" ${f.v === last ? 'selected' : ''}>${f.l}</option>`).join('')}</select></div>
    <div class="faint small">Use <code>/</code> en el título para subcarpetas, p. ej. <code>Cálculo/Límites</code>.</div>
    <div id="nn-err" class="late small"></div>
    <div class="dlg-btns"><button data-act="nn-cancel">Cancelar</button><button data-act="nn-ok" class="pri">Crear</button></div>
  </div>`;
  m.hidden = false;
  $('#nn-title').focus();
  $('#nn-title').addEventListener('keydown', e => { if (e.key === 'Enter') createNote(); });
}
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }

async function createNote() {
  const raw = $('#nn-title').value.trim(), folder = $('#nn-folder').value, err = $('#nn-err');
  const parts = raw.split('/').map(s => s.trim()).filter(Boolean);
  if (!parts.length) { err.textContent = 'Escriba un título.'; return; }
  if (parts.some(p => /[\\:*?"<>|#^[\]]/.test(p) || p.startsWith('.'))) { err.textContent = 'El título no puede llevar \\ : * ? " < > | # ^ [ ] ni empezar con punto.'; return; }
  const now = new Date();
  if (folder === 'Inbox') parts[parts.length - 1] = `${S.today} ${pad(now.getHours())}${pad(now.getMinutes())} ${parts.at(-1)}`;
  const path = [folder, ...parts].filter(Boolean).join('/') + '.md';
  if (S.byPath[path]) { err.textContent = 'Ya existe una nota con ese nombre.'; return; }
  let content = '';
  if (folder === 'Projects') {
    const tpl = S.byPath['Templates/Project.md'];
    content = tpl ? tpl.content
      .replace(/<%\s*tp\.date\.now\([^)]*\)\s*%>/g, S.today)
      .replace(/<%\s*tp\.file\.title\s*%>/g, parts.at(-1)) : `---\ntype: project\nstatus: active\nstarted: ${S.today}\n---\n`;
  }
  try {
    await api('/api/note/save', { path, content, create: true });
  } catch (e) { err.textContent = e.message === 'exists' ? 'Ya existe una nota con ese nombre.' : `No se pudo crear: ${e.message}`; return; }
  localStorage.setItem('hud.newfolder', folder);
  closeModal();
  sessionStorage.setItem('hud.newnote', path);
  lastSig = '';
  await load();
  location.hash = editHref(path);
}

async function trashNote(path) {
  const name = path.split('/').pop().replace(/\.md$/, '');
  if (!confirm(`¿Mover «${name}» a la papelera?\n\nVa a la carpeta .trash de la bóveda (la papelera de Obsidian); de ahí se puede recuperar.`)) return;
  try { await api('/api/note/trash', { path }); }
  catch (e) { alert(`No se pudo mover: ${e.message}`); return; }
  lastSig = '';
  location.hash = '#/home';
  load();
}

// ── Chat with the assistant ──────────────────────────────────────
// Each message runs Claude Code or Gemini CLI headless in the vault (server: /api/chat/*). Claude continues the
// thread with --resume; Gemini gets the last messages as context. The transcript is kept in this browser.
const CHAT_KEY = 'hud.chat';
const chat = Object.assign({ sid: null, msgs: [], job: null, offset: 0 }, JSON.parse(localStorage.getItem(CHAT_KEY) || '{}'));
let chatPolling = false;
const chatSave = () => { chat.msgs = chat.msgs.slice(-120); localStorage.setItem(CHAT_KEY, JSON.stringify(chat)); };
const onChat = () => (location.hash || '').startsWith('#/chat');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function toolLabel(name, inp = {}) {
  const base = p => String(p || '').split(/[\\/]/).pop();
  const short = s => { s = String(s || ''); return s.length > 60 ? s.slice(0, 57) + '…' : s; };
  switch (name) {
    case 'Read': return `Leyó ${base(inp.file_path)}`;
    case 'Edit': return `Editó ${base(inp.file_path)}`;
    case 'Write': return `Escribió ${base(inp.file_path)}`;
    case 'Glob': return `Buscó archivos ${short(inp.pattern)}`;
    case 'Grep': return `Buscó «${short(inp.pattern)}»`;
    case 'Bash': case 'PowerShell': return `Ejecutó ${short(inp.command)}`;
    case 'WebSearch': return `Buscó en la web «${short(inp.query)}»`;
    case 'WebFetch': return `Abrió ${short(inp.url)}`;
    default: return name;
  }
}

function chatMsgHtml(m) {
  if (m.role === 'user') {
    return `<div class="msg u"><div class="u-wrap">${attHtml(m.atts)}${m.text ? `<div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div>` : ''}</div></div>`;
  }
  const tools = m.tools?.length ? `<div class="tools">${m.tools.map(t => `<span class="${t.denied ? 'denied' : ''}">↳ ${esc(t.label)}${t.denied ? ' · sin permiso' : ''}</span>`).join('')}</div>` : '';
  const body = m.text ? `<div class="doc">${md(m.text)}</div>` : m.pending ? '<div class="typing"><i></i><i></i><i></i></div>' : '';
  const err = m.error ? `<div class="callout warn"><div class="ct">No se pudo completar</div><span class="muted small">${esc(m.error)}</span></div>` : '';
  const replay = m.text && !m.pending ? `<button class="lnk replay" data-act="say-msg" data-i="${chat.msgs.indexOf(m)}" title="Escuchar">▶ escuchar</button>` : '';
  return `<div class="msg h"><div class="who">❦ ${esc(NAME)} ${replay}</div>${tools}${body}${err}</div>`;
}

function renderChatLog() {
  const log = $('#chat-log'), main = $('#main');
  if (!log) return;
  const atBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 120;
  log.innerHTML = chat.msgs.length ? chat.msgs.map(chatMsgHtml).join('')
    : `<div class="chat-empty">${iconHtml('small-icon')}<p>¿En qué le ayudo${SAL ? `, ${esc(SAL)}` : ""}?</p>
       <div class="sugg">${(S.dash.chat?.suggestions || ['¿Qué tengo pendiente hoy?', 'morning', 'Resume mi semana', 'end of day'])
         .map(s => `<button data-act="chat-sugg">${esc(s)}</button>`).join('')}</div></div>`;
  const busy = !!chat.job;
  const btn = $('#chat-send');
  if (btn) { btn.textContent = busy ? '■' : '↑'; btn.title = busy ? 'Detener' : 'Enviar (Enter)'; btn.classList.toggle('stop', busy); }
  if (atBottom) main.scrollTop = main.scrollHeight;
}

function viewChat() {
  return `<div class="chat">
    <div class="chat-top"><h1 class="title">${esc(NAME)}</h1>
      <button class="lnk" data-act="chat-new" title="Empieza un hilo nuevo">Nueva conversación</button></div>
    ${voiceBar()}
    <div id="chat-log" class="chat-log"></div>
    <div class="chat-dock">
      <div class="chat-in-wrap">
        <div id="att" class="att"></div>
        <div class="chat-row">
          <button class="clip" data-act="chat-attach" title="Adjuntar archivos (también puede arrastrarlos o pegar una imagen)">＋</button>
          <textarea id="chat-in" rows="1" placeholder="Escríbale a ${esc(NAME)}…" spellcheck="true" lang="es"></textarea>
          <button class="mic" data-act="mic" title="Hablar (Ctrl Espacio)">${MIC_SVG}</button>
          <button id="chat-send" data-act="chat-send">↑</button>
        </div>
      </div>
      <div id="speak-st" class="speak-st" hidden></div>
      <input id="file-in" type="file" multiple hidden>
      <div class="faint small chat-note">Enter envía · Ctrl Espacio, hablar · Arrastre o pegue archivos · ${esc(NAME)} lee y edita la bóveda y usa git; lo demás pídalo en ${AI_NAME()}.</div>
    </div>
    <div class="drop-hint">Suelte los archivos para adjuntarlos</div>
  </div>`;
}

// ── Attachments ──
const MAX_UPLOAD = 300 * 1024 * 1024;
let pendingFiles = [];          // { file, kind, url }
const fileKind = (name, type = '') => {
  const ext = (name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  if (type.startsWith('image/') || /^(png|jpe?g|gif|webp|bmp|avif|heic)$/.test(ext)) return 'imagen';
  if (type.startsWith('video/') || /^(mp4|mov|webm|mkv|avi|m4v)$/.test(ext)) return 'video';
  if (type.startsWith('audio/') || /^(mp3|wav|m4a|ogg|flac|opus)$/.test(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  if (/^(docx?|xlsx?|pptx?|odt|ods)$/.test(ext)) return 'documento de Office';
  if (/^(txt|md|csv|json|js|ts|py|java|c|cpp|cs|html|css|ps1|sql|xml|ya?ml|log)$/.test(ext) || type.startsWith('text/')) return 'texto';
  return 'archivo';
};
const fmtSize = n => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const fileIcon = k => ({ imagen: '▣', video: '▶', audio: '♪', pdf: '▤', 'documento de Office': '▤', texto: '≡' }[k] || '◇');
const chatFileUrl = p => `/chat-file?p=${encodeURIComponent(p)}`;

function addFiles(list) {
  for (const f of list) {
    if (f.size > MAX_UPLOAD) { alert(`«${f.name}» pesa ${fmtSize(f.size)}; el máximo es 300 MB.`); continue; }
    const kind = fileKind(f.name, f.type);
    pendingFiles.push({ file: f, kind, url: kind === 'imagen' ? URL.createObjectURL(f) : null });
  }
  renderAtt();
  $('#chat-in')?.focus();
}
function renderAtt(status = '') {
  const box = $('#att');
  if (!box) return;
  box.innerHTML = pendingFiles.map((p, i) => `<div class="att-i" title="${esc(p.file.name)}">
      ${p.url ? `<img src="${p.url}" alt="">` : `<span class="att-ic">${fileIcon(p.kind)}</span>`}
      <span class="att-n">${esc(p.file.name)}<span class="faint">${esc(p.kind)} · ${fmtSize(p.file.size)}</span></span>
      ${status ? '' : `<button data-act="att-rm" data-i="${i}" title="Quitar">×</button>`}
    </div>`).join('') + (status ? `<div class="faint small att-st">${esc(status)}</div>` : '');
}

async function uploadFile(p) {
  const r = await fetch(`/api/chat/upload?name=${encodeURIComponent(p.file.name)}`, { method: 'POST', headers: { 'X-Hollis': '1' }, body: p.file });
  const t = await r.text();
  if (!r.ok) throw new Error(t || `HTTP ${r.status}`);
  const j = JSON.parse(t);
  return { name: p.file.name, path: j.path, kind: p.kind, size: j.size, duration: j.duration, frames: [].concat(j.frames || []).filter(f => f && f.path) };
}

// What Hollis receives about the attachments (the user only sees the previews)
function attachmentBlock(atts) {
  const lines = atts.map(a => {
    let s = `- ${a.kind}: ${a.path} (${fmtSize(a.size)}${a.duration ? `, ${a.duration} s` : ''})`;
    if (a.frames.length) s += `\n  Fotogramas extraídos: ${a.frames.map(f => `${f.path} (${f.t} s)`).join(', ')}`;
    return s;
  });
  return `\n\n[Adjuntos del chat, guardados en la bóveda en una carpeta local que no se sube a git]\n${lines.join('\n')}`;
}

function attHtml(atts) {
  if (!atts?.length) return '';
  return `<div class="msg-att">${atts.map(a => {
    const thumb = a.kind === 'imagen' ? a.path : a.frames?.[0]?.path;
    return thumb
      ? `<a href="${chatFileUrl(a.path)}" target="_blank" rel="noopener" class="th" title="${esc(a.name)}"><img src="${chatFileUrl(thumb)}" alt="" loading="lazy">${a.kind === 'video' ? '<span class="play">▶</span>' : ''}</a>`
      : `<a href="${chatFileUrl(a.path)}" target="_blank" rel="noopener" class="chip"><span>${fileIcon(a.kind)}</span>${esc(a.name)}<span class="faint">${fmtSize(a.size)}</span></a>`;
  }).join('')}</div>`;
}

function setupChat() {
  renderChatLog();
  const ta = $('#chat-in');
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 220) + 'px'; };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!chat.job) chatSend(ta.value); }
  });
  ta.value = sessionStorage.getItem('hud.chatdraft') || '';
  ta.addEventListener('input', () => sessionStorage.setItem('hud.chatdraft', ta.value));
  ta.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
  $('#file-in').addEventListener('change', e => { addFiles([...e.target.files]); e.target.value = ''; });
  renderAtt();
  grow();
  ta.focus();
  $('#main').scrollTop = $('#main').scrollHeight;
}

let chatUploading = false;
async function chatSend(text, { spoken = false } = {}) {
  text = String(text || '').trim();
  if ((!text && !pendingFiles.length) || chat.job || chatUploading) return;
  const ta = $('#chat-in');
  if (!pendingFiles.length && text.length < 60 && voiceCommand(text)) {
    if (ta) { ta.value = ''; ta.style.height = 'auto'; }
    sessionStorage.removeItem('hud.chatdraft');
    return;
  }
  // Upload attachments first; if one fails, nothing is sent and the text stays in the box
  let atts = [];
  if (pendingFiles.length) {
    chatUploading = true;
    try {
      for (let i = 0; i < pendingFiles.length; i++) {
        const p = pendingFiles[i];
        renderAtt(`Subiendo ${i + 1} de ${pendingFiles.length}${p.kind === 'video' ? ' (y sacando fotogramas del video)' : ''}…`);
        atts.push(await uploadFile(p));
      }
    } catch (e) {
      renderAtt();
      alert(`No se pudo subir un archivo: ${e.message}`);
      return;
    } finally { chatUploading = false; }
    pendingFiles.forEach(p => p.url && URL.revokeObjectURL(p.url));
    pendingFiles = [];
    renderAtt();
  }
  if (ta) { ta.value = ''; ta.style.height = 'auto'; }
  sessionStorage.removeItem('hud.chatdraft');
  chat.msgs.push({ role: 'user', text, atts, spoken });
  stopSpeaking();
  const cur = { role: 'hollis', text: '', tools: [], pending: true, speak: voice.mode === 'always' || (voice.mode === 'voice' && spoken) };
  chat.msgs.push(cur);
  chatSave(); renderChatLog();
  $('#main').scrollTop = $('#main').scrollHeight;
  const message = (text || 'Revisa los archivos adjuntos.') + (atts.length ? attachmentBlock(atts) : '');
  try {
    // Gemini has no session to resume: it gets the last turns of this conversation as context
    const history = AI === 'gemini' ? chat.msgs.slice(0, -2).filter(m => m.text && !m.error).slice(-8)
      .map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text.slice(0, 1500) })) : [];
    chat.job = await api('/api/chat/send', { message, session: chat.sid, history });
    chat.offset = 0;
  } catch (e) {
    cur.pending = false;
    cur.error = e.message === 'busy' ? `${NAME} todavía está respondiendo otro mensaje.` : e.message;
  }
  chatSave(); renderChatLog();
  chatPoll();
}

function chatApply(cur, j) {
  if (j.session_id) chat.sid = j.session_id;
  if (j.type === 'stream_event') {
    const ev = j.event || {};
    if (ev.type === 'message_start' && cur.text && !cur.text.endsWith('\n\n')) cur.text += '\n\n';
    if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') cur.text += ev.delta.text;
  } else if (j.type === 'assistant') {
    for (const c of j.message?.content || []) if (c.type === 'tool_use') cur.tools.push({ id: c.id, label: toolLabel(c.name, c.input) });
  } else if (j.type === 'user') {
    for (const c of j.message?.content || []) {
      if (c.type === 'tool_result' && c.is_error && /permission|denied|not allowed|requires approval/i.test(JSON.stringify(c.content))) {
        const t = cur.tools.find(x => x.id === c.tool_use_id);
        if (t) t.denied = true;
      }
    }
  } else if (j.type === 'result' || 'total_cost_usd' in j) {
    cur.pending = false;
    if (!cur.text.trim() && j.result) cur.text = j.result;
    if (j.is_error) cur.error = j.result || j.subtype || 'error';
  }
}

async function chatPoll() {
  if (chatPolling || !chat.job) return;
  chatPolling = true;
  try {
    while (chat.job) {
      const cur = chat.msgs.findLast(m => m.role === 'hollis');
      let r;
      try { r = JSON.parse(await api('/api/chat/poll', { id: chat.job, offset: chat.offset })); }
      catch (e) {
        if (cur) { cur.pending = false; cur.error = /unknown chat/.test(e.message) ? 'Se perdió la respuesta (el HUD se reinició).' : e.message; }
        chat.job = null; break;
      }
      for (const line of [].concat(r.lines || [])) {
        try { if (cur) chatApply(cur, JSON.parse(line)); } catch { }
      }
      chat.offset = r.offset;
      if (cur) speakFeed(cur, r.done);
      if (r.done) {
        chat.job = null;
        if (cur) {
          if (cur.pending && r.exit !== 0) cur.error = (r.err || '').trim() || `${AI_NAME()} terminó con código ${r.exit}.`;
          cur.pending = false;
        }
        lastSig = ''; load();      // Hollis may have changed notes
      }
      chatSave();
      if (onChat()) renderChatLog();
      if (chat.job) await sleep(350);
    }
  } finally { chatPolling = false; if (onChat()) renderChatLog(); }
}

async function chatStop() {
  if (!chat.job) return;
  try { await api('/api/chat/stop', { id: chat.job }); } catch { }
}

// ── Voice ─────────────────────────────────────────────────
// Dictation: MediaRecorder → /api/voice/stt (whisper.cpp, local). Replies: /api/voice/tts (edge-tts) → <audio>.
const VOICES = [
  ['es-MX-JorgeNeural', 'Jorge (México)'], ['es-ES-AlvaroNeural', 'Álvaro (España)'], ['es-US-AlonsoNeural', 'Alonso (EE. UU.)'],
  ['es-MX-DaliaNeural', 'Dalia (México)'], ['es-ES-ElviraNeural', 'Elvira (España)'],
];
const VOICE_EN = 'en-GB-RyanNeural';   // English replies: a British voice
// ElevenLabs premade voices (all speak Spanish with the multilingual models). "Otra…" takes any voice ID.
const ELEVEN_VOICES = [
  ['JBFqnCBsd6RMkjVDRZzb', 'George (británico, cálido)'], ['onwK4e9ZLuTAKqWW03F9', 'Daniel (británico, formal)'],
  ['nPczCjzI2devNBz1zQrb', 'Brian (grave)'],
];
const ELEVEN_MODELS = [['eleven_flash_v2_5', 'Flash (rápido, gasta la mitad)'], ['eleven_multilingual_v2', 'Multilingual v2 (mejor calidad)']];
// Text only by default; voice replies only after the user turns them on (selector or "responde con voz")
const voice = Object.assign({ mode: 'never', lang: 'es', autoSend: true, es: 'es-MX-JorgeNeural', rate: '+0%',
  engine: 'edge', eleven: 'JBFqnCBsd6RMkjVDRZzb', elevenModel: 'eleven_flash_v2_5' },
  JSON.parse(localStorage.getItem('hud.voice2') || '{}'));
const voiceSave = () => localStorage.setItem('hud.voice2', JSON.stringify(voice));
const MIC_SVG = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

// Recording
const rec = { mr: null, stream: null, chunks: [], t0: 0, timer: 0, target: 'chat', state: 'idle', cancel: false };
function micUi() {
  document.querySelectorAll('.mic').forEach(b => {
    b.classList.toggle('on', rec.state === 'rec');
    b.classList.toggle('busy', rec.state === 'stt');
    b.title = rec.state === 'rec' ? 'Terminar y enviar (Ctrl Espacio) · Esc cancela' : rec.state === 'stt' ? 'Transcribiendo…' : 'Hablar (Ctrl Espacio)';
  });
  const s = Math.floor((Date.now() - rec.t0) / 1000);
  const msg = rec.state === 'rec' ? `Escuchando… ${Math.floor(s / 60)}:${pad(s % 60)} · clic en el micrófono para terminar, Esc cancela`
    : rec.state === 'stt' ? 'Transcribiendo…' : null;
  for (const id of ['#chat-in', '#ask-in']) {
    const el = $(id);
    if (!el) continue;
    el.dataset.ph ??= el.placeholder;
    el.placeholder = msg || el.dataset.ph;
  }
}
async function micStart(target) {
  if (rec.state !== 'idle') return;
  stopSpeaking();
  try {
    rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    alert('No pude usar el micrófono. Revise el permiso del navegador para localhost (icono a la izquierda de la dirección).');
    return;
  }
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/ogg'].find(t => window.MediaRecorder?.isTypeSupported(t)) || '';
  rec.mr = new MediaRecorder(rec.stream, type ? { mimeType: type } : undefined);
  rec.chunks = []; rec.cancel = false; rec.target = target;
  rec.mr.ondataavailable = e => { if (e.data.size) rec.chunks.push(e.data); };
  rec.mr.onstop = micDone;
  rec.mr.start();
  rec.t0 = Date.now(); rec.state = 'rec';
  rec.timer = setInterval(() => { micUi(); if (Date.now() - rec.t0 > 120000) micStop(); }, 500);
  micUi();
}
function micStop(cancel = false) {
  if (rec.state !== 'rec') return;
  rec.cancel = cancel;
  clearInterval(rec.timer);
  rec.state = cancel ? 'idle' : 'stt';
  rec.mr.stop();
  rec.stream.getTracks().forEach(t => t.stop());
  micUi();
}
async function micDone() {
  if (rec.cancel) { rec.state = 'idle'; micUi(); return; }
  const blob = new Blob(rec.chunks, { type: rec.mr.mimeType || 'audio/webm' });
  let text = '';
  try {
    const r = await fetch(`/api/voice/stt?lang=${voice.lang}`, { method: 'POST', headers: { 'X-Hollis': '1' }, body: blob });
    text = (await r.text()).trim();
    if (!r.ok) throw new Error(text);
  } catch (e) {
    rec.state = 'idle'; micUi();
    alert(/not installed/.test(e.message) ? 'La voz no está instalada en esta PC: corra Scripts/setup-voice.ps1.' : `No se pudo transcribir: ${e.message}`);
    return;
  }
  rec.state = 'idle'; micUi();
  if (!text) { const el = $('#chat-in') || $('#ask-in'); if (el) { el.placeholder = 'No le escuché nada; intente de nuevo.'; setTimeout(micUi, 2500); } return; }
  if (!onChat()) { location.hash = '#/chat'; route(); }
  const ta = $('#chat-in');
  if (voice.autoSend && !chat.job) chatSend(((ta?.value.trim() ? ta.value.trim() + ' ' : '') + text), { spoken: true });
  else if (ta) { ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + text; ta.dispatchEvent(new Event('input')); ta.focus(); }
}
const micToggle = target => rec.state === 'rec' ? micStop() : micStart(target);

// Speaking
const say = { q: [], playing: false, audio: new Audio(), gen: 0, done: null };
function speakable(s) {
  return String(s || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/^\s*\|.*\|?\s*$/gm, ' ')
    .replace(/^>\s*\[![^\]]+\][+-]?\s*/gm, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '').replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+\[.\]\s+/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*|__|~~|\*/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\p{Extended_Pictographic}←-⇿─-➿⬀-⯿]/gu, '')
    .replace(new RegExp(`—\\s*${reEsc(NAME)}\\s*$`, 'i'), '')
    .replace(/\s*\n+\s*/g, '. ').replace(/([.!?:;,])\s*\./g, '$1').replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ').trim();
}
const isEnglish = t => (t.match(/\b(the|and|of|to|is|you|that|it|for|with|your|this|are)\b/gi) || []).length >
  (t.match(/\b(el|la|de|que|y|en|los|las|por|para|con|una?|es|su|lo|se|del)\b/gi) || []).length;
function chunkify(t) {
  const parts = t.match(/[^.!?…]+[.!?…]+["»”)]*\s*|[^.!?…]+$/g) || [t];
  const out = [];
  for (const p of parts.map(x => x.trim()).filter(Boolean)) {
    // first sentence alone (starts talking sooner), then ~220-char chunks
    if (out.length > 1 && out.at(-1).length + p.length < 220) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out;
}
async function ttsUrl(text) {
  const en = isEnglish(text);
  const body = voice.engine === 'eleven'
    ? { engine: 'eleven', text, voice: voice.eleven, model: voice.elevenModel, lang: en ? 'en' : 'es' }
    : { engine: 'edge', text, voice: en ? VOICE_EN : voice.es, rate: voice.rate };
  const r = await fetch('/api/voice/tts', {
    method: 'POST', headers: { 'X-Hollis': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(await r.text());
  return URL.createObjectURL(await r.blob());
}
function sayPush(markdown) {
  const t = speakable(markdown);
  if (!t || !/[\p{L}\d]/u.test(t)) return;
  for (const part of chunkify(t)) say.q.push({ text: part, url: null });
  sayPump();
}
async function sayPump() {
  if (say.playing) return;
  const item = say.q.shift();
  if (!item) { speakUi(); return; }
  say.playing = true; speakUi();
  const gen = say.gen;
  item.url ??= ttsUrl(item.text);
  if (say.q[0]) say.q[0].url ??= ttsUrl(say.q[0].text);   // fetch the next chunk while this one plays
  try {
    const url = await item.url;
    if (gen !== say.gen) return;
    say.audio.src = url;
    await new Promise(res => { say.done = res; say.audio.onended = res; say.audio.onerror = res; say.audio.play().catch(res); });
    URL.revokeObjectURL(url);
  } catch (e) {
    console.warn('tts', e);
    if (gen === say.gen) { say.q = []; const st = $('#speak-st'); if (st) { st.hidden = false; st.innerHTML = `<span class="late">No pude hablar: ${esc(e.message)}</span>`; } }
  } finally {
    if (gen === say.gen) { say.playing = false; sayPump(); }
  }
}
function stopSpeaking() {
  say.gen++;
  say.q = [];
  say.audio.pause();
  say.done?.();
  say.playing = false;
  speakUi();
}
function speakUi() {
  const st = $('#speak-st');
  if (!st) return;
  const on = say.playing || say.q.length > 0;
  if (on) st.innerHTML = `<span class="wave"><i></i><i></i><i></i></span> ${esc(NAME)} está hablando · <button class="lnk" data-act="say-stop">Callar</button>`;
  st.hidden = !on;
}
// Feed a reply to the speaker as it streams in: whole sentences only, never inside a code block
function speakFeed(cur, final) {
  if (!cur.speak) return;
  const from = cur.spokenTo || 0;
  let to = cur.text.length;
  if (!final) {
    const rest = cur.text.slice(from);
    let cut = -1;
    for (const m of rest.matchAll(/[.!?…:](\s|$)|\n/g)) cut = m.index + m[0].length;
    if (cut < 0) return;
    to = from + cut;
    const fences = (cur.text.slice(0, to).match(/```/g) || []).length;
    if (fences % 2) to = cur.text.lastIndexOf('```', to);
    if (to <= from) return;
  }
  cur.spokenTo = to;
  sayPush(cur.text.slice(from, to));
}

function voiceBar() {
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const eleven = voice.engine === 'eleven';
  const elevenList = ELEVEN_VOICES.some(([v]) => v === voice.eleven) ? ELEVEN_VOICES : [...ELEVEN_VOICES, [voice.eleven, `Mi voz (${voice.eleven.slice(0, 6)}…)`]];
  const noKey = eleven && !S.voiceInfo.eleven;
  return `<div class="vset">
    <select id="v-mode" title="Cómo contesta ${esc(NAME)}">${opt([['never', 'Respuestas: solo texto'], ['voice', 'Respuestas: en voz si le hablo'], ['always', 'Respuestas: siempre en voz']], voice.mode)}</select>
    ${voice.mode === 'never' ? '' : `
    <select id="v-engine" title="Motor de voz">${opt([['edge', 'Microsoft (gratis)'], ['eleven', 'ElevenLabs']], voice.engine)}</select>
    ${eleven
      ? `<select id="v-eleven" title="Voz de ElevenLabs">${opt(elevenList, voice.eleven)}<option value="__other">Otra (ID de su biblioteca)…</option></select>
         <select id="v-emodel" title="Modelo de ElevenLabs">${opt(ELEVEN_MODELS, voice.elevenModel)}</select>`
      : `<select id="v-voice" title="Voz en español (en inglés usa Ryan, británico)">${opt(VOICES, voice.es)}</select>
         <select id="v-rate" title="Velocidad">${opt(['-10%', '+0%', '+10%', '+20%'].map(r => [r, r === '+0%' ? 'normal' : r]), voice.rate)}</select>`}`}
    <button id="v-lang" class="lnk" title="Idioma del dictado (clic para cambiar)">dictado: ${voice.lang}</button>
    ${noKey ? '<span class="late" title="Guárdela en %LOCALAPPDATA%\\Hollis\\voice\\elevenlabs.key">Falta la clave de ElevenLabs</span>' : ''}
  </div>`;
}
function refreshVoiceBar() { const b = $('.vset'); if (b) b.outerHTML = voiceBar(); }

// "responde con voz" / "solo texto" in the chat switch the mode right here, without asking Claude
function voiceCommand(text) {
  const t = fold(text).replace(/[¿?¡!.,]/g, '').trim();
  let mode = null;
  if (/^(responde|contesta|hablame|habla)(me)? (con|en) voz|^(activa|pon) la voz|^modo voz$/.test(t)) mode = 'always';
  else if (/^(solo|responde con|contesta con|vuelve a) texto|^(ya no|no) (me )?hables|^(deja de hablar|callate|quita la voz|desactiva la voz)$/.test(t)) mode = 'never';
  if (!mode) return false;
  voice.mode = mode; voiceSave();
  const reply = mode === 'always' ? `${hi('Hecho')}. A partir de ahora le contesto en voz, hasta que me diga «solo texto».`
    : `${hi('Entendido')}. Vuelvo a responder solo con texto.`;
  chat.msgs.push({ role: 'user', text }, { role: 'hollis', text: reply, tools: [] });
  chatSave(); renderChatLog(); refreshVoiceBar();
  if (mode === 'always') { stopSpeaking(); sayPush(reply); } else stopSpeaking();
  return true;
}

// ── Sphere ────────────────────────────────────────────────
function startSphere() {
  const token = ++anim;
  const wrap = $('#sw'), canvas = $('#sphere');
  if (!wrap || !canvas) return;
  const files = S.files, N = files.length;
  const idx = new Map(files.map((f, i) => [f.path, i]));
  const deg = new Array(N).fill(0), links = [], seen = new Set();
  files.forEach((f, i) => f.links.forEach(p => {
    const j = idx.get(p);
    const k = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (j === undefined || seen.has(k)) return;
    seen.add(k); links.push([i, j]); deg[i]++; deg[j]++;
  }));
  const group = f => { const p = f.path.split('/'); return p.length === 1 ? 'Raíz' : p[0]; };
  const TONES = ['#8f8b83', '#7f8c80', '#9a8d84', '#868c97', '#a39b8a', '#8a8592', '#7d8a8c', '#a0928f'];
  const groups = [...new Set(files.map(group))];
  const color = new Map(groups.map((g, i) => [g, TONES[i % TONES.length]]));
  $('#legend').innerHTML = groups.map(g => `<span><i style="background:${color.get(g)}"></i>${esc(g)} <span class="faint">${files.filter(f => group(f) === g).length}</span></span>`).join('');

  const GA = Math.PI * (3 - Math.sqrt(5));
  const pts = files.map((_, i) => { const y = N === 1 ? 0 : 1 - (i / (N - 1)) * 2; const r = Math.sqrt(1 - y * y); return [Math.cos(GA * i) * r, y, Math.sin(GA * i) * r]; });
  const ctx = canvas.getContext('2d');
  const H = 520;
  let W = 600;
  const resize = () => {
    W = wrap.clientWidth || 600;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(wrap);
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  let rotY = 0, rotX = -0.3, dragging = false, moved = false, lx = 0, ly = 0, hover = -1, mx = -1, my = -1;
  const proj = new Array(N);
  const project = ([x, y, z]) => {
    let c = Math.cos(rotY), s = Math.sin(rotY);
    [x, z] = [x * c - z * s, x * s + z * c];
    c = Math.cos(rotX); s = Math.sin(rotX);
    [y, z] = [y * c - z * s, y * s + z * c];
    const R = Math.min(W, H) * 0.40, k = 3 / (3 + z);
    return { x: W / 2 + x * R * k, y: H / 2 + y * R * k, z, k, front: (1 - z) / 2 };
  };
  const rad = i => (2.5 + Math.sqrt(deg[i]) * 1.4) * proj[i].k;
  const ring = fn => { ctx.beginPath(); for (let a = 0; a <= 72; a++) { const p = project(fn(a / 72 * Math.PI * 2)); a ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); } ctx.stroke(); };
  const draw = () => {
    const muted = css('--muted'), text = css('--text'), faint = css('--faint');
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = faint; ctx.globalAlpha = 0.18; ctx.lineWidth = 1;
    ring(t => [Math.cos(t), 0, Math.sin(t)]);
    ring(t => [0, Math.sin(t), Math.cos(t)]);
    for (let i = 0; i < N; i++) proj[i] = project(pts[i]);
    for (const [i, j] of links) {
      const a = proj[i], b = proj[j], hot = hover === i || hover === j;
      ctx.strokeStyle = hot ? text : muted;
      ctx.globalAlpha = hot ? 0.7 : 0.05 + 0.18 * (a.front + b.front) / 2;
      ctx.lineWidth = hot ? 1.3 : 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const order = [...proj.keys()].sort((a, b) => proj[b].z - proj[a].z);
    for (const i of order) {
      const p = proj[i];
      ctx.globalAlpha = 0.2 + 0.8 * p.front;
      ctx.fillStyle = i === hover ? text : color.get(group(files[i]));
      ctx.beginPath(); ctx.arc(p.x, p.y, rad(i), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (hover >= 0) {
      const f = files[hover], p = proj[hover];
      ctx.font = '13px "Segoe UI", system-ui, sans-serif';
      const label = `${f.name}  ·  ${deg[hover]} enlaces`;
      const tw = ctx.measureText(label).width + 18;
      const bx = Math.min(Math.max(p.x + 12, 6), W - tw - 6), by = Math.max(p.y - 34, 8);
      ctx.fillStyle = css('--bg'); ctx.strokeStyle = css('--line');
      ctx.beginPath(); ctx.roundRect(bx, by, tw, 26, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = text; ctx.fillText(label, bx + 9, by + 17);
    }
  };
  const pick = () => {
    let best = -1, bd = 1e9;
    for (let i = 0; i < N; i++) {
      const p = proj[i];
      if (!p || p.front < 0.35) continue;
      const r = rad(i) + 5, d = (p.x - mx) ** 2 + (p.y - my) ** 2;
      if (d < r * r && d < bd) { bd = d; best = i; }
    }
    return best;
  };
  canvas.onpointerdown = e => { dragging = true; moved = false; lx = e.offsetX; ly = e.offsetY; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; };
  canvas.onpointermove = e => {
    mx = e.offsetX; my = e.offsetY;
    if (dragging) {
      const dx = mx - lx, dy = my - ly;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      rotY += dx * 0.008; rotX = Math.max(-1.4, Math.min(1.4, rotX + dy * 0.008));
      lx = mx; ly = my;
    } else hover = pick();
    canvas.style.cursor = dragging ? 'grabbing' : hover >= 0 ? 'pointer' : 'grab';
  };
  canvas.onpointerup = e => {
    dragging = false;
    if (!moved) { mx = e.offsetX; my = e.offsetY; const i = pick(); if (i >= 0) location.hash = noteHref(files[i].path); }
  };
  canvas.onpointerleave = () => { hover = -1; };
  const loop = () => {
    if (token !== anim || !canvas.isConnected) { ro.disconnect(); return; }
    if (!dragging && hover < 0) rotY += 0.0018;
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

// ── Sidebar ───────────────────────────────────────────────
function buildTree(files) {
  const root = { dirs: {}, files: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root;
    for (const p of parts.slice(0, -1)) node = node.dirs[p] ??= { dirs: {}, files: [] };
    node.files.push(f);
  }
  return root;
}
function treeHtml(node, prefix, depth) {
  let h = '';
  for (const f of node.files) {
    h += `<a class="ti ${current === f.path ? 'active' : ''}" href="${noteHref(f.path)}" style="padding-left:${26 + depth * 14}px">${esc(f.name)}</a>`;
  }
  for (const name of Object.keys(node.dirs).sort()) {
    const key = prefix + name, open = openFolders.has(key);
    h += `<div class="ti dir" data-folder="${esc(key)}" style="padding-left:${10 + depth * 14}px"><span class="chev ${open ? 'open' : ''}">›</span>${esc(name)}</div>`;
    if (open) h += treeHtml(node.dirs[name], key + '/', depth + 1);
  }
  return h;
}
function renderTree() {
  if (!S) return;
  const q = $('#q').value.trim().toLowerCase();
  if (!q) { $('#tree').innerHTML = treeHtml(buildTree(S.files), '', 0); return; }
  const byName = S.files.filter(f => f.name.toLowerCase().includes(q));
  const byText = S.files.filter(f => !byName.includes(f) && f.content.toLowerCase().includes(q));
  const item = (f, hit) => `<a class="ti ${current === f.path ? 'active' : ''}" href="${noteHref(f.path)}">${esc(f.name)}${hit ? '<span class="hit">texto</span>' : ''}</a>`;
  $('#tree').innerHTML = [...byName.map(f => item(f, false)), ...byText.map(f => item(f, true))].join('') || '<div class="ti faint">Sin resultados</div>';
}

// ── Router ────────────────────────────────────────────────
function route() {
  if (!S) return;
  const hash = location.hash || '#/home';
  const [view, ...rest] = hash.slice(2).split('/');
  const isDoc = view === 'note' || view === 'edit';
  const target = isDoc ? decodeURIComponent(rest.join('/')) : null;
  if (editing) {
    if (view === 'edit' && target === editing.path) return;      // still in the same editor
    const p = saveNow($('#ed')?.value);                            // leaving: save first, then refresh
    editing = null; hidePop();
    Promise.resolve(p).then(() => { lastSig = ''; load(); });
  }
  current = target;
  // sidebar labels from dashboard.json
  $('#brand-name').textContent = NAME; $('#brand-av').textContent = NAME.charAt(0).toUpperCase();
  $('#nav-chat').textContent = `Hablar con ${NAME}`;
  $('#nav-study').hidden = !STUDY; if (STUDY) $('#nav-study-t').textContent = STUDY.title;
  const views = { home: viewHome, chat: viewChat, tasks: viewTasks, acc: viewAcc, projects: viewProjects, study: viewStudy, vault: viewVault };
  const fn = isDoc ? null : (views[view] || viewHome);
  let html;
  try { html = fn ? fn() : view === 'edit' ? viewEdit(current) : viewNote(current); }
  catch (e) { html = head('Algo falló', String(e)); console.error(e); }
  const main = $('#main'), keep = hash === lastHash ? main.scrollTop : 0;
  anim++;
  $('#page').className = fn === viewHome ? 'page dash-page' : 'page';
  $('#page').innerHTML = html;
  tickClock();
  if (view === 'vault') startSphere();
  if (view === 'edit') setupEditor(current);
  if (fn === viewChat) setupChat();
  $('#page').classList.toggle('chat-page', fn === viewChat);
  main.scrollTop = keep;
  lastHash = hash;
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === (view || 'home')));
  renderTree();
  document.title = current ? `${current.split('/').pop().replace(/\.md$/, '')} · ${NAME}` : NAME;
}

async function load() {
  try {
    const r = await fetch('/api/vault', { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const sig = j.files.map(f => f.path + f.mtime).join('|');
    $('#updated').textContent = 'Actualizado ' + new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
    // Re-render only if a note changed or the day turned (keeps scroll, open sections and the sphere)
    if (S && sig === lastSig && S.today === ymd(new Date())) return;
    lastSig = sig;
    const first = !S;
    S = build(j);
    renderMusic();
    if (!first && (editing || onChat())) { renderTree(); return; }   // never re-render the page under the cursor
    route();
  } catch (e) {
    $('#updated').textContent = 'Sin conexión con el servidor';
  }
}

// ── Events ────────────────────────────────────────────────
window.addEventListener('hashchange', route);
$('#q').addEventListener('input', renderTree);
$('#tree').addEventListener('click', e => {
  const d = e.target.closest('.dir');
  if (!d) return;
  const k = d.dataset.folder;
  openFolders.has(k) ? openFolders.delete(k) : openFolders.add(k);
  localStorage.setItem('hud.folders', JSON.stringify([...openFolders]));
  renderTree();
});
$('#refresh').addEventListener('click', () => { lastSig = ''; load(); api('/api/sync/now', {}).then(() => syncNote('GitHub · sincronizando…')).catch(() => { }); });
$('#page').addEventListener('click', async e => {
  const nav = e.target.closest('[data-cal]');
  if (nav) {
    const n = +nav.dataset.cal;
    calOffset = n === 0 ? 0 : calOffset + n;
    $('#cal').innerHTML = calendarInner();
    return;
  }
  const box = e.target.closest('.task[data-tpath] .box');
  if (box) { toggleTask(box.closest('.task')); return; }
  const b = e.target.closest('.hb[data-habit]');
  if (!b || b.disabled) return;
  const on = !b.classList.contains('on');
  b.classList.toggle('on', on); b.textContent = on ? '✓' : ''; b.disabled = true;
  try {
    const r = await fetch(`/api/habit?date=${b.dataset.date}&id=${encodeURIComponent(b.dataset.habit)}&on=${on ? 1 : 0}`, { method: 'POST', headers: { 'X-Hollis': '1' } });
    if (!r.ok) throw new Error(await r.text());
  } catch (err) {
    b.classList.toggle('on', !on); b.textContent = on ? '' : '✓';
    $('#updated').textContent = 'No se pudo guardar el hábito';
    console.error(err);
  }
  b.disabled = false;
  lastSig = ''; load();
});
// Tick / untick a task in its note. Optimistic; the server writes the note and syncs it to GitHub.
async function toggleTask(li) {
  if (li.classList.contains('killed') || li.dataset.busy) return;
  const done = !li.classList.contains('done');
  const box = li.querySelector('.box');
  li.dataset.busy = '1';
  li.classList.toggle('done', done); box.textContent = done ? '✓' : '';
  try {
    await api('/api/task', { path: li.dataset.tpath, raw: li.dataset.traw, line: +li.dataset.tline, done });
    syncNote('Guardado · subiendo a GitHub…');
  } catch (err) {
    li.classList.toggle('done', !done); box.textContent = done ? '' : '✓';
    syncNote(/changed/.test(err.message) ? 'La nota cambió; recargué la lista' : 'No se pudo guardar la tarea');
    console.error(err);
  }
  delete li.dataset.busy;
  lastSig = ''; load();
}

// ── Live sync: poll a cheap signature every few seconds; reload when any note changed ──
let liveSig = '', syncMsg = '', syncMsgUntil = 0;
function syncNote(t) { syncMsg = t; syncMsgUntil = Date.now() + 6000; $('#sync').textContent = t; }
function syncLabel(j) {
  if (Date.now() < syncMsgUntil) return syncMsg;
  const s = j.sync, hm = s?.time ? s.time.slice(11, 16) : '';
  if (j.running) return 'GitHub · sincronizando…';
  if (j.pending) return 'GitHub · cambios por subir';
  if (!s) return '';
  return { ok: `GitHub ✓ ${hm}`, waiting: 'GitHub · esperando a Obsidian Git', busy: 'GitHub · reintentando',
    offline: 'GitHub · sin conexión', conflict: '⚠ GitHub · conflicto', error: '⚠ GitHub · error' }[s.state] || '';
}
async function live() {
  if (document.hidden) return;
  try {
    const j = await (await fetch('/api/sig', { cache: 'no-store' })).json();
    const el = $('#sync');
    el.textContent = syncLabel(j);
    el.title = j.sync ? `${j.sync.state} ${j.sync.time || ''}\n${j.sync.msg || ''}` : '';
    el.classList.toggle('bad', /conflict|error/.test(j.sync?.state || ''));
    if (liveSig && j.sig !== liveSig) load();
    liveSig = j.sig;
  } catch { }
}
setInterval(live, 4000);
document.addEventListener('visibilitychange', live);

setInterval(tickClock, 1000);
$('#stop').addEventListener('click', async () => {
  try { await fetch('/api/stop'); } catch { }
  document.body.innerHTML = '<main style="display:grid;place-items:center;height:100vh;width:100%"><div style="text-align:center;color:var(--muted)"><div style="font:400 28px var(--serif);color:var(--text)">' + hi('Hasta luego') + '.</div><p>El HUD está apagado. Para volver: <code>hud</code></p></div></main>';
});
document.addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  if (e.key === 'Escape' && document.activeElement === $('#q')) { $('#q').value = ''; renderTree(); $('#q').blur(); }
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  if (e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); openNew(); }
  if (mod && e.key === '\\') { e.preventDefault(); toggleSide(); }
  if (mod && e.key.toLowerCase() === 'e' && current && editable(current)) {
    e.preventDefault();
    location.hash = editing ? noteHref(editing.path) : editHref(current);
  }
});

// Actions anywhere on the page
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a) { if (e.target.id === 'modal') closeModal(); return; }
  const act = a.dataset.act;
  if (act === 'trash' && current) trashNote(current);
  if (act === 'chat-send') { chat.job ? chatStop() : chatSend($('#chat-in')?.value); }
  if (act === 'chat-sugg') chatSend(a.textContent);
  if (act === 'chat-attach') $('#file-in')?.click();
  if (act === 'mic') micToggle(onChat() ? 'chat' : 'ask');
  if (act === 'say-stop') stopSpeaking();
  if (act === 'say-msg') { stopSpeaking(); const m = chat.msgs[+a.dataset.i]; if (m) sayPush(m.text); }
  if (a.id === 'v-lang') {
    voice.lang = { es: 'en', en: 'auto', auto: 'es' }[voice.lang] || 'es'; voiceSave();
    a.textContent = `dictado: ${voice.lang}`;
  }
  if (act === 'att-rm') {
    const [p] = pendingFiles.splice(+a.dataset.i, 1);
    if (p?.url) URL.revokeObjectURL(p.url);
    renderAtt();
  }
  if (act === 'chat-new' && !chat.job && confirm('¿Empezar una conversación nueva? Esta se borra de la pantalla.')) {
    chat.sid = null; chat.msgs = []; chatSave(); renderChatLog(); $('#chat-in')?.focus();
  }
  if (act === 'nn-ok') createNote();
  if (act === 'nn-cancel') closeModal();
  if (act === 'ed-force') saveNow($('#ed')?.value, true);
  if (act === 'ed-reload') { editing = null; lastSig = ''; load(); }
  if (act === 'music-toggle') {
    const box = $('#music');
    box.classList.toggle('closed');
    localStorage.setItem('hud.music', box.classList.contains('closed') ? 'closed' : 'open');
  }
  if (act === 'music-clear' && confirm('¿Quitar el reproductor y poner otro enlace?')) {
    api('/api/config/music', { url: '' }).then(() => { lastSig = ''; load(); });
  }
});
$('#pop').addEventListener('mousedown', e => {
  const i = e.target.closest('.pop-i');
  if (i) { e.preventDefault(); popPick(+i.dataset.i); }
});
$('#page').addEventListener('dblclick', e => {
  if (e.target.closest('article.doc') && current && editable(current) && !editing && !e.target.closest('a')) location.hash = editHref(current);
});
$('#new').addEventListener('click', openNew);
$('#page').addEventListener('change', e => {
  const id = e.target.id, v = e.target.value;
  if (id === 'v-mode') { voice.mode = v; if (v === 'never') stopSpeaking(); }
  else if (id === 'v-engine') voice.engine = v;
  else if (id === 'v-voice') voice.es = v;
  else if (id === 'v-rate') voice.rate = v;
  else if (id === 'v-emodel') voice.elevenModel = v;
  else if (id === 'v-eleven') {
    if (v === '__other') {
      const vid = (prompt('ID de la voz de ElevenLabs (en su biblioteca: la voz → «ID»):') || '').trim();
      if (/^[A-Za-z0-9]{10,40}$/.test(vid)) voice.eleven = vid;
      else if (vid) alert('Ese ID no parece válido.');
    } else voice.eleven = v;
  } else return;
  voiceSave();
  refreshVoiceBar();
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.code === 'Space') { e.preventDefault(); micToggle(onChat() ? 'chat' : 'ask'); return; }
  if (e.key === 'Escape' && rec.state === 'rec') { e.preventDefault(); micStop(true); return; }
  if (e.key === 'Escape' && (say.playing || say.q.length)) stopSpeaking();
});
$('#page').addEventListener('keydown', e => {
  if (e.target.id !== 'ask-in' || e.key !== 'Enter' || e.isComposing) return;
  const text = e.target.value.trim();
  if (!text) return;
  e.preventDefault();
  if (chat.job) { e.target.value = ''; e.target.placeholder = `${NAME} todavía está respondiendo; espere un momento.`; return; }
  location.hash = '#/chat';
  route();
  chatSend(text);
});
chatPoll();   // resume a reply that was in progress when the page was reloaded

// Drag files anywhere onto the chat page to attach them
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragenter', e => { if (!onChat() || !hasFiles(e)) return; dragDepth++; document.body.classList.add('dropping'); });
document.addEventListener('dragleave', () => { if (dragDepth && --dragDepth === 0) document.body.classList.remove('dropping'); });
document.addEventListener('dragover', e => { if (onChat() && hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (!onChat() || !hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; document.body.classList.remove('dropping');
  addFiles([...e.dataTransfer.files]);
});
$('#music').addEventListener('keydown', async e => {
  if (e.target.id !== 'music-in' || e.key !== 'Enter') return;
  const url = e.target.value.trim();
  if (!musicEmbed(url)) { e.target.value = ''; e.target.placeholder = 'Ese enlace no sirve; pruebe otro'; return; }
  try { await api('/api/config/music', { url }); lastSig = ''; load(); }
  catch (err) { e.target.value = ''; e.target.placeholder = `No se pudo guardar: ${err.message}`; }
});
window.addEventListener('beforeunload', () => {
  if (!editing || !editing.dirty || !$('#ed')) return;
  fetch('/api/note/save', { method: 'POST', keepalive: true, headers: { 'X-Hollis': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: editing.path, content: $('#ed').value, mtime: editing.mtime }) });
});

// Sidebar: drag the edge to resize, double-click to reset, Ctrl \ to hide
const SIDE_W = 252;
const setSide = w => { $('#side').style.width = `${w}px`; };
setSide(+localStorage.getItem('hud.side') || SIDE_W);
if (localStorage.getItem('hud.hidden') === '1') document.body.classList.add('side-hidden');
function toggleSide() {
  document.body.classList.toggle('side-hidden');
  localStorage.setItem('hud.hidden', document.body.classList.contains('side-hidden') ? '1' : '0');
}
$('#hide').addEventListener('click', toggleSide);
$('#unhide').addEventListener('click', toggleSide);
$('#grip').addEventListener('pointerdown', e => {
  e.preventDefault();
  const g = e.currentTarget;
  g.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
  let w = $('#side').offsetWidth;
  const move = ev => { w = Math.round(Math.min(480, Math.max(190, ev.clientX))); setSide(w); };
  const up = () => {
    g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
    document.body.classList.remove('resizing');
    localStorage.setItem('hud.side', w);
  };
  g.addEventListener('pointermove', move);
  g.addEventListener('pointerup', up);
});
$('#grip').addEventListener('dblclick', () => { setSide(SIDE_W); localStorage.setItem('hud.side', SIDE_W); });
window.addEventListener('focus', load);
setInterval(load, 60000);
load();
