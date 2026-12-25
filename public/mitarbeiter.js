/* Mitarbeiter-App: Start, Schichten, Anfragen, Profil */
let me = null, page = '';
let view = new Date(); view.setDate(1);
let yearSel = view.getFullYear();
let cache = {}, avCache = {};         // Jahr -> Schichten, 'JJJJ-MM' -> { Datum: Angabe }
let upcoming = [], offers = [], openShifts = [], notices = [], myLeave = [], team = [], lists = [], ticketN = 0;
const expanded = new Set();

const S = () => me.profile.settings;
const F = k => me.config.features[k];
const isMini = () => me.profile.kind === 'minijob';
const areaOf = id => me.profile.areas.find(a => a.id === id);
const byTime = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);
const ym = () => `${view.getFullYear()}-${pad(view.getMonth() + 1)}`;
const today = () => isoDate(new Date());
const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
const endOf = s => { const d = new Date(`${s.date}T${s.end}`); if (s.end <= s.start) d.setDate(d.getDate() + 1); return d; };
const time = s => `${s.start} – ${s.end}`;
const dayName = d => d === today() ? 'Heute' : d === plusDays(1) ? 'Morgen' : longDate(d);
const areaTag = o => o.areaName ? tag({ name: o.areaName, c: o.areaColor }) : '';

/* ===== Seiten: Haupttab, Unterseiten und Rücksprung ===== */
const P = {
  start: { nav: 'start' }, cal: { nav: 'shifts', title: 'Schichten' }, avail: { nav: 'shifts', title: 'Schichten' }, swap: { nav: 'shifts', title: 'Schichten' },
  tickets: { nav: 'requests', title: 'Anfragen' }, leave: { nav: 'requests', title: 'Anfragen' }, profile: { nav: 'profile', title: 'Profil' },
  info: { nav: 'start', title: 'Mitteilungen', back: 'start' }, earn: { nav: 'start', title: 'Verdienst', back: 'start' }, year: { nav: 'start', title: 'Verdienst', back: 'start' },
  personal: { nav: 'profile', title: 'Persönliche Daten', back: 'profile', form: true }, bank: { nav: 'profile', title: 'Bankverbindung', back: 'profile', form: true },
  contract: { nav: 'profile', title: 'Arbeitsvertrag', back: 'profile' }, export: { nav: 'profile', title: 'Übersicht herunterladen', back: 'profile', form: true },
  sync: { nav: 'profile', title: 'Kalender-Abo', back: 'profile' }, contacts: { nav: 'profile', title: 'Kontakte', back: 'profile' },
  security: { nav: 'profile', title: 'Passwort & Sicherheit', back: 'profile', form: true }
};
const allowed = n => P[n] && !((n === 'avail' && !F('availability')) || (n === 'swap' && !F('swap') && !F('open')) || (n === 'tickets' && !F('tickets'))
  || (n === 'leave' && !F('leave') && !F('sick') && !myLeave.length) || (['earn', 'year', 'export'].includes(n) && !F('earnings')) || (n === 'sync' && !F('calendar')) || (n === 'contacts' && !me.config.contacts.length));
const TABS = {
  shifts: [['cal', 'Kalender'], ['avail', 'Verfügbar'], ['swap', 'Tauschen']],
  requests: [['tickets', 'Tickets'], ['leave', 'Urlaub & Krank']],
  earn: [['earn', 'Monat'], ['year', 'Jahr']]
};
const leaveTab = () => F('leave') && F('sick') ? 'Urlaub & Krank' : F('sick') ? 'Krankmeldung' : 'Urlaub & Frei';
let from = '';                         // Seite, von der aus eine Unterseite geöffnet wurde
const go = n => {
  if (P[n]?.back && P[page] && !P[page].back) from = page;
  if (location.hash.slice(1) === n) show(n); else location.hash = n;
};
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

function show(n) {
  if (!allowed(n)) n = 'start';
  page = n;
  window.scrollTo(0, 0);
  if (n === 'tickets') Tickets.load();
  render();
  loadPage();
}
/* Daten für den gewählten Monat bzw. das Jahr nachladen */
const loadPage = guard(async () => {
  const y = page === 'year' ? yearSel : view.getFullYear(), at = page;
  const need = !cache[y] || (page === 'avail' && !avCache[ym()]);
  if (!need) return;
  await Promise.all([ensureYear(y), page === 'avail' ? ensureAvail() : null]);
  if (at === page) render();
});

/* ===== Laden ===== */
async function ensureYear(y) { if (!cache[y]) cache[y] = await api('GET', `/api/me/shifts?from=${y}-01-01&to=${y}-12-31`); }
async function ensureAvail(force) {
  const k = ym();
  if (avCache[k] && !force) return;
  const list = await api('GET', `/api/me/availability?from=${k}-01&to=${k}-31`);
  avCache[k] = Object.fromEntries(list.map(a => [a.date, a]));
}
async function refresh() {
  me = await api('GET', '/api/me');
  if (me.role !== 'emp' || me.mustChange) { location.href = '/'; return; }
  Theme.accent(me.config.accent); document.title = me.config.name;
  const y = view.getFullYear(), yn = new Date().getFullYear(), years = [...new Set([y, yn, yearSel])];
  const opt = (f, u) => F(f) ? api('GET', u) : [];
  const [up, of, op, no, lv, tm, cl, ...ys] = await Promise.all([
    api('GET', `/api/me/shifts?from=${plusDays(-1)}&to=${plusDays(60)}`), opt('swap', '/api/me/offers'), opt('open', '/api/me/open-shifts'),
    api('GET', '/api/me/notices'), api('GET', '/api/me/leave'), opt('team', `/api/me/team?from=${plusDays(-1)}&to=${plusDays(45)}`), opt('checklists', '/api/me/checklists'),
    ...years.map(v => api('GET', `/api/me/shifts?from=${v}-01-01&to=${v}-12-31`))
  ]);
  upcoming = up.filter(s => endOf(s) > new Date()).sort(byTime); offers = of; openShifts = op; notices = no; myLeave = lv; team = tm; lists = cl;
  cache = Object.fromEntries(years.map((v, i) => [v, ys[i]]));
  avCache = {};
  if (page === 'avail') await ensureAvail();
  if (F('tickets')) Tickets.badge();
}
Tickets.onBadge = n => { ticketN = n; renderNav(); renderTabs(); };

