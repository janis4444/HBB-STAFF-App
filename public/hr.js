/* HR-Bereich: Dienstplan, Mitarbeiter, Schichttausch, HR-Zugänge, Daten */
let me = null, employees = [], shifts = [], hrUsers = [], avail = new Map(), swaps = { pending: [], open: [], done: [] }, pending = [];
let page = 'roster';
let view = new Date(); view.setDate(1);
let rosterMode = matchMedia('(max-width: 760px)').matches ? 'list' : 'table';
const lastArea = {};    // Mitarbeiter-ID -> zuletzt gewählter Bereich

const PAGES = ['roster', 'tickets', 'team', 'info', 'swap', 'access', 'settings', 'data'];
let settings = { locations: [], departments: [] };
let notices = [];
let openShifts = [];    // offene Schichten ohne Mitarbeiter, mit Interessenten
const empById = id => employees.find(e => e.id === id);
const areaIn = (e, id) => e && e.profile.areas.find(a => a.id === id);
const kindName = k => k === 'minijob' ? 'Minijob' : 'Teilzeit';
const avFor = (uid, date) => avail.get(uid + '|' + date);
const byStart = (a, b) => a.start.localeCompare(b.start);
const slug = s => String(s).toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');

function toast(t) {
  const el = $('toast');
  el.textContent = t; el.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; }, 4500);
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

/* Zweimal klicken zum Bestätigen */
function armed(btn, label) {
  if (btn.classList.contains('armed')) return true;
  btn.dataset.label = btn.textContent;
  btn.textContent = label;
  btn.classList.add('armed');
  return false;
}
function disarm(btn) {
  if (btn.dataset.label) btn.textContent = btn.dataset.label;
  btn.classList.remove('armed');
}

/* ===== Laden ===== */
const monthRange = () => {
  const y = view.getFullYear(), m = view.getMonth();
  return [key(y, m, 1), key(y, m, new Date(y, m + 1, 0).getDate())];
};
async function loadEmployees() { employees = await api('GET', '/api/employees'); }
async function loadShifts() {
  const [a, b] = monthRange();
  const [sh, av, pd] = await Promise.all([api('GET', `/api/shifts?from=${a}&to=${b}`), api('GET', `/api/availability?from=${a}&to=${b}`), api('GET', '/api/pending')]);
  shifts = sh;
  pending = pd;
  avail = new Map(av.map(x => [x.userId + '|' + x.date, x]));
}
async function loadHr() { hrUsers = await api('GET', '/api/hr-users'); }
let leaves = { pending: [], decided: [] };
async function loadSwaps() {
  [swaps, leaves, openShifts] = await Promise.all([api('GET', '/api/swaps'), api('GET', '/api/leave'), api('GET', '/api/open-shifts')]);
  const n = swaps.pending.length + leaves.pending.length + employees.filter(e => e.personalReq).length + openShifts.filter(o => o.requests.length).length;
  $('swapBadge').hidden = !n;
  $('swapBadge').textContent = n;
}

/* ===== Seiten ===== */
function showPage(name) {
  if (!PAGES.includes(name)) name = 'roster';
  page = name;
  PAGES.forEach(n => { $('pg' + n[0].toUpperCase() + n.slice(1)).hidden = n !== name; });
  // HR-Zugänge und Daten gehören zu den Einstellungen
  const group = ['settings', 'access', 'data'].includes(name) ? 'settings' : name;
  document.querySelectorAll('.hrnav button').forEach(b => b.setAttribute('aria-current', b.dataset.page === group ? 'page' : 'false'));
  $('hrSub').hidden = group !== 'settings';
  document.querySelectorAll('#hrSub button').forEach(b => b.setAttribute('aria-current', b.dataset.page === name ? 'page' : 'false'));
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  render();
}
function render() {
  if (page === 'roster') renderRoster();
  else if (page === 'tickets') Tickets.load();
  else if (page === 'team') renderTeam();
  else if (page === 'swap') renderSwap();
  else if (page === 'settings') loadSettings().then(renderSettings, e => toast(e.message));
  else if (page === 'info') loadNotices().then(renderNotices, e => toast(e.message));
  else if (page === 'access') renderAccess();
}
document.querySelectorAll('.hrnav button, #hrSub button').forEach(b => { b.onclick = () => showPage(b.dataset.page); });

/* ===== Minijob: was ist im Monat noch frei? ===== */
const hrs = h => `${(Math.floor(h * 2) / 2).toLocaleString('de-DE')} h`;
function quota(e, extra = 0, skipId = null, monthKey = null) {
  const set = e.profile.settings;
  if (e.profile.kind !== 'minijob' || !(set.limit > 0)) return null;
  const pre = monthKey || monthRange()[0].slice(0, 7);
  const used = shifts.filter(s => s.userId === e.id && s.id !== skipId && s.date.startsWith(pre)).reduce((x, s) => x + calc(s, set).sum, 0) + extra;
  const left = set.limit - used;
  const std = calc({ start: set.defStart, end: set.defEnd, brkStart: set.brkStart, brkEnd: set.brkEnd }, set).sum;
  return { used, left, limit: set.limit, hours: Math.max(left, 0) / set.wage, shifts: std > 0 ? Math.floor(Math.max(left, 0) / std) : null, std };
}
const quotaText = q => q.left < 0
  ? `${eur.format(-q.left)} über der Grenze`
  : `noch ${eur.format(q.left)} · ≈ ${hrs(q.hours)}${q.shifts !== null ? ` · ${plural(q.shifts, 'Standardschicht', 'Standardschichten')}` : ''}`;

/* ===== Freigabe ===== */
function renderPubBar() {
  const [a, b] = monthRange(), inMonth = x => (x.date >= a && x.date <= b) || (x.oldDate >= a && x.oldDate <= b);
  const here = pending.filter(inMonth), other = pending.length - here.length;
  const m = MONTHS[view.getMonth()];
  const cnt = k => here.filter(x => x.kind === k).length;
  const parts = [[cnt('new'), 'neu', 'neu'], [cnt('changed'), 'geändert', 'geändert'], [cnt('deleted'), 'gelöscht', 'gelöscht']].filter(x => x[0]).map(x => `${x[0]} ${x[1]}`);
  $('pubBar').className = 'pubbar' + (here.length ? ' open' : '');
  $('pubBar').innerHTML = here.length
    ? `<div><b>${plural(here.length, 'Änderung', 'Änderungen')} im ${m} noch nicht freigegeben</b><span>${parts.join(', ')}. Mitarbeiter sehen bis zur Freigabe den alten Stand.${other ? ` In anderen Monaten: ${other}.` : ''}</span></div>
       <button class="btn primary" id="publish">Dienstplan ${m} freigeben</button>`
    : `<div><b>✓ Dienstplan ${m} ist freigegeben</b><span>Mitarbeiter sehen alles, was hier steht.${other ? ` In anderen Monaten gibt es noch ${plural(other, 'unveröffentlichte Änderung', 'unveröffentlichte Änderungen')}.` : ''}</span></div>`;
  if (here.length) $('publish').onclick = guard(async () => {
    if (!armed($('publish'), `Jetzt für alle sichtbar machen?`)) return;
    const r = await api('POST', '/api/publish', { from: a, to: b });
    await loadShifts();
    renderRoster();
    toast(`${plural(r.published, 'Änderung', 'Änderungen')} freigegeben. Die Mitarbeiter sehen den Dienstplan jetzt.`);
  });
}

/* ===== Dienstplan ===== */
const avMark = av => {
  if (!av) return '';
  const t = availText(av) + (av.note ? ` – ${av.note}` : '');
  const inner = av.status === 'full' ? '✓' : av.status === 'none' ? '✕' : `${av.start}<br>${av.end}`;
  return `<span class="avm" title="${esc(t)}">${inner}${av.note ? '*' : ''}</span>`;
};
function chipFor(e, s) {
  const ab = absOf(s), a = areaIn(e, s.area), c = col(a), av = avFor(e.id, s.date);
  const bad = !ab && !availFits(av, s);
  const title = `${s.draft === 'new' ? 'Entwurf (neu) – ' : s.draft === 'changed' ? 'Entwurf (geändert) – ' : ''}${e.name}: ${ab ? ab.name + (ab.paid ? '' : ' (unbezahlt)') + ', ' : a ? a.name + ', ' : ''}${s.start} bis ${s.end}${s.note ? ' – ' + s.note : ''}${bad ? ' – passt nicht zur Verfügbarkeit' : ''}${s.offered ? (s.swapTo ? ` – ${s.swapToName} möchte übernehmen` : ' – zum Tausch freigegeben') : ''}`;
  const style = ab ? '' : ` style="background:${c.bg};color:${c.fg}"`;
  return `<button class="chip num${ab ? ' abs-' + s.absence : ''}${bad ? ' conflict' : ''}${s.draft ? ' draft' : ''}" data-shift="${s.id}"${style} title="${esc(title)}" aria-label="${esc(title)}">${s.start}<br>${s.end}${ab ? `<em>${ab.short}</em>` : ''}${s.offered ? `<i>${s.swapTo ? '⇄?' : '⇄'}</i>` : ''}</button>`;
}

