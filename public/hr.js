/* HR-Bereich: Dienstplan, Mitarbeiter, Schichttausch, HR-Zugänge, Daten */
let me = null, employees = [], shifts = [], hrUsers = [], avail = new Map(), swaps = { pending: [], open: [], done: [] }, pending = [];
let page = 'roster';
let view = new Date(); view.setDate(1);
let rosterMode = matchMedia('(max-width: 760px)').matches ? 'list' : 'table';
const lastArea = {};    // Mitarbeiter-ID -> zuletzt gewählter Bereich

// Hauptbereiche und ihre Unterseiten
const NAV = [['overview', 'home', 'Übersicht'], ['roster', 'cal', 'Dienstplan'], ['requests', 'inbox', 'Anfragen'], ['staff', 'users', 'Team'], ['settings', 'gear', 'Einstellungen']];
const SUB = { requests: [['tickets', 'Tickets'], ['leave', 'Abwesend'], ['swaps', 'Schichten'], ['changes', 'Daten']], staff: [['team', 'Mitarbeiter'], ['info', 'Mitteilungen']] };
const PAGES = ['overview', 'roster', 'tickets', 'leave', 'swaps', 'changes', 'team', 'info', 'settings'];
const groupOf = p => Object.keys(SUB).find(g => SUB[g].some(x => x[0] === p)) || p;
const D = () => me.config.defaults;
let counts = {};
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
  setCounts();
}

/* ===== Seiten ===== */
function setCounts() {
  counts = { ...counts, leave: leaves.pending.length, swaps: swaps.pending.length + openShifts.filter(o => o.requests.length).length, changes: employees.filter(e => e.personalReq).length };
  renderNav();
}
Tickets.onBadge = n => { counts.tickets = n; renderNav(); if (page === 'overview') renderOverview(); };
function renderNav() {
  const g = groupOf(page), b = n => n ? `<span class="badge">${n}</span>` : '', sum = k => SUB[k] ? SUB[k].reduce((x, [p]) => x + (counts[p] || 0), 0) : 0;
  $('hrnav').innerHTML = NAV.map(([k, ic, l]) => `<button data-page="${SUB[k] ? SUB[k][0][0] : k}" aria-current="${k === g ? 'page' : 'false'}">${icon(ic)}<span>${l}</span>${b(sum(k))}</button>`).join('');
  $('hrSub').hidden = !SUB[g];
  if (SUB[g]) $('hrSub').innerHTML = SUB[g].map(([k, l]) => `<button data-page="${k}" aria-selected="${k === page}">${l}${b(counts[k])}</button>`).join('');
}
let subPage = '';
const go = n => { if (location.hash.slice(1) === n) showPage(n); else location.hash = n; };
function showPage(name) {
  let [p, sub = ''] = String(name).split('/');
  if (!PAGES.includes(p)) p = 'overview';
  page = p; subPage = sub;
  PAGES.forEach(n => { $('pg' + n[0].toUpperCase() + n.slice(1)).hidden = n !== p; });
  renderNav();
  window.scrollTo(0, 0);
  render();
}
function render() {
  if (page === 'overview') loadOverview();
  else if (page === 'roster') renderRoster();
  else if (page === 'tickets') Tickets.load();
  else if (page === 'team') renderTeam();
  else if (['leave', 'swaps', 'changes'].includes(page)) renderSwap();
  else if (page === 'settings') Settings.render(subPage);
  else if (page === 'info') loadNotices().then(renderNotices, e => toast(e.message));
}
document.addEventListener('click', e => { const b = e.target.closest('[data-page]'); if (b) go(b.dataset.page); });