/* ===== Rahmen ===== */
const swapN = () => offers.filter(o => o.swapTo !== me.id).length + openShifts.filter(o => !o.requested).length;
const unread = () => notices.filter(n => !n.read);
const bdg = n => n ? `<span class="badge">${n}</span>` : '';
function renderNav() {
  if (!me) return;
  const first = g => TABS[g].map(t => t[0]).find(allowed);
  const items = [['start', 'home', 'Start', 0, 'start'], ['shifts', 'cal', 'Schichten', swapN(), 'cal'], ['requests', 'inbox', 'Anfragen', ticketN, first('requests')], ['profile', 'user', 'Profil', 0, 'profile']].filter(i => i[4]);
  $('nav').innerHTML = items.map(([k, ic, l, n, to]) => `<button class="navitem" data-go="${to}" aria-current="${k === (P[page] || {}).nav ? 'page' : 'false'}">${icon(ic)}${l}${bdg(n)}</button>`).join('');
}
function renderTabs() {
  if (!me || !P[page]) return;
  const t = (TABS[page === 'year' ? 'earn' : page] || TABS[P[page].nav] || []).filter(x => allowed(x[0]));
  const on = t.length > 1 && t.some(x => x[0] === page);
  $('tabs').hidden = !on;
  $('tabs').innerHTML = on ? t.map(([k, l]) => `<button role="tab" data-go="${k}" aria-selected="${k === page}">${k === 'leave' ? leaveTab() : l}${bdg(k === 'swap' ? swapN() : k === 'tickets' ? ticketN : 0)}</button>`).join('') : '';
}
function render() {
  const p = P[page];
  $('tline').classList.toggle('sub', !!p.back);
  $('back').hidden = !p.back; $('back').innerHTML = icon('back');
  $('title').textContent = page === 'start' ? `Hallo ${me.name.split(' ')[0]}` : p.title;
  $('bell').hidden = page === 'info'; $('bell').innerHTML = icon('bell') + bdg(unread().length);
  renderNav(); renderTabs();
  $('ticketView').hidden = page !== 'tickets'; $('view').hidden = page === 'tickets';
  if (page !== 'tickets') $('view').innerHTML = VIEW[page]();
}
$('back').onclick = () => go(from || P[page].back);
$('bell').onclick = () => go('info');
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (!b) return;
  // Unterreiter ersetzen den Verlauf, damit „Zurück“ die Seite verlässt
  if (b.closest('#tabs')) { history.replaceState(null, '', '#' + b.dataset.go); show(b.dataset.go); } else go(b.dataset.go);
});
const monthbar = (label, unit) => `<div class="monthbar"><button class="iconbtn" data-move="-1" aria-label="${unit} zurück">${icon('back')}</button><b>${label}</b><button class="iconbtn" data-move="1" aria-label="${unit} vor">${icon('chev')}</button></div>`;
const monthName = () => `${MONTHS[view.getMonth()]} ${view.getFullYear()}`;

/* ===== Bausteine ===== */
const dateBox = d => { const x = new Date(d + 'T00:00'); return `<span class="date"><small>${WD[x.getDay()]}</small><b>${x.getDate()}</b></span>`; };
function shiftRow(s, dateLabel) {
  const c = calc(s, S()), fut = isPlanned(s), a = areaOf(s.area);
  const extra = [s.offered ? (s.swapTo ? 'Tausch angefragt' : 'Zum Tausch frei') : '', s.note ? 'Notiz' : ''].filter(Boolean).join(' · ');
  return `<button class="row" data-day="${s.date}">${dateBox(s.date)}<span class="rl"><b class="num">${time(s)}</b><small>${[dateLabel, a ? esc(a.name) : '', extra].filter(Boolean).join(' · ')}</small></span>${absOf(s) ? absTag(s) : F('earnings') ? `<span class="amt num${fut ? ' soft' : ''}">${eur.format(c.sum)}</span>` : ''}</button>`;
}
function monthSums(y, m) {
  const pre = `${y}-${pad(m + 1)}-`, list = (cache[y] || []).filter(s => s.date.startsWith(pre)).sort(byTime);
  const r = { list, sum: 0, plan: 0, paid: 0, bonus: 0, worked: 0, planned: 0 };
  list.forEach(s => {
    const c = calc(s, S());
    if (isPlanned(s)) { r.plan += c.sum; if (!s.absence) r.planned++; } else { r.sum += c.sum; r.paid += c.paid; r.bonus += c.bonus; if (!s.absence) r.worked++; }
  });
  return r;
}
function moneyBar(r) {
  if (!isMini() || !(S().limit > 0)) return '';
  const a = r.sum / S().limit * 100, b = (r.sum + r.plan) / S().limit * 100, cls = b > 100 ? 'over' : b >= 90 ? 'warn' : '';
  return `<div class="bar"><i class="soft ${cls}" style="width:${Math.min(b, 100)}%"></i><i class="${cls}" style="width:${Math.min(a, 100)}%"></i></div>`;
}
const limitText = r => { const left = S().limit - r.sum - r.plan; return left < 0 ? `${eur.format(-left)} über der Grenze` : `noch ${eur.format(left)} bis zur Grenze`; };
const mates = s => team.filter(t => t.date === s.date && toMin(t.start) < (s.end <= s.start ? 1440 : toMin(s.end)) && (t.end <= t.start || toMin(t.end) > toMin(s.start)));
function until(s) {
  const m = Math.round((startOf(s) - new Date()) / 6e4);
  if (m <= 0) return 'läuft gerade';
  return m < 60 ? `in ${m} Min.` : m < 1440 ? `in ${Math.round(m / 60)} Std.` : `in ${plural(Math.ceil((new Date(s.date + 'T00:00') - new Date(today() + 'T00:00')) / 864e5), 'Tag', 'Tagen')}`;
}