function renderRoster() {
  const y = view.getFullYear(), m = view.getMonth(), days = new Date(y, m + 1, 0).getDate();
  $('monthTitle').textContent = `${MONTHS[m]} ${y}`;
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === rosterMode));

  const locs = settings.locations.map(l => l.name);
  const lf = $('locFilter'), cur = lf.value;
  lf.innerHTML = '<option value="">Alle Standorte</option>' + locs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  lf.value = locs.includes(cur) ? cur : '';
  lf.hidden = !locs.length;
  $('newShift').disabled = !employees.length;
  renderPubBar();

  const wrap = $('rosterWrap');
  if (!employees.length) {
    wrap.innerHTML = '<div class="none">Noch keine Mitarbeiter angelegt. <button class="linkbtn" id="goTeam">Ersten Mitarbeiter anlegen</button></div>';
    $('goTeam').onclick = () => { showPage('team'); openEmp(null); };
    return;
  }
  const list = visibleEmps();
  const today = isoDate(new Date());
  const meta = [];
  for (let d = 1; d <= days; d++) {
    const wd = new Date(y, m, d).getDay(), k = key(y, m, d);
    meta[d] = { d, k, wd, cls: (wd === 0 || wd === 6 ? 'we' : '') + (k === today ? ' today' : '') };
  }
  wrap.classList.toggle('glass', rosterMode === 'table');
  wrap.innerHTML = rosterMode === 'list' ? rosterList(list, meta, days) : rosterTable(list, meta, days);
}
const visibleOpen = () => {
  const lf = $('locFilter').value, [a, b] = monthRange();
  return openShifts.filter(o => o.date >= a && o.date <= b && (!lf || !o.location || o.location === lf)).sort((x, y) => x.date.localeCompare(y.date) || byStart(x, y));
};
const openTitle = o => `Offene Schicht${o.areaName ? ' ' + o.areaName : ''}${o.location ? ' (' + o.location + ')' : ''}: ${o.start} bis ${o.end} – ${o.requests.length ? plural(o.requests.length, 'Interessent', 'Interessenten') + ': ' + o.requests.map(r => r.name).join(', ') : 'noch niemand gemeldet'}`;
function openChip(o) {
  const c = PALETTE[o.areaColor % PALETTE.length];
  return `<button class="chip num open" data-openshift="${o.id}" style="color:${c.fg}" title="${esc(openTitle(o))}" aria-label="${esc(openTitle(o))}">${o.start}<br>${o.end}<i>${o.requests.length ? '✋ ' + o.requests.length : 'offen'}</i></button>`;
}
const visibleEmps = () => { const lf = $('locFilter').value; return employees.filter(e => !lf || e.profile.location === lf); };

function rosterTable(list, meta, days) {
  const m = view.getMonth();
  const busy = Array(days + 1).fill(0), free = Array(days + 1).fill(0);
  let h = '<table class="roster"><thead><tr><th class="name" scope="col">Mitarbeiter</th>';
  for (let d = 1; d <= days; d++) h += `<th scope="col" class="${meta[d].cls}"><span>${WD[meta[d].wd]}</span>${d}</th>`;
  h += '<th class="sum" scope="col">Monat</th></tr></thead><tbody>';

  // Offene Schichten ganz oben, solange niemand zugeteilt ist
  const opens = visibleOpen();
  h += `<tr class="openrow"><th class="name" scope="row"><b>Offene Schichten</b><small>ohne Mitarbeiter</small></th>`;
  for (let d = 1; d <= days; d++) {
    const k = meta[d].k;
    h += `<td class="${meta[d].cls}">` + opens.filter(o => o.date === k).map(openChip).join('') +
      (k >= isoDate(new Date()) ? `<button class="add" data-addopen="${k}" aria-label="Offene Schicht am ${d}. ${MONTHS[m]} anbieten">+</button>` : '') + '</td>';
  }
  h += `<td class="sum num"><b>${opens.length || '–'}</b><small>${opens.length ? plural(opens.filter(o => o.requests.length).length, 'mit Interessent', 'mit Interessenten') : 'keine offen'}</small></td></tr>`;

  list.forEach(e => {
    const set = e.profile.settings, mine = shifts.filter(s => s.userId === e.id);
    const total = mine.reduce((x, s) => x + calc(s, set).sum, 0);
    const absent = mine.filter(s => s.absence).length;
    const qn = quota(e);
    const qline = qn ? `<span class="qname${qn.left < 0 ? ' over' : qn.left < qn.std ? ' warn' : ''}">${qn.left < 0 ? `${eur.format(-qn.left)} über Grenze` : `noch ${eur.format(qn.left)}${qn.shifts !== null ? ` · ${plural(qn.shifts, 'Schicht', 'Schichten')}` : ''}`}</span>` : '';
    h += `<tr><th class="name" scope="row"><button class="ename" data-emp="${e.id}">${esc(e.name)}</button><small>${kindName(e.profile.kind)}${e.profile.location ? ' · ' + esc(e.profile.location) : ''}</small>${qline}</th>`;
    for (let d = 1; d <= days; d++) {
      const k = meta[d].k, here = mine.filter(s => s.date === k).sort(byStart), av = avFor(e.id, k);
      if (here.some(s => !s.absence)) busy[d]++;
      else if (av && av.status !== 'none') free[d]++;
      h += `<td class="${meta[d].cls}${av ? ' av-' + av.status : ''}">${avMark(av)}` + here.map(s => chipFor(e, s)).join('') +
        `<button class="add" data-add="${e.id}|${k}" aria-label="Schicht für ${esc(e.name)} am ${d}. ${MONTHS[m]} eintragen">+</button></td>`;
    }
    const q = quota(e), pct = q ? total / q.limit * 100 : 0;
    const cls = q && pct > 100 ? ' over' : q && pct >= 85 ? ' warn' : '';
    const sub = (q ? `von ${eur.format(q.limit)}` : plural(mine.length - absent, 'Schicht', 'Schichten')) + (absent ? `, ${absent} abwesend` : '');
    const freeHtml = q ? (q.left < 0
      ? `<span class="qleft over">${eur.format(-q.left)} drüber</span>`
      : `<span class="qleft">noch ${eur.format(q.left)}</span><span class="qsub">≈ ${hrs(q.hours)}${q.shifts !== null ? ` · ${q.shifts} Sch.` : ''}</span>`) : '';
    h += `<td class="sum num${cls}"><b>${eur.format(total)}</b><small>${sub}</small>${freeHtml}${q ? `<span class="qbar"><span style="width:${Math.min(pct, 100)}%"></span></span>` : ''}</td></tr>`;
  });
  if (!list.length) h += `<tr><td colspan="${days + 2}" class="muted" style="text-align:left;padding:16px">An diesem Standort gibt es keine Mitarbeiter.</td></tr>`;
  h += '</tbody><tfoot><tr><th class="name" scope="row">Besetzt</th>';
  for (let d = 1; d <= days; d++) h += `<td class="${meta[d].cls} num">${busy[d] || ''}</td>`;
  h += '<td class="sum"></td></tr><tr><th class="name" scope="row">Noch verfügbar</th>';
  for (let d = 1; d <= days; d++) h += `<td class="${meta[d].cls} num avcount">${free[d] || ''}</td>`;
  return h + '<td class="sum"></td></tr></tfoot></table>';
}

/* Liste nach Tagen, gut fürs Handy */
function rosterList(list, meta, days) {
  if (!list.length) return '<div class="none">An diesem Standort gibt es keine Mitarbeiter.</div>';
  const ids = new Set(list.map(e => e.id)), opens = visibleOpen();
  const quotas = list.map(e => [e, quota(e)]).filter(x => x[1]);
  let h = quotas.length ? `<div class="quotas"><div class="ghead">Minijob: noch frei im ${MONTHS[view.getMonth()]}</div>${quotas.map(([e, q]) =>
    `<div class="qrow${q.left < 0 ? ' over' : q.left < q.std ? ' warn' : ''}"><b>${esc(e.name)}</b><span class="num">${quotaText(q)}</span></div>`).join('')}</div>` : '';
  h += '<div class="daylist">';
  for (let d = 1; d <= days; d++) {
    const { k, wd, cls } = meta[d];
    const here = shifts.filter(s => s.date === k && ids.has(s.userId)).sort(byStart);
    const planned = new Set(here.map(s => s.userId));
    const avs = list.map(e => ({ e, av: avFor(e.id, k) })).filter(x => x.av);
    const free = avs.filter(x => x.av.status !== 'none' && !planned.has(x.e.id));
    const no = avs.filter(x => x.av.status === 'none' && !planned.has(x.e.id));
    h += `<section class="dayblk ${cls}"><div class="dayhd"><b>${WD[wd]}, ${d}. ${MONTHS[view.getMonth()]}</b><span>${k >= isoDate(new Date()) ? `<button class="smallbtn" data-addopen="${k}">+ Offen</button> ` : ''}<button class="smallbtn" data-addday="${k}">+ Schicht</button></span></div>`;
    h += opens.filter(o => o.date === k).map(o => `<button class="srow open" data-openshift="${o.id}">
        <span class="sbar" style="background:${PALETTE[o.areaColor % PALETTE.length].fg}"></span>
        <span class="sname"><b>Offene Schicht</b>${o.areaName ? tag({ name: o.areaName, c: o.areaColor }) : ''} <i class="muted">${o.requests.length ? '✋ ' + o.requests.map(r => esc(r.name)).join(', ') : 'noch niemand gemeldet'}</i></span>
        <span class="stime num">${o.start}–${o.end}</span>
      </button>`).join('');
    h += here.map(s => {
      const e = empById(s.userId), ab = absOf(s), a = areaIn(e, s.area), c = col(a), av = avFor(e.id, k);
      const bad = !ab && !availFits(av, s);
      return `<button class="srow${bad ? ' conflict' : ''}${s.draft ? ' draft' : ''}" data-shift="${s.id}">
        <span class="sbar" style="background:${ab ? 'var(--ink-soft)' : c.fg}"></span>
        <span class="sname"><b>${esc(e.name)}</b>${ab ? absTag(s) : tag(a)}${s.offered ? ` <i class="muted">⇄ ${s.swapTo ? 'Anfrage von ' + esc(s.swapToName) : 'Tausch'}</i>` : ''}${bad ? `<small class="warnmini">${esc(availText(av))}</small>` : ''}</span>
        <span class="stime num">${s.start}–${s.end}${s.draft ? '<small>Entwurf</small>' : ''}</span>
      </button>`;
    }).join('');
    if (!here.length && !opens.some(o => o.date === k)) h += '<p class="avline muted">Noch keine Schicht.</p>';
    if (free.length) h += `<p class="avline ok"><b>Verfügbar:</b> ${free.map(x => `<button class="linkbtn" data-add="${x.e.id}|${k}" title="${esc(x.av.note || '')}">${esc(x.e.name)}${x.av.status === 'part' ? ` (${x.av.start}–${x.av.end})` : ''}${x.av.note ? '*' : ''}</button>`).join(', ')}</p>`;
    if (no.length) h += `<p class="avline no"><b>Nicht verfügbar:</b> ${no.map(x => esc(x.e.name) + (x.av.note ? ` („${esc(x.av.note)}“)` : '')).join(', ')}</p>`;
    h += '</section>';
  }
  return h + '</div>';
}