/* ===== Übersicht ===== */
let ov = null;
const loadOverview = guard(async () => {
  renderOverview();
  const t = isoDate(new Date()), cl = me.config.features.checklists;
  const [sh, lists, tk] = await Promise.all([api('GET', `/api/shifts?from=${t}&to=${t}`), cl ? api('GET', '/api/checklists') : [], api('GET', '/api/tickets')]);
  ov = { sh, lists: lists.filter(c => c.active), tickets: tk };
  renderOverview();
});
function renderOverview() {
  if (!ov) { $('pgOverview').innerHTML = '<div class="none">Lädt …</div>'; return; }
  const open = ov.tickets.filter(t => t.status !== 'done'), high = open.filter(t => t.priority === 'high').length, drafts = pending.length;
  const todo = [
    [counts.tickets, 'ticket', '#2B65D9', plural(counts.tickets, 'neue Ticket-Nachricht', 'neue Ticket-Nachrichten'), 'tickets'], [leaves.pending.filter(l => l.type === 'sick').length, 'sick', '#C8322B', plural(leaves.pending.filter(l => l.type === 'sick').length, 'Krankmeldung', 'Krankmeldungen'), 'leave'],
    [leaves.pending.filter(l => l.type !== 'sick').length, 'sun', '#B26A00', plural(leaves.pending.filter(l => l.type !== 'sick').length, 'Urlaubsantrag', 'Urlaubsanträge'), 'leave'], [counts.swaps, 'swap', '#4B3FB0', plural(counts.swaps, 'Schichtanfrage', 'Schichtanfragen'), 'swaps'],
    [counts.changes, 'user', '#0A7C82', plural(counts.changes, 'Datenänderung', 'Datenänderungen'), 'changes'], [drafts, 'cal', '#5B6975', plural(drafts, 'Schicht nicht freigegeben', 'Schichten nicht freigegeben'), 'roster']
  ].filter(x => x[0]);
  const on = ov.sh.filter(s => !s.absence).sort(byStart), off = ov.sh.filter(s => s.absence && s.absence !== 'cancelled');
  const person = s => { const e = empById(s.userId); return e ? row({ tag: 'div', label: `<b>${esc(e.name)}</b>`, sub: [areaIn(e, s.area)?.name, e.profile.location].filter(Boolean).map(esc).join(' · '), right: s.absence ? absTag(s) : `<span class="num">${s.start} – ${s.end}</span>` }) : ''; };
  const free = openShifts.slice(0, 5);
  $('pgOverview').innerHTML = `<div class="toolbar"><h1>${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h1></div><div class="ovgrid">
    <div><h2>Zu erledigen</h2>${todo.length ? `<div class="group">${todo.map(([, ic, c, l, p]) => row({ ic, c, label: l, attr: `data-page="${p}"` })).join('')}</div>` : '<div class="none">Alles erledigt</div>'}
      <h2>Tickets</h2><div class="stats2"><button class="card" data-page="tickets"><b class="num">${open.length}</b><span>offen</span></button><button class="card" data-page="tickets"><b class="num">${high}</b><span>wichtig</span></button></div></div>
    <div><h2>Heute im Dienst</h2>${on.length ? `<div class="group">${on.map(person).join('')}</div>` : '<div class="none">Niemand eingetragen</div>'}${off.length ? `<h2>Abwesend</h2><div class="group">${off.map(person).join('')}</div>` : ''}</div>
    <div>${ov.lists.length ? `<h2>Checklisten heute</h2><div class="group">${ov.lists.map(c => { const n = c.items.filter(i => c.done[i.id]).length; return row({ label: esc(c.name), sub: esc(c.location), value: `${n} von ${c.items.length}`, attr: `data-clist="${c.id}"` }); }).join('')}</div>` : ''}
      <h2>Offene Schichten</h2>${free.length ? `<div class="group">${free.map(o => row({ label: `${shortDate(o.date)} <span class="num">${o.start} – ${o.end}</span>`, sub: esc([o.areaName, o.location].filter(Boolean).join(' · ')), value: o.requests.length ? plural(o.requests.length, 'Meldung', 'Meldungen') : '', attr: `data-opview="${o.id}"` })).join('')}</div>` : '<div class="none">Keine</div>'}</div></div>`;
}
$('pgOverview').addEventListener('click', e => {
  const o = e.target.closest('[data-opview]'), c = e.target.closest('[data-clist]');
  if (o) openOpen(openShifts.find(x => x.id === Number(o.dataset.opview)));
  if (c) { const l = ov.lists.find(x => x.id === Number(c.dataset.clist)); Sheet.open({ title: esc(l.name), body: `<div class="group">${l.items.map(i => { const d = l.done[i.id]; return `<div class="row" aria-checked="${!!d}"><span class="check">${icon('check')}</span><span class="rl">${esc(i.text)}${d ? `<small>${esc(d.name)} · ${ago(d.at)}</small>` : ''}</span></div>`; }).join('')}</div>` }); }
});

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
    ? `<div><b>${plural(here.length, 'Änderung', 'Änderungen')} nicht freigegeben</b><span>${parts.join(', ')}${other ? ` · andere Monate: ${other}` : ''}</span></div>
       <button class="btn primary" id="publish">Freigeben</button>`
    : `<div><b>${m} ist freigegeben</b>${other ? `<span>Andere Monate: ${plural(other, 'Änderung', 'Änderungen')} offen</span>` : ''}</div>`;
  if (here.length) $('publish').onclick = guard(async () => {
    if (!armed($('publish'), 'Für alle sichtbar machen?')) return;
    const r = await api('POST', '/api/publish', { from: a, to: b });
    await loadShifts();
    renderRoster();
    toast(`${plural(r.published, 'Änderung', 'Änderungen')} freigegeben.`);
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
    wrap.innerHTML = '<div class="none"><button class="btn primary" id="goTeam">Ersten Mitarbeiter anlegen</button></div>';
    $('goTeam').onclick = () => { go('team'); openEmp(null); };
    return;
  }
  const list = visibleEmps();
  const today = isoDate(new Date());
  const meta = [];
  for (let d = 1; d <= days; d++) {
    const wd = new Date(y, m, d).getDay(), k = key(y, m, d);
    meta[d] = { d, k, wd, cls: (wd === 0 || wd === 6 ? 'we' : '') + (k === today ? ' today' : '') };
  }
  wrap.classList.toggle('tablewrap', rosterMode === 'table');
  // Beim Öffnen eines Monats zu heute springen, danach die Position behalten
  const at = `${y}-${m}-${rosterMode}`, x = wrap.scrollLeft;
  wrap.innerHTML = rosterMode === 'list' ? rosterList(list, meta, days) : rosterTable(list, meta, days);
  const th = wrap.querySelector('thead .today');
  if (rosterMode === 'table') wrap.scrollLeft = wrap.dataset.at === at ? x : th ? th.offsetLeft - 300 : 0;
  wrap.dataset.at = at;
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
      (k >= isoDate(new Date()) ? `<button class="add" title="Offene Schicht" data-addopen="${k}" aria-label="Offene Schicht am ${d}. ${MONTHS[m]} anbieten">+</button>` : '') + '</td>';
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
  let h = quotas.length ? `<details class="quotas"><summary>Minijob: noch frei im ${MONTHS[view.getMonth()]}</summary>${quotas.map(([e, q]) =>
    `<div class="qrow${q.left < 0 ? ' over' : q.left < q.std ? ' warn' : ''}"><b>${esc(e.name)}</b><span class="num">${quotaText(q)}</span></div>`).join('')}</details>` : '';
  const now = isoDate(new Date()), cut = now.startsWith(meta[1].k.slice(0, 7)) && meta[1].k < now;
  h += cut ? '<details class="fold past"><summary>Frühere Tage</summary><div class="daylist">' : '<div class="daylist">';
  for (let d = 1; d <= days; d++) {
    const { k, wd, cls } = meta[d];
    if (cut && k === now) h += '</div></details><div class="daylist">';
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
/* Pause: Schalter blendet die beiden Felder ein und aus */
function setBrk(p, a, b) { $(p + 'BrkStart').value = a; $(p + 'BrkEnd').value = b; $(p + 'Brk').checked = !!a; $(p + 'BrkBox').hidden = !a; }
['s', 'o'].forEach(p => $(p + 'Brk').addEventListener('change', () => {
  const on = $(p + 'Brk').checked;
  if (on) { setBrk(p, D().brkStart || '12:00', D().brkEnd || '12:30'); } else setBrk(p, '', '');
  if (p === 's') preview();
}));
/* Vorlagen aus den Einstellungen */
function drawTpl(p) { $(p + 'Tpl').hidden = !me.config.templates.length; $(p + 'Tpl').innerHTML = me.config.templates.map((t, i) => `<button type="button" class="chipbtn" data-tpl="${i}">${esc(t.name)}</button>`).join(''); }
['s', 'o'].forEach(p => $(p + 'Tpl').addEventListener('click', e => {
  const b = e.target.closest('[data-tpl]'); if (!b) return;
  const t = me.config.templates[b.dataset.tpl];
  $(p + 'Start').value = t.start; $(p + 'End').value = t.end; setBrk(p, t.brkStart, t.brkEnd);
  if (p === 's') preview();
}));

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
  setBrk('s', s.brkStart, s.brkEnd);
  // Teilweise verfügbar und die Standardzeit passt nicht: Zeitfenster übernehmen
  if (av && av.status === 'part' && !availFits(av, { start: s.defStart, end: s.defEnd })) {
    $('sStart').value = av.start; $('sEnd').value = av.end;
    const c = calc({ start: av.start, end: av.end, brkStart: s.brkStart, brkEnd: s.brkEnd }, s);
    if (s.brkStart && c.brk === 0) setBrk('s', '', '');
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
    setBrk('s', shift.brkStart, shift.brkEnd); $('sNote').value = shift.note;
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
  drawTpl('s');
  $('sMsg').textContent = '';
  $('scrimShift').classList.add('open');
  preview();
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
  if (!e || !s.start || !s.end) { $('pvTotal').textContent = '–'; $('pvSub').textContent = 'Beginn und Ende eintragen.'; return; }
  const c = calc(s, e.profile.settings);
  $('pvTotal').textContent = eur.format(c.sum);
  let sub = ab && !ab.paid ? 'unbezahlt' : `${hm(c.paid)} · davon ${eur.format(c.bonus)} Zuschlag`;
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
    $('pvSub').textContent += ` · Monat ${eur.format(q.used)} von ${eur.format(q.limit)}`;
    if (q.left < 0) warns.push(`Damit liegt ${e.name} über der Minijob-Grenze.`);
  }
  if (warns.length) { warn.textContent = warns.join(' '); warn.hidden = false; }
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

/* Absagen: gilt sofort, die Schicht bleibt sichtbar, aber ohne Lohn */
$('sCancelShift').onclick = guard(async () => {
  const undo = shEdit.absence === 'cancelled';
  if (!armed($('sCancelShift'), undo ? 'Wirklich zurücknehmen?' : 'Wirklich absagen?')) return;
  await api(undo ? 'DELETE' : 'POST', `/api/shifts/${shEdit.id}/cancel`);
  await Promise.all([loadShifts(), loadSwaps()]);
  closeShift();
  renderRoster();
  toast(undo ? 'Absage zurückgenommen.' : 'Schicht abgesagt.');
});

/* Schichttausch: HR kann eine Schicht im Namen des Mitarbeiters anbieten */
function renderOfferBox() {
  const s = shEdit, box = $('sOfferBox');
  box.hidden = !s || !!s.absence || s.date < isoDate(new Date()) || s.draft === 'new' || !me.config.features.swap;
  if (box.hidden) return;
  box.innerHTML = s.offered
    ? `<p><b>Zum Tausch freigegeben</b>${s.offerNote ? `: „${esc(s.offerNote)}“` : ''}${s.swapTo ? `. ${esc(s.swapToName)} möchte übernehmen.` : '.'}</p>
       <div class="row"><button type="button" class="smallbtn" data-offend>Freigabe beenden</button></div>`
    : `<p><b>Kollegen anbieten</b></p>
       <div class="row"><input type="text" id="sOfferNote" maxlength="200" autocomplete="off" placeholder="Nachricht (freiwillig)" aria-label="Nachricht"><button type="button" class="smallbtn primary" data-offer>Anbieten</button></div>`;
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
const LV = { vacation: 'Urlaub', unpaid: 'Unbezahltes Frei', sick: 'Krankmeldung' };
const LVC = { vacation: 'abs-vacation', unpaid: 'abs-unpaid', sick: 'abs-sick' };
const lvRange = l => l.from === l.to ? shortDate(l.from) : `${shortDate(l.from)} – ${shortDate(l.to)}`;
const reqCard = (title, side, lines, acts) => `<div class="offer"><div class="otop"><div class="oinfo"><b>${title}</b>${lines.filter(Boolean).map(x => `<span>${x}</span>`).join('')}</div>${side}</div>${acts ? `<div class="obtn">${acts}</div>` : ''}</div>`;
const groupOr = (list, none) => list.length ? `<div class="group">${list.join('')}</div>` : `<div class="none">${none}</div>`;
const doneBox = (t, list) => list.length ? `<details class="fold done"><summary>${t}</summary><div class="group">${list.join('')}</div></details>` : '';
function renderLeaves() {
  $('lvPending').innerHTML = groupOr(leaves.pending.map(l => reqCard(esc(l.name), `<span class="tag ${LVC[l.type]}">${LV[l.type]}</span>`,
    [`<span class="num">${lvRange(l)} · ${plural(l.days, 'Tag', 'Tage')}</span>`, l.shifts ? `${plural(l.shifts, 'Schicht', 'Schichten')} betroffen` : '', l.note ? `„${esc(l.note)}“` : ''],
    `<input type="text" class="lvnote" data-lvnote="${l.id}" maxlength="300" placeholder="Antwort (freiwillig)" aria-label="Antwort">` + (l.type === 'sick'
      ? `<button class="smallbtn" data-lvno="${l.id}">Ablehnen</button><button class="smallbtn" data-lvok="${l.id}" data-abs="sick">Unbezahlt</button><button class="smallbtn primary" data-lvok="${l.id}" data-abs="sickcert">Bezahlt krank</button>`
      : `<button class="smallbtn" data-lvno="${l.id}">Ablehnen</button><button class="smallbtn primary" data-lvok="${l.id}">Genehmigen</button>`))), 'Keine offenen Anträge');
  $('lvDone').innerHTML = doneBox('Entschieden', leaves.decided.map(l => reqCard(esc(l.name), `<span class="pill ${l.status === 'approved' ? 'ok' : 'no'}">${l.status === 'approved' ? 'Genehmigt' : 'Abgelehnt'}</span>`,
    [`${LV[l.type]} · <span class="num" style="display:inline">${lvRange(l)}</span>`, `${esc(l.decidedBy)}${l.decidedAt ? ', ' + when(l.decidedAt) : ''}`, l.hrNote ? `„${esc(l.hrNote)}“` : ''])));
}
$('lvPending').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-lvok], [data-lvno]');
  if (!b) return;
  const ok = !!b.dataset.lvok, id = b.dataset.lvok || b.dataset.lvno;
  if (!ok && !armed(b, 'Wirklich ablehnen?')) return;
  const note = ($('lvPending').querySelector(`[data-lvnote="${id}"]`) || {}).value || '';
  b.disabled = true;
  try {
    const r = await api('POST', `/api/leave/${id}/${ok ? 'approve' : 'reject'}`, { note: note.trim(), absence: b.dataset.abs });
    toast(ok ? `Genehmigt.${r.shifts ? ` ${plural(r.shifts, 'Schicht', 'Schichten')} angepasst.` : ''}` : 'Antrag abgelehnt.');
  } finally {
    await Promise.all([loadShifts(), loadSwaps()]);
    renderSwap();
  }
}));