/* ===== Ansichten ===== */
const VIEW = {
  start() {
    const next = upcoming.find(s => !s.absence), un = unread();
    const quick = [F('sick') && ['sick', 'Krank melden', 'data-act="sick"'], F('leave') && ['sun', 'Urlaub', 'data-act="vacation"'], F('tickets') && ['ticket', 'Ticket', 'data-act="ticket"'], F('availability') && ['clock', 'Verfügbar', 'data-go="avail"']].filter(Boolean);
    const now = new Date(), r = monthSums(now.getFullYear(), now.getMonth()), rest = upcoming.filter(s => s !== next).slice(0, 3);
    const on = next ? mates(next) : [];
    return un.map(noticeCard).join('')
      + (next ? `<button class="hero" data-day="${next.date}"><small>${[dayName(next.date), next.date === plusDays(1) ? '' : until(next)].filter(Boolean).join(' · ')}</small><b class="num">${time(next)}</b><span>${[areaOf(next.area)?.name, me.profile.location].filter(Boolean).map(esc).join(' · ')}</span>${on.length ? `<span class="team">Mit ${on.map(t => esc(t.name.split(' ')[0])).join(', ')}</span>` : ''}</button>`
        : '<div class="hero"><small>Nächste Schicht</small><b>Nichts geplant</b></div>')
      + (quick.length ? `<div class="quick">${quick.map(([ic, l, a]) => `<button ${a}>${icon(ic)}${l}</button>`).join('')}</div>` : '<div style="height:14px"></div>')
      + (F('earnings') ? `<button class="card money" data-go="earn"><span class="top"><span>${MONTHS[now.getMonth()]}</span><b class="num">${eur.format(r.sum)}</b></span>${moneyBar(r) || '<div style="height:6px"></div>'}<small class="num">${[r.plan ? `+ ${eur.format(r.plan)} geplant` : '', isMini() ? limitText(r) : ''].filter(Boolean).join(' · ') || plural(r.worked, 'Schicht', 'Schichten')}</small></button>` : '')
      + (lists.length ? `<h2>Checklisten</h2><div class="group">${lists.map(c => { const n = c.items.filter(i => c.done[i.id]).length; return row({ ic: n === c.items.length ? 'check' : 'list', c: n === c.items.length ? '#17803D' : '#5B6975', label: esc(c.name), value: `${n} von ${c.items.length}`, attr: `data-list="${c.id}"` }); }).join('')}</div>` : '')
      + (swapN() ? `<h2>Zu vergeben</h2><div class="group">${row({ ic: 'swap', c: '#C77700', label: plural(swapN(), 'freie Schicht', 'freie Schichten'), attr: 'data-go="swap"' })}</div>` : '')
      + (rest.length ? `<h2>Danach</h2><div class="group">${rest.map(s => shiftRow(s)).join('')}</div>` : '');
  },
  info() {
    const all = notices.slice().sort((a, b) => (b.pinned - a.pinned) || (a.read - b.read) || b.id - a.id);
    return all.length ? `<div class="stack">${all.map(n => `<article class="card info" style="margin:0"><div class="nhead"><b>${esc(n.title)}</b><span>${n.level === 'important' ? '<span class="pill high">Wichtig</span> ' : ''}${n.pinned ? '<span class="pill">Angepinnt</span>' : ''}</span></div>${n.body ? `<p>${nl(n.body)}</p>` : ''}<small>${esc(n.createdBy)} · ${ago(n.updatedAt)}${n.ends ? ` · bis ${deDate(n.ends)}` : ''}</small>${n.read ? '' : `<button class="linkbtn" data-read="${n.id}">Gelesen</button>`}</article>`).join('')}</div>` : '<div class="none">Keine Mitteilungen</div>';
  },
  cal() {
    const y = view.getFullYear(), m = view.getMonth(), { list } = monthSums(y, m), off = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    let g = '<div></div>'.repeat(off);
    for (let d = 1; d <= days; d++) {
      const k = key(y, m, d), here = list.filter(s => s.date === k), a = here[0], c = a && col(areaOf(a.area)), ab = absOf(a);
      const chip = a ? (ab ? `<span class="t abs-${a.absence}">${ab.short}</span>` : `<span class="t num" style="background:${c.bg};color:${c.fg}">${a.start}</span>`) : '';
      g += a ? `<button class="day${k === today() ? ' today' : ''}" data-day="${k}" aria-label="${longDate(k)}, ${here.map(time).join(', ')}"><span class="d">${d}</span>${chip}</button>` : `<div class="day${k === today() ? ' today' : ''}"><span class="d">${d}</span></div>`;
    }
    return monthbar(monthName(), 'Monat') + `<section class="card cal"><div class="dow">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<div>${w}</div>`).join('')}</div><div class="grid">${g}</div></section>`
      + `<div style="height:14px"></div>` + (list.length ? `<div class="group">${list.map(s => shiftRow(s)).join('')}</div>` : `<div class="none">${cache[y] ? 'Keine Schichten' : 'Lädt …'}</div>`);
  },
  avail() {
    const y = view.getFullYear(), m = view.getMonth(), days = new Date(y, m + 1, 0).getDate(), av = avCache[ym()], min = plusDays(me.config.rules.availNotice);
    if (!av) return monthbar(monthName(), 'Monat') + '<div class="none">Lädt …</div>';
    const shifts = (cache[y] || []).filter(s => s.date.startsWith(ym()));
    let h = '', open = 0;
    for (let d = 1; d <= days; d++) {
      const k = key(y, m, d), a = av[k], lock = k < min, wd = new Date(y, m, d).getDay(), sh = shifts.filter(s => s.date === k);
      if (k < today()) continue;
      if (!lock && !a) open++;
      h += `<div class="avrow${wd % 6 === 0 ? ' we' : ''}" data-date="${k}"><div class="avhead"><div class="avday"><b>${WD[wd]}, ${d}.</b>${sh.length ? `<small class="num">${sh.map(s => absOf(s) ? absOf(s).name : `Schicht ${s.start}`).join(', ')}</small>` : ''}</div>
        <div class="seg" role="group" aria-label="${longDate(k)}">${[['full', 'Ja'], ['part', 'Teils'], ['none', 'Nein']].map(([st, l]) => `<button type="button" data-st="${st}" aria-pressed="${!!a && a.status === st}"${lock ? ' disabled' : ''}>${l}</button>`).join('')}</div></div>
        ${a && (a.status === 'part' || a.note || expanded.has(k)) ? `<div class="avmore">${a.status === 'part' ? `<input type="time" data-f="start" aria-label="Von" value="${a.start}"${lock ? ' disabled' : ''}><input type="time" data-f="end" aria-label="Bis" value="${a.end}"${lock ? ' disabled' : ''}>` : ''}<input class="full" type="text" data-f="note" maxlength="200" aria-label="Notiz" placeholder="Notiz" value="${esc(a.note)}"${lock ? ' disabled' : ''}></div>` : a && !lock ? '<button type="button" class="linkbtn small" data-note>Notiz hinzufügen</button>' : ''}</div>`;
    }
    return monthbar(monthName(), 'Monat') + (h ? `${open ? `<div class="group" style="margin-bottom:14px"><div class="row"><span class="rl">${plural(open, 'Tag', 'Tage')} offen</span><button class="smallbtn" data-bulk="full">Alle Ja</button><button class="smallbtn" data-bulk="none">Alle Nein</button></div></div>` : ''}<div class="group">${h}</div>` : '<div class="none">Dieser Monat ist vorbei</div>');
  },
  swap() {
    const card = (o, who, note, btn) => { const c = calc(o, S()); return `<div class="offer"><div class="otop">${dateBox(o.date)}<div class="oinfo"><b class="num">${time(o)}</b> ${areaTag(o)}${who ? `<span>${who}</span>` : ''}${note ? `<span>„${esc(note)}“</span>` : ''}</div>${F('earnings') ? `<span class="amt num">${eur.format(c.sum)}</span>` : ''}</div><div class="obtn">${btn}</div></div>`; };
    const free = openShifts.map(o => card(o, esc(o.location), o.note, o.requested ? `<span class="pill wait">Gemeldet</span><button class="linkbtn" data-unopen="${o.id}">Zurückziehen</button>` : `<button class="smallbtn primary" data-open="${o.id}">Übernehmen</button>`))
      .concat(offers.map(o => card(o, `von ${esc(o.fromName)}`, o.offerNote, o.swapTo === me.id ? `<span class="pill wait">Angefragt</span><button class="linkbtn" data-untake="${o.id}">Zurückziehen</button>` : `<button class="smallbtn primary" data-take="${o.id}">Übernehmen</button>`)));
    const mine = F('swap') ? upcoming.filter(s => !s.absence && s.date >= today()) : [];
    return `<h2>Zu vergeben</h2>${free.length ? `<div class="group">${free.join('')}</div>` : '<div class="none">Gerade keine freien Schichten</div>'}`
      + (mine.length ? `<h2>Meine Schichten</h2><div class="group">${mine.map(s => `<div class="row">${dateBox(s.date)}<span class="rl"><b class="num">${time(s)}</b><small>${s.offered ? (s.swapTo ? `${esc(s.swapToName)} möchte übernehmen` : 'Zum Tausch frei') : esc(areaOf(s.area)?.name || '')}</small></span>${s.offered ? `<button class="smallbtn" data-unoffer="${s.id}">Zurücknehmen</button>` : `<button class="smallbtn" data-offer="${s.id}">Abgeben</button>`}</div>`).join('')}</div>` : '');
  },
  leave() {
    const ST = { pending: ['Offen', 'wait'], approved: ['Genehmigt', 'ok'], rejected: ['Abgelehnt', 'no'], cancelled: ['Zurückgezogen', ''] };
    const IC = { vacation: ['sun', '#D98A00'], unpaid: ['cal', '#5B6975'], sick: ['sick', '#C8322B'] };
    return `<div class="actions" style="margin:4px 0 14px">${F('leave') ? `<button class="btn primary" data-act="vacation">${icon('plus')}Antrag</button>` : ''}${F('sick') ? `<button class="btn" data-act="sick" style="background:var(--card)">${icon('sick')}Krank melden</button>` : ''}</div>`
      + (myLeave.length ? `<div class="group">${myLeave.map(l => { const [t, c] = l.type === 'sick' && l.status === 'approved' ? ['Bestätigt', 'ok'] : ST[l.status] || ['', ''], [ic, cc] = IC[l.type]; return `<div class="row"><span class="ic" style="--c:${cc}">${icon(ic)}</span><span class="rl">${LEAVE[l.type]}<small class="num">${span(l)} · ${plural(l.days, 'Tag', 'Tage')}</small>${l.hrNote ? `<small>Antwort: ${esc(l.hrNote)}</small>` : ''}${l.status === 'pending' ? `<button class="linkbtn small" data-lvcancel="${l.id}">Zurückziehen</button>` : ''}</span><span class="pill ${c}">${t}</span></div>`; }).join('')}</div>` : '<div class="none">Noch keine Anträge</div>');
  },
  earn() {
    const y = view.getFullYear(), m = view.getMonth(), r = monthSums(y, m);
    return monthbar(monthName(), 'Monat') + `<section class="card earn"><div class="big num">${eur.format(r.sum)}</div>${moneyBar(r)}<p class="note num">${[r.plan ? `+ ${eur.format(r.plan)} geplant` : '', isMini() ? `<span class="${r.sum + r.plan > S().limit ? 'over' : ''}">${limitText(r)}</span>` : ''].filter(Boolean).join('<br>') || 'brutto'}</p></section>
      <div class="stats"><div class="card"><b class="num">${r.worked}${r.planned ? ` <small class="muted">+ ${r.planned}</small>` : ''}</b><span>Schichten</span></div><div class="card"><b class="num">${decH(r.paid)} h</b><span>Arbeitszeit</span></div><div class="card"><b class="num">${eur.format(r.bonus)}</b><span>Zuschläge</span></div></div>
      ${r.list.length ? `<div class="group">${r.list.map(s => shiftRow(s)).join('')}</div>` : ''}<p class="gt" style="text-align:center;font-weight:400">Brutto, ohne Gewähr</p>`;
  },
  year() {
    const ms = MONTHS.map((n, m) => ({ n, m, ...monthSums(yearSel, m) })), sum = k => ms.reduce((x, r) => x + r[k], 0), max = Math.max(...ms.map(r => r.sum + r.plan), 1);
    return monthbar(yearSel, 'Jahr') + `<section class="card earn"><div class="big num">${eur.format(sum('sum'))}</div><p class="note num" style="margin-top:6px">${plural(sum('worked'), 'Schicht', 'Schichten')} · ${decH(sum('paid'))} h${sum('plan') ? `<br>+ ${eur.format(sum('plan'))} geplant` : ''}</p></section>
      <div class="group" style="margin-top:14px">${ms.map(r => `<button class="row" data-month="${r.m}"><span class="rl">${r.n}${r.sum + r.plan ? `<span class="bar" style="display:block;height:5px;margin-top:6px"><i class="soft" style="width:${(r.sum + r.plan) / max * 100}%"></i><i style="width:${r.sum / max * 100}%"></i></span>` : ''}</span><span class="amt num${r.sum ? '' : ' soft'}" style="min-width:92px;text-align:right">${r.sum ? eur.format(r.sum) : r.plan ? eur.format(r.plan) : '–'}</span></button>`).join('')}</div>`;
  },
  profile() {
    const w = me.personalReq ? '<span class="pill wait">In Prüfung</span>' : '';
    const g = a => { const x = a.filter(Boolean); return x.length ? `<div class="group">${x.join('')}</div>` : ''; };
    const T = { auto: 'Automatisch', light: 'Hell', dark: 'Dunkel' };
    return `<div class="person"><div class="avatar">${esc(initials(me.name))}</div><b>${esc(me.name)}</b><span class="muted small">${[isMini() ? 'Minijob' : 'Teilzeit', me.profile.location].filter(Boolean).map(esc).join(' · ')}</span></div>`
      + g([row({ ic: 'user', c: '#2B65D9', label: 'Persönliche Daten', attr: 'data-go="personal"', right: w }), row({ ic: 'bank', c: '#17803D', label: 'Bankverbindung', attr: 'data-go="bank"' }), row({ ic: 'doc', c: '#6B7580', label: 'Arbeitsvertrag', attr: 'data-go="contract"' })])
      + g([F('earnings') && row({ ic: 'euro', c: '#B26A00', label: 'Verdienst', attr: 'data-go="earn"' }), F('earnings') && row({ ic: 'down', c: '#0A7C82', label: 'Übersicht herunterladen', attr: 'data-go="export"' }), F('calendar') && row({ ic: 'cal', c: '#C8322B', label: 'Kalender-Abo', value: me.calendar ? 'An' : 'Aus', attr: 'data-go="sync"' }), me.config.contacts.length && row({ ic: 'phone', c: '#17803D', label: 'Kontakte', attr: 'data-go="contacts"' })])
      + g([row({ ic: 'moon', c: '#4B3FB0', label: 'Darstellung', tag: 'label', arrow: false, right: `<select class="in" id="theme">${Object.entries(T).map(([k, v]) => `<option value="${k}"${k === Theme.get() ? ' selected' : ''}>${v}</option>`).join('')}</select>` }), row({ ic: 'lock', c: '#3F4B56', label: 'Passwort & Sicherheit', attr: 'data-go="security"' })])
      + g([row({ label: 'Abmelden', cls: 'red center', attr: 'data-act="logout"', arrow: false })]);
  },
  personal() { return pdForm([['street', 'Straße und Hausnummer', 'text', 'street-address', 100, 1], ['zip', 'PLZ', 'text', 'postal-code', 10], ['city', 'Ort', 'text', 'address-level2', 60], ['phone', 'Telefon', 'tel', 'tel', 40, 1], ['email', 'E-Mail', 'email', 'email', 120, 1]]); },
  bank() { return pdForm([['holder', 'Kontoinhaber', 'text', 'name', 80, 1], ['iban', 'IBAN', 'text', 'off', 42, 1], ['bic', 'BIC (freiwillig)', 'text', 'off', 14, 1]]); },
  contract() {
    const p = me.profile, s = p.settings;
    const r = [['Beschäftigung', isMini() ? 'Minijob' : 'Teilzeit'], ['Standort', esc(p.location || '–')], ['Abteilungen', p.areas.map(a => esc(a.name)).join(', ')], ['Stundenlohn', eur.format(s.wage)], ['Zuschlag', `${s.pct.toLocaleString('de-DE')} %, ${s.from} – ${s.to}`], ...(isMini() ? [['Monatsgrenze', eur.format(s.limit)]] : []), ['Benutzername', esc(me.username)]];
    return `<div class="group">${r.map(([k, v]) => `<div class="row"><span class="rl">${k}</span><span class="rv num" style="white-space:normal">${v}</span></div>`).join('')}</div>`;
  },
  export() {
    const y = new Date().getFullYear(), m = new Date().getMonth();
    return `<div class="group"><label class="row"><span class="rl">Monat</span><select class="in" id="dlMonth"><option value="0">Ganzes Jahr</option>${MONTHS.map((n, i) => `<option value="${i + 1}"${i === m ? ' selected' : ''}>${n}</option>`).join('')}</select></label><label class="row"><span class="rl">Jahr</span><select class="in" id="dlYear">${[y - 2, y - 1, y, y + 1].map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div><div class="actions" style="margin-top:14px"><button class="btn primary" data-act="pdf">PDF</button><button class="btn primary" data-act="csv">Excel</button></div>`;
  },
  sync() {
    if (!me.calendar) return `<div class="card stack"><p>Deine Schichten erscheinen automatisch im Kalender deines Handys.</p><button class="btn primary" data-act="calOn">Einschalten</button></div>`;
    return `<div class="group"><a class="row" href="webcal://${location.host}${me.calendar}"><span class="ic" style="--c:#C8322B">${icon('cal')}</span><span class="rl">Zum Kalender hinzufügen</span>${chev}</a>${row({ ic: 'doc', label: 'Link kopieren', sub: 'z. B. für Google Kalender', attr: 'data-act="calCopy"', arrow: false })}</div><p class="gt" style="font-weight:400">Wer den Link kennt, sieht deine Schichten. Gib ihn nicht weiter.</p><div class="group">${row({ label: 'Neuen Link erstellen', attr: 'data-act="calNew"', arrow: false })}${row({ label: 'Ausschalten', cls: 'red', attr: 'data-act="calOff"', arrow: false })}</div>`;
  },
  contacts() {
    return `<div class="stack">${me.config.contacts.map(c => `<div class="group" style="margin:0"><div class="row"><span class="avatar s">${esc(initials(c.name))}</span><span class="rl"><b>${esc(c.name)}</b>${c.role ? `<small>${esc(c.role)}</small>` : ''}</span>${c.email ? `<a class="iconbtn fill" href="mailto:${encodeURIComponent(c.email)}" aria-label="E-Mail an ${esc(c.name)}">${icon('mail')}</a>` : ''}${c.phone ? `<a class="iconbtn fill" href="tel:${esc(c.phone.replace(/[^+\d]/g, ''))}" aria-label="${esc(c.name)} anrufen">${icon('phone')}</a>` : ''}</div></div>`).join('')}</div>`;
  },
  security() {
    return `<form class="card" id="pwForm" novalidate><div class="fields"><label class="full">Bisheriges Passwort<input type="password" name="pwOld" autocomplete="current-password"></label><label class="full">Neues Passwort<input type="password" name="pwNew" autocomplete="new-password" placeholder="Mindestens 8 Zeichen"></label><label class="full">Neues Passwort wiederholen<input type="password" name="pwRep" autocomplete="new-password"></label><p class="msg full" id="pwMsg" aria-live="polite"></p><button class="btn primary full" type="submit">Passwort ändern</button></div></form><div class="group">${row({ label: 'Andere Geräte abmelden', cls: 'red', attr: 'data-act="others"', arrow: false })}</div>`;
  }
};
const LEAVE = { vacation: 'Urlaub', unpaid: 'Unbezahltes Frei', sick: 'Krankmeldung' };
const span = l => l.from === l.to ? deDate(l.from) : `${deDate(l.from).slice(0, 6)} – ${deDate(l.to)}`;
const noticeCard = n => `<section class="notice ${n.level}"${n.level === 'important' ? ' role="alert"' : ''}><div class="nhead"><b>${esc(n.title)}</b><button class="iconbtn" data-read="${n.id}" aria-label="Gelesen">${icon('x')}</button></div>${n.body ? `<p>${nl(n.body)}</p>` : ''}</section>`;
const ibanFmt = v => String(v || '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
function pdForm(f) {
  const d = me.personalReq || me.personal || {};
  return `${me.personalReq ? `<div class="group" style="margin-bottom:14px"><div class="row"><span class="rl">Änderung wird geprüft</span><button class="smallbtn" data-act="pdCancel">Zurückziehen</button></div></div>` : ''}<form class="card" id="pdForm" novalidate><div class="fields">${f.map(([k, l, t, ac, max, full]) => `<label class="${full ? 'full' : ''}">${l}<input type="${t}" name="${k}" autocomplete="${ac}" maxlength="${max}" autocapitalize="${t === 'email' ? 'off' : 'on'}" value="${esc(k === 'iban' ? ibanFmt(d[k]) : d[k] || '')}"></label>`).join('')}<p class="msg full" aria-live="polite"></p><button class="btn primary full" type="submit">Speichern</button></div></form>`;
}

/* ===== Aktionen ===== */
const reload = async msg => { await refresh(); render(); if (msg) toast(msg); };
const ACT = {
  ticket: () => Tickets.create(), vacation: () => leaveSheet('vacation'), sick: () => leaveSheet('sick'), logout,
  others: async b => { if (!armed(b, 'Wirklich abmelden?')) return; await api('POST', '/api/me/logout-others', {}); toast('Alle anderen Geräte sind abgemeldet.'); },
  pdCancel: async () => { me = await api('DELETE', '/api/me/personal'); render(); toast('Zurückgezogen.'); },
  calOn: async () => { me = await api('POST', '/api/me/calendar', {}); render(); },
  calNew: async b => { if (!armed(b, 'Alter Link funktioniert dann nicht mehr. Fortfahren?')) return; me = await api('POST', '/api/me/calendar', {}); render(); toast('Neuer Link erstellt.'); },
  calOff: async b => { if (!armed(b, 'Wirklich ausschalten?')) return; me = await api('DELETE', '/api/me/calendar'); render(); },
  calCopy: async () => { const u = location.origin + me.calendar; try { await navigator.clipboard.writeText(u); toast('Link kopiert.'); } catch (e) { Sheet.open({ title: 'Link', body: `<input type="text" readonly value="${esc(u)}">` }); } },
  pdf: () => { const m = Number($('dlMonth').value); window.open(`/uebersicht?y=${$('dlYear').value}${m ? '&m=' + m : ''}`, '_blank'); },
  csv
};
$('view').addEventListener('click', guard(async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.act) await ACT[d.act](b);
  else if (d.day) openDay(d.day);
  else if (d.move) { const n = Number(d.move); if (page === 'year') yearSel += n; else view = new Date(view.getFullYear(), view.getMonth() + n, 1); render(); loadPage(); }
  else if (d.month) { view = new Date(yearSel, Number(d.month), 1); go('earn'); }
  else if (d.read) { const n = notices.find(x => x.id === Number(d.read)); if (n) n.read = true; render(); await api('POST', `/api/me/notices/${d.read}/read`); }
  else if (d.list) checkSheet(lists.find(c => c.id === Number(d.list)));
  else if (d.lvcancel) { if (!armed(b, 'Wirklich zurückziehen?')) return; await api('DELETE', `/api/me/leave/${d.lvcancel}`); await reload('Zurückgezogen.'); }
  else if (d.offer) offerSheet(upcoming.find(s => s.id === Number(d.offer)));
  else if (d.unoffer) { await api('DELETE', `/api/me/shifts/${d.unoffer}/offer`); await reload('Zurückgenommen.'); }
  else if (d.open || d.take) {
    if (!armed(b, 'Wirklich übernehmen?')) return;
    try { await api('POST', d.open ? `/api/me/open-shifts/${d.open}/request` : `/api/me/offers/${d.take}/request`); await reload('Angefragt. Du bekommst die Schicht, sobald HR zustimmt.'); }
    catch (err) { await reload(); throw err; }
  }
  else if (d.unopen || d.untake) { await api('DELETE', d.unopen ? `/api/me/open-shifts/${d.unopen}/request` : `/api/me/offers/${d.untake}/request`); await reload('Zurückgezogen.'); }
  else if (d.st) setAvail(b);
  else if (d.note !== undefined) { const k = b.closest('.avrow').dataset.date; expanded.add(k); render(); $('view').querySelector(`[data-date="${k}"] [data-f=note]`).focus(); }
  else if (d.bulk) bulkAvail(d.bulk);
}));
$('view').addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'theme') Theme.set(t.value);
  if (t.name === 'iban') t.value = ibanFmt(t.value);
  const r = t.closest('.avrow');
  if (r && t.dataset.f) {
    const a = avCache[ym()][r.dataset.date];
    a[t.dataset.f] = t.value.trim();
    if (a.status === 'part' && (!a.start || !a.end)) return;
    saveAvail([a]);
  }
});
$('view').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, m = f.querySelector('.msg'), b = f.querySelector('[type=submit]');
  if (f.id !== 'pdForm') return;
  m.textContent = ''; m.classList.remove('ok'); b.disabled = true;
  const cur = me.personalReq || me.personal || {}, body = { ...cur };
  f.querySelectorAll('input').forEach(i => { body[i.name] = i.value.trim(); });
  try { me = await api('PUT', '/api/me/personal', body); render(); toast(me.personalReq ? 'Gespeichert. HR prüft die Änderung.' : 'Keine Änderung.'); }
  catch (err) { m.textContent = err.message; b.disabled = false; }
});
/* Passwortformular entsteht mit der Seite neu, deshalb hier anbinden */
new MutationObserver(() => { const f = $('pwForm'); if (f && !f.dataset.on) { f.dataset.on = 1; bindPwForm(f, $('pwMsg')); } }).observe($('view'), { childList: true });

/* Verfügbarkeit */
async function saveAvail(items) {
  try { await api('PUT', '/api/me/availability', { items }); }
  catch (e) { toast(e.message); try { await ensureAvail(true); } catch (x) { /* Anzeige bleibt */ } render(); }
}
function setAvail(b) {
  const k = b.closest('.avrow').dataset.date, map = avCache[ym()], cur = map[k], st = b.dataset.st;
  if (cur && cur.status === st) { delete map[k]; expanded.delete(k); saveAvail([{ date: k, status: '' }]); }
  else {
    const a = { date: k, status: st, start: '', end: '', note: cur ? cur.note : '' };
    if (st === 'part') { a.start = S().defStart; a.end = S().defEnd; }
    map[k] = a; saveAvail([a]);
  }
  render();
}
async function bulkAvail(st) {
  const map = avCache[ym()], min = plusDays(me.config.rules.availNotice), days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate(), items = [];
  for (let d = 1; d <= days; d++) { const k = `${ym()}-${pad(d)}`; if (k >= min && !map[k]) items.push(map[k] = { date: k, status: st, start: '', end: '', note: '' }); }
  render(); await saveAvail(items); toast(`${plural(items.length, 'Tag', 'Tage')} eingetragen.`);
}

/* Urlaub, Frei, Krankmeldung */
function leaveSheet(type) {
  const sick = type === 'sick', R = me.config.rules, min = sick ? today() : plusDays(R.leaveNotice), from = sick ? min : '';
  let kind = type;
  const el = Sheet.open({
    title: sick ? 'Krank melden' : 'Antrag stellen',
    body: `${sick ? '' : `<div class="seg">${['vacation', 'unpaid'].map(k => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${LEAVE[k]}</button>`).join('')}</div>`}
      ${sick && R.sickHint ? `<div class="notice important" style="margin:0"><p>${nl(R.sickHint)}</p></div>` : ''}
      <div class="fields"><label>Von<input type="date" name="from" min="${min}" value="${from}"></label><label>${sick ? 'Voraussichtlich bis' : 'Bis'}<input type="date" name="to" min="${min}" value="${from}"></label><label class="full">Nachricht (freiwillig)<input type="text" name="note" maxlength="300"${sick ? ' placeholder="Den Grund musst du nicht nennen"' : ''}></label></div><p class="note" id="lvHit" hidden></p>`,
    foot: saveFoot(sick ? 'Krank melden' : 'Antrag senden'),
    click: e => { const b = e.target.closest('[data-kind]'); if (b) { kind = b.dataset.kind; el.querySelectorAll('[data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b)); } },
    change: () => {
      const f = el.elements; if (f.from.value && (!f.to.value || f.to.value < f.from.value)) f.to.value = f.from.value;
      hit();
    },
    submit: async () => {
      const f = el.elements;
      if (!f.from.value) throw new Error('Bitte den ersten Tag wählen.');
      await api('POST', '/api/me/leave', { type: kind, from: f.from.value, to: f.to.value || f.from.value, note: f.note.value.trim() });
      Sheet.close(); await refresh(); go('leave'); render(); toast(sick ? 'Krankmeldung gesendet. Gute Besserung!' : 'Antrag gesendet.');
    }
  });
  const hit = () => { const f = el.elements, n = upcoming.filter(s => s.date >= f.from.value && s.date <= f.to.value && !s.absence).length; $('lvHit').hidden = !n; $('lvHit').textContent = `In dieser Zeit: ${plural(n, 'Schicht', 'Schichten')}`; };
  hit();
}