/* Wer passt an diesem Tag am besten? Verfügbar und noch ohne Schicht zuerst */
function rank(e, date) {
  const av = avFor(e.id, date), has = shifts.some(s => s.userId === e.id && s.date === date);
  if (has) return 3;
  if (!av) return 1;
  return av.status === 'none' ? 4 : av.status === 'full' ? 0 : 0.5;
}
const bestFor = date => visibleEmps().slice().sort((a, b) => rank(a, date) - rank(b, date))[0] || employees[0];

$('rosterWrap').addEventListener('click', e => {
  const sh = e.target.closest('[data-shift]'), add = e.target.closest('[data-add]'), day = e.target.closest('[data-addday]'), en = e.target.closest('.ename');
  const op = e.target.closest('[data-openshift]'), addOp = e.target.closest('[data-addopen]');
  if (op) openOpen(openShifts.find(x => x.id === Number(op.dataset.openshift)));
  else if (addOp) openOpen(null, addOp.dataset.addopen);
  else if (sh) { const s = shifts.find(x => x.id === Number(sh.dataset.shift)); if (s) openShift(s); }
  else if (add) { const [id, date] = add.dataset.add.split('|'); openShift(null, Number(id), date); }
  else if (day) openShift(null, bestFor(day.dataset.addday).id, day.dataset.addday);
  else if (en) openEmp(empById(Number(en.dataset.emp)));
});
document.querySelectorAll('[data-mode]').forEach(b => { b.onclick = () => { rosterMode = b.dataset.mode; renderRoster(); }; });
$('locFilter').onchange = renderRoster;
const moveMonth = guard(async delta => {
  view = delta === 0 ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(view.getFullYear(), view.getMonth() + delta, 1);
  await loadShifts();
  renderRoster();
});
$('prev').onclick = () => moveMonth(-1);
$('next').onclick = () => moveMonth(1);
$('today').onclick = () => moveMonth(0);
$('newShift').onclick = () => {
  const t = new Date(), date = t.getFullYear() === view.getFullYear() && t.getMonth() === view.getMonth() ? isoDate(t) : monthRange()[0];
  if (employees.length) openShift(null, bestFor(date).id, date);
};

/* ===== Schicht-Fenster ===== */
let shEdit = null;

function fillAreas(e, sel) {
  const a = e.profile.areas;
  $('sArea').innerHTML = a.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  $('sArea').value = a.some(t => t.id === sel) ? sel : a[0].id;
}
/* Mitarbeiterliste nach Verfügbarkeit am gewählten Tag gruppiert */
function fillEmps(sel) {
  const date = $('sDate').value;
  const groups = [['Verfügbar', []], ['Keine Angabe', []], ['Hat schon eine Schicht', []], ['Nicht verfügbar', []]];
  employees.forEach(e => {
    const r = rank(e, date), av = avFor(e.id, date);
    const g = r < 1 ? 0 : r === 1 ? 1 : r === 3 ? 2 : 3;
    const q = quota(e, 0, shEdit ? shEdit.id : null, date.slice(0, 7));
    groups[g][1].push(`<option value="${e.id}">${esc(e.name)}${av && av.status === 'part' ? ` (${av.start}–${av.end})` : ''}${q ? (q.left < 0 ? ` · ${eur.format(-q.left)} über Grenze` : ` · noch ${eur.format(q.left)}`) : ''}</option>`);
  });
  $('sEmp').innerHTML = groups.filter(g => g[1].length).map(([l, o]) => `<optgroup label="${l}">${o.join('')}</optgroup>`).join('');
  $('sEmp').value = sel;
}
function setDefaults(e) {
  const s = e.profile.settings, av = avFor(e.id, $('sDate').value);
  $('sStart').value = s.defStart; $('sEnd').value = s.defEnd;
  $('sBrkStart').value = s.brkStart; $('sBrkEnd').value = s.brkEnd;
  // Teilweise verfügbar und die Standardzeit passt nicht: Zeitfenster übernehmen
  if (av && av.status === 'part' && !availFits(av, { start: s.defStart, end: s.defEnd })) {
    $('sStart').value = av.start; $('sEnd').value = av.end;
    const c = calc({ start: av.start, end: av.end, brkStart: s.brkStart, brkEnd: s.brkEnd }, s);
    if (s.brkStart && c.brk === 0) { $('sBrkStart').value = ''; $('sBrkEnd').value = ''; }
  }
}
function showAvail() {
  const e = empById(Number($('sEmp').value)), av = e && avFor(e.id, $('sDate').value), box = $('sAvail');
  box.hidden = !e;
  if (!e) return;
  box.className = 'avinfo full' + (av ? ' av-' + av.status : '');
  box.innerHTML = `<b>${esc(availText(av))}</b>${av && av.note ? `<span>„${esc(av.note)}“</span>` : ''}`;
}
function openShift(shift, empId, date) {
  shEdit = shift;
  const e = empById(shift ? shift.userId : empId) || employees[0];
  $('shTitle').textContent = shift ? 'Schicht ändern' : 'Schicht eintragen';
  if (shift) $('sDate').value = shift.date;
  else {
    const t = new Date();
    $('sDate').value = date || (t.getFullYear() === view.getFullYear() && t.getMonth() === view.getMonth() ? isoDate(t) : monthRange()[0]);
  }
  fillEmps(e.id);
  fillAreas(e, shift ? shift.area : lastArea[e.id]);
  if (shift) {
    $('sStart').value = shift.start; $('sEnd').value = shift.end;
    $('sBrkStart').value = shift.brkStart; $('sBrkEnd').value = shift.brkEnd; $('sNote').value = shift.note;
    $('sAbs').value = shift.absence || '';
  } else {
    setDefaults(e);
    $('sNote').value = '';
    $('sAbs').value = '';
  }
  $('sDelete').hidden = !shift;
  disarm($('sDelete'));
  $('sCancelShift').hidden = !shift;
  if (shift) $('sCancelShift').textContent = shift.absence === 'cancelled' ? 'Absage zurücknehmen' : 'Absagen';
  disarm($('sCancelShift'));
  renderOfferBox();
  $('sMsg').textContent = '';
  $('scrimShift').classList.add('open');
  preview();
  $('sStart').focus();
}
const closeShift = () => $('scrimShift').classList.remove('open');