function renderSwap() {
  renderLeaves();
  const when2 = o => `${shortDate(o.date)} · <span class="num" style="display:inline">${o.start} – ${o.end}</span>`;
  const warnFor = (id, o) => { const av = avFor(id, o.date); return [av && !availFits(av, o) ? '<em class="warnmini">Nicht verfügbar gemeldet</em>' : '', shifts.some(s => s.userId === id && s.date === o.date) ? '<em class="warnmini">Hat an dem Tag schon einen Eintrag</em>' : '']; };
  $('swPending').innerHTML = groupOr(swaps.pending.map(o => reqCard(`${esc(o.fromName)} → ${esc(o.swapToName)}`, '', [when2(o), o.offerNote ? `„${esc(o.offerNote)}“` : '', ...warnFor(o.swapTo, o)],
    `<button class="smallbtn" data-reject="${o.id}">Ablehnen</button><button class="smallbtn primary" data-approve="${o.id}">Bestätigen</button>`)), 'Keine Tauschanfragen');
  $('opList').innerHTML = groupOr(openShifts.map(o => reqCard(when2(o), `<button class="smallbtn${o.requests.length ? ' primary' : ''}" data-opview="${o.id}">${o.requests.length ? 'Zuteilen' : 'Bearbeiten'}</button>`,
    [esc([o.areaName, o.location || 'Alle Standorte'].filter(Boolean).join(' · ')), o.requests.length ? `Gemeldet: ${o.requests.map(r => esc(r.name)).join(', ')}` : ''])), 'Keine offenen Schichten');
  $('pdRequests').innerHTML = groupOr(employees.filter(e => e.personalReq).map(e => `<div class="offer"><div class="otop"><div class="oinfo"><b>${esc(e.name)}</b></div><span class="muted small">${e.personalReqAt ? when(e.personalReqAt) : ''}</span></div><dl class="kv">${diffRows(e)}</dl>
    <div class="obtn"><button class="smallbtn" data-pdno="${e.id}">Ablehnen</button><button class="smallbtn primary" data-pdok="${e.id}">Übernehmen</button></div></div>`), 'Keine Datenänderungen');
  $('swOpen').innerHTML = swaps.open.length ? '<h2>Sucht Vertretung</h2>' + groupOr(swaps.open.map(o => reqCard(esc(o.fromName), `<button class="smallbtn" data-withdraw="${o.id}">Beenden</button>`, [when2(o), o.offerNote ? `„${esc(o.offerNote)}“` : '']))) : '';
  $('swDone').innerHTML = doneBox('Zuletzt getauscht', swaps.done.map(w => reqCard(`${esc(w.fromName)} → ${esc(w.toName)}`, '', [when2(w), `${when(w.at)}${w.byName ? ', ' + esc(w.byName) : ''}`])));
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
  if (!o && !settings.departments.length) return toast('Bitte zuerst eine Abteilung anlegen.');
  opEdit = o;
  const locs = settings.locations.map(l => l.name);
  $('oLoc').innerHTML = '<option value="">Alle Standorte</option>' + locs.map(l => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
  $('oArea').innerHTML = settings.departments.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
  $('opTitle').textContent = o ? 'Offene Schicht' : 'Neue offene Schicht';
  $('oDate').value = o ? o.date : date || isoDate(new Date());
  $('oDate').min = isoDate(new Date());
  $('oLoc').value = o ? o.location : locs.includes($('locFilter').value) ? $('locFilter').value : '';
  $('oArea').value = o && settings.departments.some(d => d.id === o.area) ? o.area : settings.departments[0].id;
  $('oStart').value = o ? o.start : D().defStart; $('oEnd').value = o ? o.end : D().defEnd;
  setBrk('o', o ? o.brkStart : D().brkStart, o ? o.brkEnd : D().brkEnd); drawTpl('o');
  $('oNote').value = o ? o.note : '';
  $('oSave').textContent = o ? 'Speichern' : 'Anbieten';
  $('oDelete').hidden = !o;
  disarm($('oDelete'));
  $('oMsg').textContent = '';
  renderApplicants();
  $('scrimOpen').classList.add('open');
}
const closeOpen = () => $('scrimOpen').classList.remove('open');
function renderApplicants() {
  const o = opEdit, box = $('opReqs');
  box.hidden = !o;
  if (!o) return;
  const sameMonth = o.date.slice(0, 7) === monthRange()[0].slice(0, 7);
  box.innerHTML = !o.requests.length
    ? '<p>Noch keine Meldungen</p>'
    : `<p><b>${plural(o.requests.length, 'Mitarbeiter hat', 'Mitarbeiter haben')} sich gemeldet:</b></p><div class="applist">${o.requests.map(r => {
      const e = empById(r.userId), warns = [];
      if (e && sameMonth) {
        const av = avFor(e.id, o.date);
        if (av && !availFits(av, o)) warns.push('nicht verfügbar gemeldet');
        if (shifts.some(x => x.userId === e.id && x.date === o.date)) warns.push('hat an dem Tag schon einen Eintrag');
        const q = quota(e, calc(o, e.profile.settings).sum, null, o.date.slice(0, 7));
        if (q) warns.push(q.left < 0 ? `danach ${eur.format(-q.left)} über der Minijob-Grenze` : `danach noch ${eur.format(q.left)} bis zur Grenze`);
      }
      return `<div class="cand"><span><b>${esc(r.name)}</b><small class="muted">gemeldet ${when(r.at)}</small>${warns.map(w => `<small class="${w.startsWith('danach noch') ? 'muted' : 'warnmini'}">${esc(w)}</small>`).join('')}</span><button type="button" class="smallbtn primary" data-assign="${r.userId}">Zuteilen</button></div>`;
    }).join('')}</div>`;
}
$('opReqs').addEventListener('click', guard(async ev => {
  const b = ev.target.closest('[data-assign]');
  if (!b || !armed(b, 'Wirklich zuteilen?')) return;
  b.disabled = true;
  try {
    await api('POST', `/api/open-shifts/${opEdit.id}/assign`, { userId: Number(b.dataset.assign) });
    closeOpen();
    toast('Zugeteilt.');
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
    toast(opEdit ? 'Gespeichert.' : 'Offene Schicht angeboten.');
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
  const q = $('teamSearch').value.trim().toLowerCase(), list = employees.filter(e => !q || `${e.name} ${e.username} ${e.profile.location}`.toLowerCase().includes(q));
  $('teamSearch').hidden = employees.length < 6;
  $('teamTable').innerHTML = list.length ? `<div class="group">${list.map(e => `<button class="row" data-emp="${e.id}"><span class="avatar s">${esc(initials(e.name))}</span><span class="rl"><b>${esc(e.name)}</b><small>${[kindName(e.profile.kind), e.profile.location].filter(Boolean).map(esc).join(' · ')}</small></span>${e.personalReq ? '<span class="pill wait">Datenänderung</span>' : e.mustChange ? '<span class="pill">Startpasswort</span>' : ''}<span class="rv num">${eur.format(e.profile.settings.wage)}</span>${chev}</button>`).join('')}</div>` : `<div class="none">${q ? 'Nichts gefunden' : 'Noch keine Mitarbeiter'}</div>`;
}
$('teamSearch').addEventListener('input', renderTeam);
$('teamTable').addEventListener('click', e => {
  const b = e.target.closest('[data-emp]');
  if (b) openEmp(empById(Number(b.dataset.emp)));
});
$('teamAdd').onclick = () => openEmp(null);

let eEdit = null, eAreas = [], userTouched = false;

/* Abteilungen zum Ankreuzen, aus den zentralen Einstellungen */
function renderAreas() {
  $('eAreas').innerHTML = settings.departments.map(d => {
    return `<button type="button" class="chipbtn" data-area="${esc(d.id)}" aria-pressed="${eAreas.includes(d.id)}">${esc(d.name)}</button>`;
  }).join('');
}
$('eAreas').addEventListener('click', e => {
  const b = e.target.closest('[data-area]');
  if (!b) return;
  const v = b.dataset.area;
  eAreas = eAreas.includes(v) ? eAreas.filter(x => x !== v) : [...eAreas, v];
  renderAreas();
});
$('eKind').onchange = () => { $('eLimitWrap').hidden = $('eKind').value !== 'minijob'; };
$('eName').addEventListener('input', () => { if (!eEdit && !userTouched) $('eUser').value = slug($('eName').value); });
$('eUser').addEventListener('input', () => { userTouched = true; });

function openEmp(e) {
  eEdit = e; userTouched = false;
  const lf = $('locFilter').value;
  const p = e ? e.profile : { kind: 'minijob', location: lf, settings: D(), areas: settings.departments.slice(0, 1) };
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
  $('eAccess').hidden = !e;
  fillPersonal(e ? e.personal : {});
  showPdReq(e);
  document.querySelectorAll('#empForm details').forEach(d => { d.open = !e && d.id === 'fWage'; });
  $('eDelete').hidden = !e;
  disarm($('eDelete')); disarm($('eReset'));
  $('eMsg').textContent = '';
  renderAreas();
  $('scrimEmp').classList.add('open');
  if (!e) $('eName').focus();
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
  if (!eAreas.length) return msg('Bitte mindestens eine Abteilung wählen.');
  const brkStart = $('eBrkStart').value, brkEnd = $('eBrkEnd').value;
  if (!!brkStart !== !!brkEnd) return msg('Standard-Pause: bitte von und bis ausfüllen oder beide leeren.');
  const body = {
    name, username,
    profile: {
      kind: $('eKind').value, location: $('eLoc').value.trim(),
      settings: {
        wage: numVal('eWage', D().wage), pct: numVal('ePct', D().pct),
        from: $('eFrom').value || D().from, to: $('eTo').value || D().to, limit: numVal('eLimit', D().limit),
        brkStart, brkEnd, defStart: $('eDefStart').value || D().defStart, defEnd: $('eDefEnd').value || D().defEnd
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
  if (!armed($('eReset'), 'Wirklich zurücksetzen?')) return;
  const r = await api('POST', `/api/employees/${eEdit.id}/password`);
  closeEmp();
  showCreds([{ name: eEdit.name, username: eEdit.username, password: r.password }]);
  await loadEmployees();
  render();
});

/* ===== Zugangsdaten ===== */
function showCreds(list) {
  $('crTitle').textContent = list.length === 1 ? `Zugangsdaten für ${list[0].name}` : 'Zugangsdaten';
  $('crText').textContent = `Adresse: ${location.origin}\n\n` +
    list.map(x => `${x.name}\nBenutzername: ${x.username}\nStartpasswort: ${x.password}`).join('\n\n');
  $('scrimCred').classList.add('open');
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

document.querySelectorAll('[data-x]').forEach(b => { b.innerHTML = icon('x'); b.onclick = () => b.closest('.scrim').classList.remove('open'); });
$('prev').innerHTML = icon('back'); $('next').innerHTML = icon('chev');
/* Fenster schließen: Hintergrund oder Escape (Zugangsdaten nur über „Fertig“) */
['scrimShift', 'scrimEmp', 'scrimOpen'].forEach(id => $(id).addEventListener('mousedown', e => { if (e.target === $(id)) $(id).classList.remove('open'); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeShift(); closeEmp(); closeOpen(); } });

window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));

/* Neue Verfügbarkeiten und Tausche holen, wenn die Seite wieder sichtbar wird */
document.addEventListener('visibilitychange', guard(async () => {
  if (document.hidden || !me || document.querySelector('.scrim.open') || page === 'settings' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  await Promise.all([loadEmployees(), loadShifts()]);
  await loadSwaps();
  render();
}));

(async () => {
  try {
    me = await api('GET', '/api/me');
    if (me.role !== 'hr' || me.mustChange) { location.href = '/'; return; }
    Theme.accent(me.config.accent); $('brandName').textContent = me.config.name; $('meAv').textContent = initials(me.name);
    await Promise.all([loadEmployees(), loadShifts(), loadHr(), loadSettings()]);
    await loadSwaps();
    showPage(location.hash.slice(1));
    Tickets.badge();
  } catch (e) { toast(e.message); }
})();

/* ===== Mitteilungen ===== */
async function loadNotices() { notices = await api('GET', '/api/notices'); }
function renderNotices() {
  const today = isoDate(new Date());
  $('nList').innerHTML = notices.length ? notices.map(n => {
    const state = n.ends && n.ends < today ? 'Abgelaufen' : n.starts && n.starts > today ? `Ab ${deDate(n.starts)}` : '';
    return `<article class="card info" style="margin:0"><div class="nhead"><b>${esc(n.title)}</b><span class="chips" style="gap:5px">${n.level === 'important' ? '<span class="pill high">Wichtig</span>' : ''}${n.pinned ? '<span class="pill">Angepinnt</span>' : ''}${state ? `<span class="pill wait">${state}</span>` : ''}</span></div>${n.body ? `<p>${nl(n.body)}</p>` : ''}
      <small>${esc(n.location || 'Alle Standorte')} · ${esc(n.createdBy)}${n.ends && !state ? ` · bis ${deDate(n.ends)}` : ''}</small>
      <div class="obtn"><button class="linkbtn small" data-nread="${n.id}">Gelesen: ${n.readers.length} von ${n.audience}</button><span class="grow"></span><button class="smallbtn" data-npin="${n.id}">${n.pinned ? 'Lösen' : 'Anpinnen'}</button><button class="smallbtn" data-nedit="${n.id}">Bearbeiten</button></div></article>`;
  }).join('') : '<div class="none">Noch keine Mitteilungen</div>';
}
function noticeSheet(n) {
  const locs = settings.locations.map(l => l.name), sw = (id, l, on) => `<label class="row"><span class="rl">${l}</span><input type="checkbox" class="switch" name="${id}"${on ? ' checked' : ''}></label>`;
  const el = Sheet.open({
    title: n ? 'Mitteilung bearbeiten' : 'Neue Mitteilung',
    body: `<div class="fields"><label class="full">Titel<input type="text" name="title" maxlength="120" value="${esc(n ? n.title : '')}"></label><label class="full">Text<textarea name="body" rows="4" maxlength="2000">${esc(n ? n.body : '')}</textarea></label>
      <label class="full">Für<select name="loc"><option value="">Alle Standorte</option>${locs.map(l => `<option${n && n.location === l ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label>Anzeigen ab<input type="date" name="starts" value="${n ? n.starts : ''}"></label><label>Anzeigen bis<input type="date" name="ends" value="${n ? n.ends : ''}"></label></div>
      <div class="group">${sw('important', 'Wichtig', n && n.level === 'important')}${sw('pinned', 'Anpinnen', n && n.pinned)}${n ? sw('reset', 'Allen erneut anzeigen', false) : ''}</div>${n ? '<button type="button" class="smallbtn danger" data-ndel style="align-self:flex-start">Löschen</button>' : ''}`,
    foot: saveFoot(n ? 'Speichern' : 'Veröffentlichen'),
    click: guard(async e => {
      const b = e.target.closest('[data-ndel]');
      if (!b || !armed(b, 'Wirklich löschen?')) return;
      await api('DELETE', `/api/notices/${n.id}`); Sheet.close(); await loadNotices(); renderNotices(); toast('Gelöscht.');
    }),
    submit: async () => {
      const f = el.elements, body = { title: f.title.value.trim(), body: f.body.value.trim(), level: f.important.checked ? 'important' : 'info', location: f.loc.value, starts: f.starts.value, ends: f.ends.value, pinned: f.pinned.checked, resetReads: !!(f.reset && f.reset.checked) };
      if (!body.title) throw new Error('Bitte einen Titel eintragen.');
      await api(n ? 'PUT' : 'POST', n ? `/api/notices/${n.id}` : '/api/notices', body);
      Sheet.close(); await loadNotices(); renderNotices(); toast(n ? 'Gespeichert.' : 'Veröffentlicht.');
    }
  });
}
$('nNew').onclick = () => noticeSheet(null);
$('nList').addEventListener('click', guard(async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const n = notices.find(x => x.id === Number(b.dataset.npin || b.dataset.nedit || b.dataset.nread));
  if (b.dataset.nedit) noticeSheet(n);
  else if (b.dataset.nread) Sheet.open({ title: 'Gelesen von', body: n.readers.length ? `<div class="group">${n.readers.map(r => `<div class="row"><span class="rl">${esc(r)}</span></div>`).join('')}</div>` : '<p class="note">Noch niemand</p>' });
  else { await api('POST', `/api/notices/${n.id}/pin`, { pinned: !n.pinned }); await loadNotices(); renderNotices(); }
}));

async function loadSettings() { settings = await api('GET', '/api/settings'); }