/* Schicht ansehen und abgeben */
function openDay(date) {
  const list = Object.values(cache).flat().concat(upcoming).filter((s, i, a) => s.date === date && a.findIndex(x => x.id === s.id) === i).sort(byTime);
  if (!list.length) return;
  const canSwap = s => F('swap') && !s.absence && !s.offered && s.date >= plusDays(me.config.rules.swapNotice) && isPlanned(s);
  Sheet.open({
    title: longDate(date),
    body: list.map(s => {
      const c = calc(s, S()), on = s.absence ? [] : mates(s);
      return `<div><div class="chips" style="align-items:center;margin-bottom:6px"><b class="num" style="font-size:1.25rem">${time(s)}</b>${tag(areaOf(s.area))}${absTag(s)}</div>
        ${s.note ? `<div class="notice" style="margin:8px 0"><p>${nl(s.note)}</p></div>` : ''}
        <dl class="kv"><div><dt>Pause</dt><dd class="num">${c.brk ? `${s.brkStart} – ${s.brkEnd}` : 'keine'}</dd></div><div><dt>Bezahlte Zeit</dt><dd class="num">${hm(c.paid)}</dd></div>
        ${F('earnings') ? `<div><dt>Grundlohn</dt><dd class="num">${eur.format(c.base)}</dd></div><div><dt>Zuschlag${c.bonusMin ? ` (${hm(c.bonusMin)})` : ''}</dt><dd class="num">${eur.format(c.bonus)}</dd></div><div class="total"><dt>${isPlanned(s) ? 'Voraussichtlich' : 'Verdienst'}</dt><dd class="num">${eur.format(c.sum)}</dd></div>` : ''}
        ${on.length ? `<div><dt>Mit im Dienst</dt><dd>${on.map(t => `${esc(t.name)} <span class="muted num">${t.start}</span>`).join('<br>')}</dd></div>` : ''}</dl>
        ${canSwap(s) ? `<button type="button" class="btn block" style="margin-top:12px" data-give="${s.id}">${icon('swap')}Schicht abgeben</button>` : s.offered ? `<p class="note" style="margin-top:10px">${s.swapTo ? `${esc(s.swapToName)} möchte übernehmen` : 'Zum Tausch frei'}</p>` : ''}</div>`;
    }).join(''),
    click: e => { const b = e.target.closest('[data-give]'); if (b) offerSheet(list.find(s => s.id === Number(b.dataset.give))); }
  });
}
function offerSheet(s) {
  const el = Sheet.open({
    title: 'Schicht abgeben', body: `<p><b>${longDate(s.date)}</b><br><span class="num">${time(s)}</span></p><label>Nachricht an Kollegen (freiwillig)<input type="text" name="note" maxlength="200"></label><p class="note">Bis HR zustimmt, bleibt es deine Schicht.</p>`,
    foot: saveFoot('Abgeben'),
    submit: async () => { await api('POST', `/api/me/shifts/${s.id}/offer`, { note: el.elements.note.value.trim() }); Sheet.close(); await reload('Kollegen können die Schicht jetzt übernehmen.'); }
  });
}
function checkSheet(c) {
  const body = () => `<div class="group">${c.items.map(i => { const x = c.done[i.id]; return `<button type="button" class="row" role="checkbox" aria-checked="${!!x}" data-item="${i.id}"><span class="check">${icon('check')}</span><span class="rl">${esc(i.text)}${x ? `<small>${esc(x.name)} · ${ago(x.at)}</small>` : ''}</span></button>`; }).join('')}</div>`;
  const el = Sheet.open({
    title: esc(c.name), body: body(),
    click: guard(async e => {
      const b = e.target.closest('[data-item]');
      if (!b) return;
      c = await api('PUT', `/api/me/checklists/${c.id}`, { itemId: b.dataset.item, done: b.getAttribute('aria-checked') !== 'true' });
      lists = lists.map(x => x.id === c.id ? c : x);
      const s = el.querySelector('.sbody'), y = s.scrollTop; s.innerHTML = body(); s.scrollTop = y; if (page === 'start') render();
    })
  });
}