function formShift() {
  return {
    userId: Number($('sEmp').value), area: $('sArea').value, date: $('sDate').value, absence: $('sAbs').value,
    start: $('sStart').value, end: $('sEnd').value, brkStart: $('sBrkStart').value, brkEnd: $('sBrkEnd').value,
    note: $('sNote').value.trim()
  };
}
function preview() {
  const s = formShift(), e = empById(s.userId), ab = absOf(s);
  const warn = $('pvWarn');
  warn.hidden = true;
  showAvail();
  $('sAbsNote').hidden = !ab;
  if (!e || !s.start || !s.end) { $('pvTotal').textContent = '–'; $('pvSub').textContent = 'Beginn und Ende eintragen.'; return; }
  const c = calc(s, e.profile.settings);
  $('pvTotal').textContent = eur.format(c.sum);
  let sub = `${hm(c.paid)} bezahlt, Grundlohn ${eur.format(c.base)}, Zuschlag ${eur.format(c.bonus)}`;
  if (ab && !ab.paid) sub = `${ab.name}: wird nicht bezahlt.`;
  else if (ab) sub = `${ab.name}: ${sub}`;
  if (!!s.brkStart !== !!s.brkEnd) sub = 'Bitte Pause von und bis ausfüllen oder beide leeren.';
  else if (s.brkStart && s.brkEnd && c.brk === 0) sub = 'Die Pause liegt nicht in der Schichtzeit.';
  $('pvSub').textContent = sub;
  const warns = [];
  const same = shifts.filter(x => x.userId === s.userId && x.date === s.date && (!shEdit || x.id !== shEdit.id));
  if (same.length) warns.push(`${e.name} hat an diesem Tag schon ${same.length === 1 ? 'einen Eintrag' : same.length + ' Einträge'} (${same.map(x => `${x.start} bis ${x.end}`).join(', ')}).`);
  const av = avFor(e.id, s.date);
  if (!ab && !availFits(av, s)) warns.push(av.status === 'none' ? `${e.name} hat angegeben, an diesem Tag nicht verfügbar zu sein.` : `Die Schicht liegt außerhalb der Verfügbarkeit (${av.start} bis ${av.end}).`);
  const q = quota(e, c.sum, shEdit ? shEdit.id : null, s.date.slice(0, 7));
  if (q && s.date.slice(0, 7) === monthRange()[0].slice(0, 7)) {
    $('pvSub').textContent += ` · Danach im Monat ${eur.format(q.used)} von ${eur.format(q.limit)}, ${q.left < 0 ? eur.format(-q.left) + ' über der Grenze' : 'noch ' + eur.format(q.left) + ' frei'}.`;
    if (q.left < 0) warns.push(`Damit liegt ${e.name} über der Minijob-Grenze.`);
  }
  if (warns.length) { warn.textContent = 'Achtung: ' + warns.join(' '); warn.hidden = false; }
}
['sStart', 'sEnd', 'sBrkStart', 'sBrkEnd', 'sAbs'].forEach(id => { $(id).addEventListener('input', preview); $(id).addEventListener('change', preview); });
$('sDate').addEventListener('change', () => { fillEmps(Number($('sEmp').value)); preview(); });
$('sEmp').onchange = () => {
  const e = empById(Number($('sEmp').value));
  fillAreas(e, lastArea[e.id]);
  if (!shEdit) setDefaults(e);
  preview();
};

$('shiftForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const s = formShift(), msg = $('sMsg');
  if (!s.date || !s.start || !s.end) { msg.textContent = 'Bitte Datum, Beginn und Ende ausfüllen.'; return; }
  if (!!s.brkStart !== !!s.brkEnd) { msg.textContent = 'Bitte Pause von und bis ausfüllen oder beide leeren.'; return; }
  try {
    if (shEdit) await api('PUT', `/api/shifts/${shEdit.id}`, s);
    else await api('POST', '/api/shifts', s);
    lastArea[s.userId] = s.area;
    const d = new Date(s.date + 'T00:00');
    view = new Date(d.getFullYear(), d.getMonth(), 1);
    await Promise.all([loadShifts(), loadSwaps()]);
    closeShift();
    renderRoster();
    toast(shEdit ? 'Gespeichert.' : 'Eingetragen.');
  } catch (err) { msg.textContent = err.message; }
});
$('sDelete').onclick = guard(async () => {
  if (!armed($('sDelete'), 'Wirklich löschen?')) return;
  await api('DELETE', `/api/shifts/${shEdit.id}`);
  await Promise.all([loadShifts(), loadSwaps()]);
  closeShift();
  renderRoster();
  toast('Gelöscht.');
});
$('sCancel').onclick = closeShift;

/* Absagen: gilt sofort, die Schicht bleibt sichtbar, aber ohne Lohn */
$('sCancelShift').onclick = guard(async () => {
  const undo = shEdit.absence === 'cancelled';
  if (!armed($('sCancelShift'), undo ? 'Wirklich zurücknehmen?' : 'Wirklich absagen?')) return;
  await api(undo ? 'DELETE' : 'POST', `/api/shifts/${shEdit.id}/cancel`);
  await Promise.all([loadShifts(), loadSwaps()]);
  closeShift();
  renderRoster();
  toast(undo ? 'Absage zurückgenommen. Die Schicht gilt wieder normal.' : 'Schicht abgesagt. Der Mitarbeiter sieht das sofort, Lohn wird dafür nicht berechnet.');
});

/* Schichttausch: HR kann eine Schicht im Namen des Mitarbeiters anbieten */
function renderOfferBox() {
  const s = shEdit, box = $('sOfferBox');
  box.hidden = !s || !!s.absence || s.date < isoDate(new Date());
  if (box.hidden) return;
  if (s.draft === 'new') { box.innerHTML = '<p><b>Schichttausch:</b> möglich, sobald der Dienstplan freigegeben ist.</p>'; return; }
  box.innerHTML = s.offered
    ? `<p><b>Zum Tausch freigegeben</b>${s.offerNote ? `: „${esc(s.offerNote)}“` : ''}${s.swapTo ? `. ${esc(s.swapToName)} möchte übernehmen, siehe „Anfragen“.` : '.'}</p>
       <div class="row"><button type="button" class="smallbtn" data-offend>Freigabe beenden</button></div>`
    : `<p><b>Schichttausch:</b> Schicht für Kollegen am selben Standort anbieten.</p>
       <div class="row"><input type="text" id="sOfferNote" maxlength="200" autocomplete="off" placeholder="Nachricht (freiwillig), z. B. wird kurzfristig gebraucht"><button type="button" class="smallbtn primary" data-offer>Zum Tausch anbieten</button></div>`;
}
$('sOfferBox').addEventListener('click', guard(async ev => {
  const on = ev.target.closest('[data-offer]'), off = ev.target.closest('[data-offend]');
  if (!on && !off) return;
  if (off && !armed(off, 'Wirklich beenden?')) return;
  const id = shEdit.id;
  if (on) await api('POST', `/api/shifts/${id}/offer`, { note: $('sOfferNote').value.trim() });
  else await api('DELETE', `/api/shifts/${id}/offer`);
  await Promise.all([loadShifts(), loadSwaps()]);
  shEdit = shifts.find(x => x.id === id) || shEdit;
  renderOfferBox();
  renderRoster();
  toast(on ? 'Schicht zum Tausch angeboten.' : 'Freigabe beendet.');
}));

/* ===== Schichttausch ===== */
const when = at => new Date(at.replace(' ', 'T') + 'Z').toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const LV = { vacation: 'Urlaub', unpaid: 'Unbezahltes Frei' };
const lvRange = l => l.from === l.to ? shortDate(l.from) : `${shortDate(l.from)} bis ${shortDate(l.to)}`;
function renderLeaves() {
  $('lvPending').innerHTML = leaves.pending.length
    ? `<table class="tbl"><thead><tr><th>Mitarbeiter</th><th>Art</th><th>Zeitraum</th><th>Bemerkung</th><th>Antwort (freiwillig)</th><th></th></tr></thead><tbody>` +
      leaves.pending.map(l => `<tr>
        <td data-label="Mitarbeiter"><b>${esc(l.name)}</b></td>
        <td data-label="Art"><span class="tag ${l.type === 'vacation' ? 'abs-vacation' : 'abs-unpaid'}">${LV[l.type]}</span></td>
        <td data-label="Zeitraum" class="num">${lvRange(l)}<small class="muted" style="display:block">${plural(l.days, 'Tag', 'Tage')}${l.shifts ? `, ${plural(l.shifts, 'Schicht', 'Schichten')} betroffen` : ', keine Schicht eingetragen'}</small></td>
        <td data-label="Bemerkung" class="wrap">${esc(l.note || '–')}</td>
        <td data-label="Antwort"><input type="text" class="lvnote" data-lvnote="${l.id}" maxlength="300" placeholder="z. B. Gute Erholung"></td>
        <td><div class="acts"><button class="smallbtn" data-lvno="${l.id}">Ablehnen</button><button class="smallbtn primary" data-lvok="${l.id}">Genehmigen</button></div></td>
      </tr>`).join('') + '</tbody></table>'
    : '<div class="none">Keine offenen Anträge.</div>';
  const st = { approved: ['Genehmigt', 'ok'], rejected: ['Abgelehnt', 'wait'] };
  $('lvDone').innerHTML = leaves.decided.length
    ? `<table class="tbl"><thead><tr><th>Mitarbeiter</th><th>Art</th><th>Zeitraum</th><th>Entscheidung</th><th>Antwort</th></tr></thead><tbody>` +
      leaves.decided.map(l => `<tr>
        <td data-label="Mitarbeiter">${esc(l.name)}</td>
        <td data-label="Art">${LV[l.type]}</td>
        <td data-label="Zeitraum" class="num">${lvRange(l)}</td>
        <td data-label="Entscheidung"><span class="pill ${st[l.status][1]}">${st[l.status][0]}</span> <small class="muted">${esc(l.decidedBy)}${l.decidedAt ? ', ' + when(l.decidedAt) : ''}</small></td>
        <td data-label="Antwort" class="wrap">${esc(l.hrNote || '–')}</td>
      </tr>`).join('') + '</tbody></table>'
    : '<div class="none">Noch keine entschiedenen Anträge.</div>';
}
$('lvPending').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-lvok], [data-lvno]');
  if (!b) return;
  const ok = !!b.dataset.lvok, id = b.dataset.lvok || b.dataset.lvno;
  if (!ok && !armed(b, 'Wirklich ablehnen?')) return;
  const note = ($('lvPending').querySelector(`[data-lvnote="${id}"]`) || {}).value || '';
  b.disabled = true;
  try {
    const r = await api('POST', `/api/leave/${id}/${ok ? 'approve' : 'reject'}`, { note: note.trim() });
    toast(ok ? `Genehmigt.${r.shifts ? ` ${plural(r.shifts, 'Schicht wurde', 'Schichten wurden')} umgewandelt.` : ''}` : 'Antrag abgelehnt.');
  } finally {
    await Promise.all([loadShifts(), loadSwaps()]);
    renderSwap();
  }
}));

function renderSwap() {
  renderLeaves();
  $('swPending').innerHTML = swaps.pending.length
    ? `<table class="tbl"><thead><tr><th>Datum</th><th>Zeit</th><th>Gibt ab</th><th>Übernimmt</th><th>Nachricht</th><th></th></tr></thead><tbody>` +
      swaps.pending.map(o => {
        const av = avFor(o.swapTo, o.date);
        const busy = shifts.some(s => s.userId === o.swapTo && s.date === o.date);
        return `<tr>
        <td data-label="Datum">${shortDate(o.date)}</td>
        <td data-label="Zeit" class="num">${o.start} bis ${o.end}</td>
        <td data-label="Gibt ab">${esc(o.fromName)}</td>
        <td data-label="Übernimmt"><b>${esc(o.swapToName)}</b>${av && !availFits(av, o) ? '<small class="warnmini">laut Angabe nicht verfügbar</small>' : ''}${busy ? '<small class="warnmini">hat an dem Tag schon einen Eintrag</small>' : ''}</td>
        <td data-label="Nachricht" class="wrap">${esc(o.offerNote || '–')}</td>
        <td><div class="acts"><button class="smallbtn" data-reject="${o.id}">Ablehnen</button><button class="smallbtn primary" data-approve="${o.id}">Bestätigen</button></div></td>
      </tr>`;
      }).join('') + '</tbody></table>'
    : '<div class="none">Keine offenen Tauschanfragen.</div>';
  $('opList').innerHTML = openShifts.length
    ? `<table class="tbl"><thead><tr><th>Datum</th><th>Zeit</th><th>Standort</th><th>Abteilung</th><th>Gemeldet</th><th></th></tr></thead><tbody>` +
      openShifts.map(o => `<tr>
        <td data-label="Datum">${shortDate(o.date)}</td>
        <td data-label="Zeit" class="num">${o.start} bis ${o.end}</td>
        <td data-label="Standort">${esc(o.location || 'Alle')}</td>
        <td data-label="Abteilung">${o.areaName ? tag({ name: o.areaName, c: o.areaColor }) : '–'}</td>
        <td data-label="Gemeldet" class="wrap">${o.requests.length ? `<b>${o.requests.map(r => esc(r.name)).join(', ')}</b>` : '<span class="muted">noch niemand</span>'}</td>
        <td><div class="acts"><button class="smallbtn${o.requests.length ? ' primary' : ''}" data-opview="${o.id}">${o.requests.length ? 'Zuteilen' : 'Bearbeiten'}</button></div></td>
      </tr>`).join('') + '</tbody></table>'
    : '<div class="none">Gerade ist keine offene Schicht angeboten.</div>';
  const reqs = employees.filter(e => e.personalReq);
  $('pdRequests').innerHTML = reqs.length
    ? reqs.map(e => `<div class="pdreq">
        <div class="pdhead"><b>${esc(e.name)}</b><span class="muted">beantragt ${e.personalReqAt ? when(e.personalReqAt) : ''}</span></div>
        <dl class="kv">${diffRows(e)}</dl>
        <div class="acts"><button class="smallbtn" data-pdno="${e.id}">Ablehnen</button><button class="smallbtn primary" data-pdok="${e.id}">Übernehmen</button></div>
      </div>`).join('')
    : '<div class="none">Keine offenen Änderungsanträge.</div>';
  $('swOpen').innerHTML = swaps.open.length
    ? `<table class="tbl"><thead><tr><th>Datum</th><th>Zeit</th><th>Mitarbeiter</th><th>Nachricht</th><th></th></tr></thead><tbody>` +
      swaps.open.map(o => `<tr>
        <td data-label="Datum">${shortDate(o.date)}</td>
        <td data-label="Zeit" class="num">${o.start} bis ${o.end}</td>
        <td data-label="Mitarbeiter"><b>${esc(o.fromName)}</b></td>
        <td data-label="Nachricht" class="wrap">${esc(o.offerNote || '–')}</td>
        <td><div class="acts"><button class="smallbtn" data-withdraw="${o.id}">Freigabe beenden</button></div></td>
      </tr>`).join('') + '</tbody></table>'
    : '<div class="none">Gerade ist keine Schicht zum Tausch freigegeben.</div>';
  $('swDone').innerHTML = swaps.done.length
    ? `<table class="tbl"><thead><tr><th>Schicht</th><th>Zeit</th><th>Abgegeben von</th><th>Übernommen von</th><th>Bestätigt</th></tr></thead><tbody>` +
      swaps.done.map(w => `<tr>
        <td data-label="Schicht">${shortDate(w.date)}</td>
        <td data-label="Zeit" class="num">${w.start} bis ${w.end}</td>
        <td data-label="Abgegeben von">${esc(w.fromName)}</td>
        <td data-label="Übernommen von"><b>${esc(w.toName)}</b></td>
        <td data-label="Bestätigt" class="num muted">${when(w.at)}${w.byName ? ' von ' + esc(w.byName) : ''}</td>
      </tr>`).join('') + '</tbody></table>'
    : '<div class="none">Bisher wurde keine Schicht getauscht.</div>';
}
$('swPending').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-approve], [data-reject]');
  if (!b) return;
  const ok = !!b.dataset.approve;
  if (!ok && !armed(b, 'Wirklich ablehnen?')) return;
  b.disabled = true;
  try {
    await api('POST', `/api/swaps/${b.dataset.approve || b.dataset.reject}/${ok ? 'approve' : 'reject'}`);
    toast(ok ? 'Tausch bestätigt.' : 'Anfrage abgelehnt.');
  } finally {
    await Promise.all([loadShifts(), loadSwaps()]);
    renderSwap();
  }
}));
$('opList').addEventListener('click', ev => {
  const b = ev.target.closest('[data-opview]');
  if (b) openOpen(openShifts.find(x => x.id === Number(b.dataset.opview)));
});
$('opAdd').onclick = () => openOpen(null);
$('newOpen').onclick = () => {
  const t = new Date();
  openOpen(null, t.getFullYear() === view.getFullYear() && t.getMonth() === view.getMonth() ? isoDate(t) : monthRange()[0]);
};