/* Excel-Datei */
async function csv() {
  const y = Number($('dlYear').value), mo = Number($('dlMonth').value), label = mo ? `${MONTHS[mo - 1]} ${y}` : String(y);
  const from = `${y}-${pad(mo || 1)}-01`, to = mo ? key(y, mo - 1, new Date(y, mo, 0).getDate()) : `${y}-12-31`, set = S();
  const list = await api('GET', `/api/me/shifts?from=${from}&to=${to}`), money = v => v.toFixed(2).replace('.', ',');
  // Führende Formelzeichen entschärfen, damit Excel nichts ausführt
  const q = v => `"${String(v).replace(/^([=+@]|-(?!\d))/, "'$1").replace(/"/g, '""')}"`;
  const out = [['Datum', 'Wochentag', 'Beginn', 'Ende', 'Pause', 'Art', 'Bereich', 'Status', 'Bezahlte Stunden', 'Davon mit Zuschlag', 'Grundlohn €', 'Zuschlag €', 'Summe €']], tot = { done: 0, plan: 0, paid: 0 };
  list.forEach(s => {
    const c = calc(s, set), ab = absOf(s), a = areaOf(s.area), fut = isPlanned(s);
    if (fut) tot.plan += c.sum; else { tot.done += c.sum; tot.paid += c.paid; }
    out.push([deDate(s.date), WD[new Date(s.date + 'T00:00').getDay()], s.start, s.end, c.brk ? `${s.brkStart}-${s.brkEnd}` : '', ab ? ab.name : 'Schicht', a ? a.name : '', fut ? 'geplant' : 'gearbeitet', decH(c.paid), decH(c.bonusMin), money(c.base), money(c.bonus), money(c.sum)]);
  });
  out.push([], ['Summe gearbeitet', '', '', '', '', '', '', '', decH(tot.paid), '', '', '', money(tot.done)]);
  if (tot.plan) out.push(['Noch geplant', '', '', '', '', '', '', '', '', '', '', '', money(tot.plan)]);
  out.push([], [`${me.name}, Übersicht ${label}, erstellt am ${new Date().toLocaleDateString('de-DE')}. Alle Beträge brutto und ohne Gewähr.`]);
  const url = URL.createObjectURL(new Blob(['\ufeff' + out.map(x => x.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
  a.href = url; a.download = `schichten-${y}${mo ? '-' + pad(mo) : ''}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* Regelmäßig auffrischen, aber nie während einer Eingabe */
async function quiet() {
  if (!me || document.hidden || document.querySelector('.scrim.open') || P[page].form || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.querySelector('.armed')) return;
  try { await refresh(); if (!allowed(page)) return go('start'); if (page === 'tickets') await Tickets.load(); render(); } catch (e) { /* nächster Versuch später */ }
}
document.addEventListener('visibilitychange', quiet);
setInterval(quiet, 60000);

(async () => { try { await refresh(); show(location.hash.slice(1) || 'start'); } catch (e) { toast(e.message); } })();