/* ===== Offene Schicht: anbieten, bearbeiten, zuteilen ===== */
let opEdit = null;
function openOpen(o, date) {
  if (!o && !settings.departments.length) return toast('Bitte zuerst unter „Einstellungen“ eine Abteilung anlegen.');
  opEdit = o;
  const locs = settings.locations.map(l => l.name);
  $('oLoc').innerHTML = '<option value="">Alle Standorte</option>' + locs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  $('oArea').innerHTML = settings.departments.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  $('opTitle').textContent = o ? 'Offene Schicht' : 'Offene Schicht anbieten';
  $('oDate').value = o ? o.date : date || isoDate(new Date());
  $('oDate').min = isoDate(new Date());
  $('oLoc').value = o ? o.location : locs.includes($('locFilter').value) ? $('locFilter').value : '';
  $('oArea').value = o && settings.departments.some(d => d.id === o.area) ? o.area : settings.departments[0].id;
  $('oStart').value = o ? o.start : DEFAULTS.defStart; $('oEnd').value = o ? o.end : DEFAULTS.defEnd;
  $('oBrkStart').value = o ? o.brkStart : DEFAULTS.brkStart; $('oBrkEnd').value = o ? o.brkEnd : DEFAULTS.brkEnd;
  $('oNote').value = o ? o.note : '';
  $('oSave').textContent = o ? 'Speichern' : 'Anbieten';
  $('oDelete').hidden = !o;
  disarm($('oDelete'));
  $('oMsg').textContent = '';
  renderApplicants();
  $('scrimOpen').classList.add('open');
  $('oDate').focus();
}
const closeOpen = () => $('scrimOpen').classList.remove('open');
function renderApplicants() {
  const o = opEdit, box = $('opReqs');
  box.hidden = !o;
  if (!o) return;
  const sameMonth = o.date.slice(0, 7) === monthRange()[0].slice(0, 7);
  box.innerHTML = !o.requests.length
    ? '<p><b>Noch niemand hat sich gemeldet.</b> Die Schicht wird den passenden Mitarbeitern unter „Schichttausch“ angezeigt.</p>'
    : `<p><b>${plural(o.requests.length, 'Mitarbeiter hat', 'Mitarbeiter haben')} sich gemeldet:</b></p><div class="applist">${o.requests.map(r => {
      const e = empById(r.userId), warns = [];
      if (e && sameMonth) {
        const av = avFor(e.id, o.date);
        if (av && !availFits(av, o)) warns.push('laut Angabe nicht verfügbar');
        if (shifts.some(x => x.userId === e.id && x.date === o.date)) warns.push('hat an dem Tag schon einen Eintrag');
        const q = quota(e, calc(o, e.profile.settings).sum, null, o.date.slice(0, 7));
        if (q) warns.push(q.left < 0 ? `danach ${eur.format(-q.left)} über der Minijob-Grenze` : `danach noch ${eur.format(q.left)} bis zur Grenze`);
      }
      return `<div class="app"><span><b>${esc(r.name)}</b><small class="muted">gemeldet ${when(r.at)}</small>${warns.map(w => `<small class="warnmini">${esc(w)}</small>`).join('')}</span><button type="button" class="smallbtn primary" data-assign="${r.userId}">Zuteilen</button></div>`;
    }).join('')}</div>`;
}
$('opReqs').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-assign]');
  if (!b || !armed(b, 'Wirklich zuteilen?')) return;
  b.disabled = true;
  try {
    await api('POST', `/api/open-shifts/${opEdit.id}/assign`, { userId: Number(b.dataset.assign) });
    closeOpen();
    toast('Zugeteilt. Die Schicht ist jetzt fest eingetragen und für den Mitarbeiter sichtbar.');
  } finally {
    await Promise.all([loadShifts(), loadSwaps()]);
    render();
  }
}));
$('openForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const body = { date: $('oDate').value, location: $('oLoc').value, area: $('oArea').value, start: $('oStart').value, end: $('oEnd').value,
    brkStart: $('oBrkStart').value, brkEnd: $('oBrkEnd').value, note: $('oNote').value.trim() };
  if (!body.date || !body.start || !body.end) { $('oMsg').textContent = 'Bitte Datum, Beginn und Ende ausfüllen.'; return; }
  try {
    if (opEdit) await api('PUT', `/api/open-shifts/${opEdit.id}`, body); else await api('POST', '/api/open-shifts', body);
    closeOpen();
    await loadSwaps();
    render();
    toast(opEdit ? 'Gespeichert.' : 'Offene Schicht angeboten. Passende Mitarbeiter sehen sie jetzt.');
  } catch (err) { $('oMsg').textContent = err.message; }
});
$('oDelete').onclick = guard(async () => {
  if (!armed($('oDelete'), opEdit.requests.length ? 'Trotz Interessenten löschen?' : 'Wirklich löschen?')) return;
  await api('DELETE', `/api/open-shifts/${opEdit.id}`);
  closeOpen();
  await loadSwaps();
  render();
  toast('Offene Schicht gelöscht.');
});
$('oCancel').onclick = closeOpen;

$('pdRequests').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-pdok], [data-pdno]');
  if (!b) return;
  const ok = !!b.dataset.pdok;
  if (!ok && !armed(b, 'Wirklich ablehnen?')) return;
  await decidePd(Number(b.dataset.pdok || b.dataset.pdno), ok);
  renderSwap();
}));
$('swOpen').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-withdraw]');
  if (!b || !armed(b, 'Wirklich beenden?')) return;
  await api('DELETE', `/api/shifts/${b.dataset.withdraw}/offer`);
  await Promise.all([loadSwaps(), loadShifts()]);
  renderSwap();
  toast('Freigabe beendet.');
}));

/* ===== Mitarbeiter ===== */
function renderTeam() {
  const w = $('teamTable');
  if (!employees.length) { w.innerHTML = '<div class="none">Noch keine Mitarbeiter. Lege den ersten Mitarbeiter an; danach bekommst du die Zugangsdaten zum Weitergeben.</div>'; return; }
  w.innerHTML = `<table class="tbl"><thead><tr><th>Name</th><th>Benutzername</th><th>Beschäftigung</th><th>Standort</th><th>Telefon</th><th class="r">Stundenlohn</th><th>Zugang</th></tr></thead><tbody>` +
    employees.map(e => `<tr data-emp="${e.id}">
      <td data-label="Name"><button class="ename" data-emp="${e.id}">${esc(e.name)}</button></td>
      <td data-label="Benutzername">${esc(e.username)}</td>
      <td data-label="Beschäftigung">${kindName(e.profile.kind)}</td>
      <td data-label="Standort">${esc(e.profile.location || '–')}</td>
      <td data-label="Telefon">${esc((e.personal && e.personal.phone) || '–')}</td>
      <td data-label="Stundenlohn" class="r num">${eur.format(e.profile.settings.wage)}</td>
      <td data-label="Zugang">${e.mustChange ? '<span class="pill wait">Startpasswort aktiv</span>' : '<span class="pill ok">Eingerichtet</span>'}</td>
    </tr>`).join('') + '</tbody></table>';
}
$('teamTable').addEventListener('click', e => {
  const row = e.target.closest('[data-emp]');
  if (row) openEmp(empById(Number(row.dataset.emp)));
});
$('teamAdd').onclick = () => openEmp(null);

let eEdit = null, eAreas = [], userTouched = false;

/* Abteilungen zum Ankreuzen, aus den zentralen Einstellungen */
function renderAreas() {
  $('eAreas').innerHTML = settings.departments.map(d => {
    const c = col(d), on = eAreas.includes(d.id);
    return `<label class="dchip${on ? ' on' : ''}" style="--bg:${c.bg};--fg:${c.fg}"><input type="checkbox" value="${esc(d.id)}"${on ? ' checked' : ''}>${esc(d.name)}</label>`;
  }).join('');
}
$('eAreas').addEventListener('change', e => {
  const v = e.target.value;
  eAreas = e.target.checked ? [...eAreas, v] : eAreas.filter(x => x !== v);
  e.target.closest('.dchip').classList.toggle('on', e.target.checked);
});
$('eKind').onchange = () => { $('eLimitWrap').hidden = $('eKind').value !== 'minijob'; };
$('eName').addEventListener('input', () => { if (!eEdit && !userTouched) $('eUser').value = slug($('eName').value); });
$('eUser').addEventListener('input', () => { userTouched = true; });

const DEFAULTS = { wage: 14, pct: 15, from: '00:00', to: '06:00', limit: 603, brkStart: '22:00', brkEnd: '22:45', defStart: '18:45', defEnd: '01:25' };

function openEmp(e) {
  eEdit = e; userTouched = false;
  const lf = $('locFilter').value;
  const p = e ? e.profile : { kind: 'minijob', location: lf, settings: DEFAULTS, areas: settings.departments.slice(0, 1) };
  const s = p.settings;
  eAreas = p.areas.map(a => a.id).filter(id => settings.departments.some(d => d.id === id));
  $('eTitle').textContent = e ? 'Mitarbeiter bearbeiten' : 'Mitarbeiter anlegen';
  $('eName').value = e ? e.name : ''; $('eUser').value = e ? e.username : '';
  const locNames = settings.locations.map(l => l.name);
  $('eLoc').innerHTML = '<option value="">Kein Standort</option>' + [...new Set([...locNames, p.location].filter(Boolean))].map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  $('eKind').value = p.kind; $('eLoc').value = p.location || '';
  $('eWage').value = s.wage; $('ePct').value = s.pct; $('eFrom').value = s.from; $('eTo').value = s.to; $('eLimit').value = s.limit;
  $('eDefStart').value = s.defStart; $('eDefEnd').value = s.defEnd; $('eBrkStart').value = s.brkStart; $('eBrkEnd').value = s.brkEnd;
  $('eLimitWrap').hidden = p.kind !== 'minijob';
  const locs = [...new Set(employees.map(x => x.profile.location).filter(Boolean))];
  $('eAccess').hidden = !e;
  fillPersonal(e ? e.personal : {});
  showPdReq(e);
  if (e) $('eStatus').textContent = e.mustChange
    ? 'Das Startpasswort wurde noch nicht durch ein eigenes ersetzt.'
    : 'Der Mitarbeiter hat ein eigenes Passwort. Hat er es vergessen, erzeuge ein neues Startpasswort.';
  $('eDelete').hidden = !e;
  disarm($('eDelete')); disarm($('eReset'));
  $('eMsg').textContent = '';
  renderAreas();
  $('scrimEmp').classList.add('open');
  $('eName').focus();
}
const closeEmp = () => $('scrimEmp').classList.remove('open');

/* Persönliche Daten: HR ändert direkt, Anträge der Mitarbeiter werden übernommen oder abgelehnt */
const PD = { street: 'pStreet', zip: 'pZip', city: 'pCity', phone: 'pPhone', email: 'pEmail', holder: 'pHolder', iban: 'pIban', bic: 'pBic' };
const PD_LABEL = { street: 'Straße', zip: 'PLZ', city: 'Ort', phone: 'Telefon', email: 'E-Mail', holder: 'Kontoinhaber', iban: 'IBAN', bic: 'BIC' };
const ibanFmt = v => String(v || '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
const pdShow = (k, v) => k === 'iban' ? ibanFmt(v) : v || '';
function fillPersonal(pd) {
  pd = pd || {};
  Object.entries(PD).forEach(([k, id]) => { $(id).value = pdShow(k, pd[k]); });
}
const formPersonal = () => Object.fromEntries(Object.entries(PD).map(([k, id]) => [k, $(id).value.trim()]));
const pdDiff = e => Object.keys(PD).filter(k => (e.personalReq[k] || '') !== ((e.personal || {})[k] || ''));
function diffRows(e) {
  return pdDiff(e).map(k => `<div><dt>${PD_LABEL[k]}</dt><dd><span class="old">${esc(pdShow(k, (e.personal || {})[k]) || '–')}</span> → <b>${esc(pdShow(k, e.personalReq[k]) || '–')}</b></dd></div>`).join('')
    || '<div><dt>Keine Unterschiede</dt><dd></dd></div>';
}
function showPdReq(e) {
  const req = e && e.personalReq;
  $('ePdReq').hidden = !req;
  if (req) $('ePdDiff').innerHTML = diffRows(e);
}
async function decidePd(id, ok) {
  const u = await api(ok ? 'POST' : 'DELETE', `/api/employees/${id}/personal-request`);
  await loadEmployees();
  await loadSwaps();
  toast(ok ? 'Daten übernommen.' : 'Antrag abgelehnt.');
  return u;
}
$('ePdApprove').onclick = guard(async () => {
  const u = await decidePd(eEdit.id, true);
  eEdit = empById(u.id); fillPersonal(u.personal); showPdReq(eEdit); render();
});
$('ePdReject').onclick = guard(async () => {
  const u = await decidePd(eEdit.id, false);
  eEdit = empById(u.id); showPdReq(eEdit); render();
});
$('pIban').addEventListener('blur', () => { $('pIban').value = ibanFmt($('pIban').value); });
const numVal = (id, def) => { const v = parseFloat(String($(id).value).replace(',', '.')); return isNaN(v) ? def : v; };

$('empForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const msg = t => { $('eMsg').textContent = t; };
  const name = $('eName').value.trim(), username = $('eUser').value.trim();
  if (!name) return msg('Bitte einen Namen eintragen.');
  if (!username) return msg('Bitte einen Benutzernamen festlegen.');
  if (!eAreas.length) return msg('Bitte mindestens eine Abteilung ankreuzen.');
  const brkStart = $('eBrkStart').value, brkEnd = $('eBrkEnd').value;
  if (!!brkStart !== !!brkEnd) return msg('Standard-Pause: bitte von und bis ausfüllen oder beide leeren.');
  const body = {
    name, username,
    profile: {
      kind: $('eKind').value, location: $('eLoc').value.trim(),
      settings: {
        wage: numVal('eWage', DEFAULTS.wage), pct: numVal('ePct', DEFAULTS.pct),
        from: $('eFrom').value || DEFAULTS.from, to: $('eTo').value || DEFAULTS.to, limit: numVal('eLimit', DEFAULTS.limit),
        brkStart, brkEnd, defStart: $('eDefStart').value || DEFAULTS.defStart, defEnd: $('eDefEnd').value || DEFAULTS.defEnd
      },
      areas: settings.departments.filter(d => eAreas.includes(d.id)).map(d => ({ id: d.id, name: d.name, c: d.c }))
    },
    personal: formPersonal()
  };
  try {
    if (eEdit) {
      await api('PUT', `/api/employees/${eEdit.id}`, body);
      closeEmp();
      toast('Gespeichert.');
    } else {
      const r = await api('POST', '/api/employees', body);
      closeEmp();
      showCreds([{ name: r.employee.name, username: r.employee.username, password: r.password }]);
    }
    await loadEmployees();
    await loadSwaps();
    render();
  } catch (err) { msg(err.message); }
});
$('eDelete').onclick = guard(async () => {
  if (!armed($('eDelete'), 'Mit allen Schichten löschen?')) return;
  await api('DELETE', `/api/employees/${eEdit.id}`);
  closeEmp();
  await Promise.all([loadEmployees(), loadShifts()]);
  render();
  toast('Mitarbeiter gelöscht.');
});
$('eReset').onclick = guard(async () => {
  if (!armed($('eReset'), 'Altes Passwort ungültig machen?')) return;
  const r = await api('POST', `/api/employees/${eEdit.id}/password`);
  closeEmp();
  showCreds([{ name: eEdit.name, username: eEdit.username, password: r.password }]);
  await loadEmployees();
  render();
});
$('eCancel').onclick = closeEmp;

/* ===== HR-Zugänge ===== */
function renderAccess() {
  $('hrTable').innerHTML = `<table class="tbl"><thead><tr><th>Name</th><th>Benutzername</th><th>Zugang</th><th></th></tr></thead><tbody>` +
    hrUsers.map(u => `<tr>
      <td><b>${esc(u.name)}</b></td>
      <td>${esc(u.username)}</td>
      <td>${u.mustChange ? '<span class="pill wait">Startpasswort aktiv</span>' : '<span class="pill ok">Eingerichtet</span>'}</td>
      <td>${u.id === me.id ? '<div class="acts muted">Das bist du</div>' : `<div class="acts">
        <button class="smallbtn" data-reset="${u.id}">Neues Startpasswort</button>
        <button class="smallbtn" data-del="${u.id}">Entfernen</button></div>`}</td>
    </tr>`).join('') + '</tbody></table>';
}
$('hrTable').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('button[data-reset], button[data-del]');
  if (!b || !armed(b, 'Wirklich?')) return;
  const u = hrUsers.find(x => x.id === Number(b.dataset.reset || b.dataset.del));
  if (b.dataset.reset) {
    const r = await api('POST', `/api/hr-users/${u.id}/password`);
    showCreds([{ name: u.name, username: u.username, password: r.password }]);
  } else {
    await api('DELETE', `/api/hr-users/${u.id}`);
    toast('Zugang entfernt.');
  }
  await loadHr();
  renderAccess();
}));
$('hrAddForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = ev.target.elements, msg = $('hrAddMsg');
  msg.textContent = '';
  try {
    const r = await api('POST', '/api/hr-users', { name: f.name.value.trim(), username: f.username.value.trim() });
    ev.target.reset();
    showCreds([{ name: r.user.name, username: r.user.username, password: r.password }]);
    await loadHr();
    renderAccess();
  } catch (err) { msg.textContent = err.message; }
});
bindPwForm($('pwForm'), $('pwMsg'));

/* ===== Daten ===== */
$('impFile').onchange = () => {
  const f = $('impFile').files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => { $('impText').value = String(r.result); $('impMsg').textContent = ''; };
  r.readAsText(f);
};
$('impGo').onclick = async () => {
  const msg = $('impMsg');
  msg.classList.remove('ok');
  let d;
  try { d = JSON.parse($('impText').value.trim()); } catch (e) { msg.textContent = 'Der Text ist keine gültige Sicherung.'; return; }
  if (d && d.profiles) { msg.textContent = 'Das ist eine Sicherung aus einer sehr alten Version. Übernimm sie zuerst in der Einzeldatei und kopiere dann deren Sicherung hierher.'; return; }
  if (!d || !Array.isArray(d.employees) || !d.employees.length) { msg.textContent = 'In diesem Text wurden keine Mitarbeiter gefunden.'; return; }
  $('impGo').disabled = true;
  msg.textContent = 'Wird übernommen …';
  try {
    const r = await api('POST', '/api/import', { employees: d.employees });
    const n = r.created.reduce((x, c) => x + c.shifts, 0);
    msg.classList.add('ok');
    msg.textContent = `${plural(r.created.length, 'Mitarbeiter', 'Mitarbeiter')} mit ${plural(n, 'Schicht', 'Schichten')} übernommen.`;
    $('impText').value = ''; $('impFile').value = '';
    await Promise.all([loadEmployees(), loadShifts()]);
    if (r.created.length) showCreds(r.created);
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    $('impGo').disabled = false;
  }
};

/* ===== Zugangsdaten ===== */
function showCreds(list) {
  $('crTitle').textContent = list.length === 1 ? `Zugangsdaten für ${list[0].name}` : 'Zugangsdaten';
  $('crText').textContent = `Adresse: ${location.origin}\n\n` +
    list.map(x => `${x.name}\nBenutzername: ${x.username}\nStartpasswort: ${x.password}`).join('\n\n');
  $('scrimCred').classList.add('open');
  $('crCopy').focus();
}
$('crCopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('crText').textContent);
    toast('Kopiert.');
  } catch (e) {
    const r = document.createRange(); r.selectNodeContents($('crText'));
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    toast('Text ist markiert. Kopiere ihn mit Strg+C bzw. Cmd+C.');
  }
};
$('crDone').onclick = () => { $('scrimCred').classList.remove('open'); $('crText').textContent = ''; };

/* Fenster schließen: Hintergrund oder Escape (Zugangsdaten nur über „Fertig“) */
['scrimShift', 'scrimEmp', 'scrimOpen'].forEach(id => $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).classList.remove('open'); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeShift(); closeEmp(); closeOpen(); } });

$('logout').onclick = logout;
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));

/* Neue Verfügbarkeiten und Tausche holen, wenn die Seite wieder sichtbar wird */
document.addEventListener('visibilitychange', guard(async () => {
  if (document.hidden || !me || document.querySelector('.scrim.open')) return;
  await Promise.all([loadEmployees(), loadShifts()]);
  await loadSwaps();
  render();
}));

(async () => {
  try {
    me = await api('GET', '/api/me');
    if (me.role !== 'hr' || me.mustChange) { location.href = '/'; return; }
    $('meName').textContent = me.name;
    await Promise.all([loadEmployees(), loadShifts(), loadHr(), loadSettings()]);
    await loadSwaps();
    showPage(location.hash.slice(1));
  } catch (e) { toast(e.message); }
})();

/* ===== Mitteilungen ===== */
let nEdit = null;
async function loadNotices() { notices = await api('GET', '/api/notices'); }
const dShow = d => d ? d.split('-').reverse().join('.') : '';
function renderNotices() {
  const locs = settings.locations.map(l => l.name);
  const cur = $('nLoc').value;
  $('nLoc').innerHTML = '<option value="">Alle Mitarbeiter</option>' + locs.map(l => `<option value="${esc(l)}">Standort ${esc(l)}</option>`).join('');
  $('nLoc').value = cur && locs.includes(cur) ? cur : '';
  const today = isoDate(new Date());
  $('nList').innerHTML = notices.length ? notices.map(n => {
    const state = n.ends && n.ends < today ? 'abgelaufen' : n.starts && n.starts > today ? `ab ${dShow(n.starts)}` : 'wird angezeigt';
    return `<article class="group ncard ${n.level}">
      <div class="nhead"><b>${n.pinned ? '📌 ' : ''}${esc(n.title)}</b><span class="pills">${n.pinned ? '<span class="pill pin">Angepinnt</span>' : ''}<span class="pill ${state === 'wird angezeigt' ? 'ok' : 'wait'}">${state}</span></span></div>
      ${n.body ? `<p>${esc(n.body).replace(/\n/g, '<br>')}</p>` : ''}
      <p class="muted small">${n.level === 'important' ? 'Wichtig' : 'Info'} · ${n.location ? 'Standort ' + esc(n.location) : 'Alle Mitarbeiter'}${n.ends ? ' · bis ' + dShow(n.ends) : ''} · von ${esc(n.createdBy)}</p>
      <details><summary>Gelesen von ${n.readers.length} von ${n.audience}</summary><p class="small">${n.readers.length ? n.readers.map(esc).join(', ') : 'Noch niemand.'}</p></details>
      <div class="acts"><button class="smallbtn" data-npin="${n.id}">${n.pinned ? 'Lösen' : 'Anpinnen'}</button><button class="smallbtn" data-nedit="${n.id}">Bearbeiten</button><button class="smallbtn" data-ndel="${n.id}">Löschen</button></div>
    </article>`;
  }).join('') : '<div class="none">Noch keine Mitteilungen.</div>';
}
function editNotice(n) {
  nEdit = n;
  $('nHead').textContent = n ? 'Mitteilung bearbeiten' : 'Neue Mitteilung';
  $('nTitle').value = n ? n.title : ''; $('nBody').value = n ? n.body : '';
  $('nLevel').value = n ? n.level : 'info'; $('nLoc').value = n ? n.location : '';
  $('nStarts').value = n ? n.starts : ''; $('nEnds').value = n ? n.ends : '';
  $('nPinned').checked = !!(n && n.pinned);
  $('nReset').checked = false; $('nResetWrap').hidden = !n; $('nCancel').hidden = !n;
  $('nSave').textContent = n ? 'Speichern' : 'Veröffentlichen';
  $('nMsg').textContent = '';
  if (n) $('nTitle').focus();
}
$('nForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const body = { title: $('nTitle').value.trim(), body: $('nBody').value.trim(), level: $('nLevel').value, location: $('nLoc').value,
    starts: $('nStarts').value, ends: $('nEnds').value, pinned: $('nPinned').checked, resetReads: $('nReset').checked };
  if (!body.title) { $('nMsg').textContent = 'Bitte einen Titel eintragen.'; return; }
  try {
    if (nEdit) await api('PUT', `/api/notices/${nEdit.id}`, body); else await api('POST', '/api/notices', body);
    toast(nEdit ? 'Mitteilung gespeichert.' : 'Mitteilung veröffentlicht.');
    editNotice(null);
    await loadNotices(); renderNotices();
  } catch (err) { $('nMsg').textContent = err.message; }
});
$('nCancel').onclick = () => editNotice(null);
$('nList').addEventListener('click', guard(async ev => {
  const ed = ev.target.closest('[data-nedit]'), del = ev.target.closest('[data-ndel]'), pin = ev.target.closest('[data-npin]');
  if (pin) {
    const n = notices.find(x => x.id === Number(pin.dataset.npin));
    await api('POST', `/api/notices/${n.id}/pin`, { pinned: !n.pinned });
    await loadNotices(); renderNotices();
    if (nEdit && nEdit.id === n.id) $('nPinned').checked = !n.pinned;
    toast(n.pinned ? 'Mitteilung gelöst.' : 'Mitteilung angepinnt. Sie steht jetzt ganz oben.');
  }
  if (ed) { editNotice(notices.find(n => n.id === Number(ed.dataset.nedit))); window.scrollTo(0, 0); }
  if (del) {
    if (!armed(del, 'Wirklich löschen?')) return;
    await api('DELETE', `/api/notices/${del.dataset.ndel}`);
    if (nEdit && nEdit.id === Number(del.dataset.ndel)) editNotice(null);
    await loadNotices(); renderNotices();
    toast('Mitteilung gelöscht.');
  }
}));

/* ===== Einstellungen: Standorte und Abteilungen ===== */
let setLocs = [], setDeps = [];
async function loadSettings() { settings = await api('GET', '/api/settings'); }
function renderSettings() {
  setLocs = settings.locations.map(l => ({ old: l.name, name: l.name, count: l.count }));
  setDeps = settings.departments.map(d => ({ ...d }));
  drawSettings();
  $('setMsg').textContent = '';
}
function drawSettings() {
  $('setLocs').innerHTML = setLocs.length ? setLocs.map((l, i) => `<div class="setrow">
      <input type="text" maxlength="80" data-loc="${i}" value="${esc(l.name)}" aria-label="Name des Standorts">
      <span class="muted small">${l.old ? plural(l.count, 'Mitarbeiter', 'Mitarbeiter') : 'neu'}</span>
      <button type="button" class="del" data-locdel="${i}" aria-label="Standort löschen">×</button>
    </div>`).join('') : '<p class="note">Noch keine Standorte.</p>';
  $('setDeps').innerHTML = setDeps.map((d, i) => {
    const c = col(d);
    return `<div class="setrow">
      <input type="text" maxlength="40" data-dep="${i}" value="${esc(d.name)}" aria-label="Name der Abteilung">
      <button type="button" class="swatch" data-depcol="${i}" style="background:${c.bg};border-color:${c.fg};color:${c.fg}" aria-label="Farbe wechseln">Aa</button>
      <span class="muted small">${d.id ? plural(d.count || 0, 'Mitarbeiter', 'Mitarbeiter') : 'neu'}</span>
      <button type="button" class="del" data-depdel="${i}" aria-label="Abteilung löschen"${setDeps.length <= 1 ? ' disabled' : ''}>×</button>
    </div>`;
  }).join('');
}
$('pgSettings').addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.loc) setLocs[t.dataset.loc].name = t.value;
  if (t.dataset.dep) setDeps[t.dataset.dep].name = t.value;
});
$('pgSettings').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.locdel) {
    const l = setLocs[b.dataset.locdel];
    if (l.count && !armed(b, '?')) return toast(`${l.name}: ${plural(l.count, 'Mitarbeiter verliert', 'Mitarbeiter verlieren')} den Standort. Zum Löschen nochmal tippen.`);
    setLocs.splice(b.dataset.locdel, 1); drawSettings();
  } else if (b.dataset.depdel) {
    const d = setDeps[b.dataset.depdel];
    if (d.count && !armed(b, '?')) return toast(`${d.name} ist ${plural(d.count, 'Mitarbeiter', 'Mitarbeitern')} zugeordnet. Zum Löschen nochmal tippen.`);
    setDeps.splice(b.dataset.depdel, 1); drawSettings();
  } else if (b.dataset.depcol) {
    const d = setDeps[b.dataset.depcol];
    d.c = ((d.c || 0) + 1) % PALETTE.length; drawSettings();
  } else if (b.id === 'setLocAdd') {
    setLocs.push({ old: '', name: '', count: 0 }); drawSettings();
    const ins = $('setLocs').querySelectorAll('input'); ins[ins.length - 1].focus();
  } else if (b.id === 'setDepAdd') {
    setDeps.push({ id: '', name: '', c: setDeps.length % PALETTE.length }); drawSettings();
    const ins = $('setDeps').querySelectorAll('input'); ins[ins.length - 1].focus();
  }
});
$('setSave').onclick = guard(async () => {
  const msg = $('setMsg');
  msg.classList.remove('ok');
  try {
    await api('PUT', '/api/settings', {
      locations: setLocs.map(l => ({ old: l.old, name: l.name.trim() })),
      departments: setDeps.map(d => ({ id: d.id, name: d.name.trim(), c: d.c }))
    });
  } catch (err) { msg.textContent = err.message; return; }
  await Promise.all([loadSettings(), loadEmployees(), loadShifts()]);
  renderSettings();
  msg.textContent = 'Gespeichert.'; msg.classList.add('ok');
  toast('Einstellungen gespeichert.');
});
