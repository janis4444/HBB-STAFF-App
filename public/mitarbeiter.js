/* Mitarbeiter-Ansicht: eigene Schichten, Verfügbarkeit, Schichttausch und persönliche Daten */
let me = null;
let page = 'home';
let view = new Date(); view.setDate(1);
let yearSel = view.getFullYear();
let cache = {};          // Jahr -> Schichten
let upcoming = [];       // eigene Schichten der nächsten 60 Tage
let offers = [];         // Tausch-Angebote anderer
let openShifts = [];     // offene Schichten ohne Mitarbeiter
let avCache = {};        // 'JJJJ-MM' -> { Datum: Angabe }
let notices = [];        // Mitteilungen der Personalabteilung
const expanded = new Set();
const PAGES = ['home', 'year', 'avail', 'leave', 'swap', 'tickets', 'info', 'profile'];
// Untere Leiste: Schichten (Monat/Jahr), Verfügbar, Anträge (Tausch/Urlaub & Frei), Infos, Profil
const GROUP = { home: 'home', year: 'home', swap: 'swap', leave: 'swap' };
const SUBS = { home: [['home', 'Monat'], ['year', 'Jahr']], swap: [['swap', 'Schichttausch'], ['leave', 'Urlaub & Frei']] };
let myLeave = [];

const S = () => me.profile.settings;
const isMini = () => me.profile.kind === 'minijob';
const areaOf = id => me.profile.areas.find(a => a.id === id);
const byTime = (a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start);
const ym = () => `${view.getFullYear()}-${pad(view.getMonth() + 1)}`;

function toast(t) {
  const el = $('toast');
  el.textContent = t; el.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; }, 4000);
}

/* Zweimal tippen zum Bestätigen */
function armed(btn, label) {
  if (btn.classList.contains('armed')) return true;
  btn.dataset.label = btn.textContent;
  btn.textContent = label;
  btn.classList.add('armed');
  setTimeout(() => { if (btn.isConnected && btn.classList.contains('armed')) { btn.textContent = btn.dataset.label; btn.classList.remove('armed'); } }, 4000);
  return false;
}

/* ===== Laden ===== */
async function ensureYear(y) {
  if (!cache[y]) cache[y] = await api('GET', `/api/me/shifts?from=${y}-01-01&to=${y}-12-31`);
}
async function ensureAvail(force) {
  const k = ym();
  if (avCache[k] && !force) return;
  const y = view.getFullYear(), m = view.getMonth();
  const list = await api('GET', `/api/me/availability?from=${key(y, m, 1)}&to=${key(y, m, new Date(y, m + 1, 0).getDate())}`);
  avCache[k] = Object.fromEntries(list.map(a => [a.date, a]));
}
async function loadUpcoming() {
  const t = new Date(), end = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 60);
  [upcoming, offers, openShifts] = await Promise.all([
    api('GET', `/api/me/shifts?from=${isoDate(t)}&to=${isoDate(end)}`),
    api('GET', '/api/me/offers'),
    api('GET', '/api/me/open-shifts')
  ]);
}

async function refresh() {
  me = await api('GET', '/api/me');
  if (me.role !== 'emp' || me.mustChange) { location.href = '/'; return; }
  const fresh = {};
  const years = [...new Set([view.getFullYear(), yearSel])];
  const lists = await Promise.all(years.map(y => api('GET', `/api/me/shifts?from=${y}-01-01&to=${y}-12-31`)));
  years.forEach((y, i) => { fresh[y] = lists[i]; });
  cache = fresh;
  avCache = {};
  await Promise.all([loadUpcoming(), ensureAvail(), loadNotices(), loadLeave()]);
  render();
}
async function loadNotices() { notices = await api('GET', '/api/me/notices'); }
async function loadLeave() { myLeave = await api('GET', '/api/me/leave'); }

/* ===== Mitteilungen: Banner unter „Schichten“, alle unter „Infos“ ===== */
const noticeBody = n => n.body ? `<p>${esc(n.body).replace(/\n/g, '<br>')}</p>` : '';
function renderNotices() {
  const open = notices.filter(n => !n.read);
  $('infoBadge').hidden = !open.length; $('infoBadge').textContent = open.length;
  $('notices').innerHTML = GROUP[page] !== 'home' ? '' : open.map(n => `<section class="notice ${n.level}" role="${n.level === 'important' ? 'alert' : 'status'}">
      <div class="nhead"><b>${n.level === 'important' ? '⚠︎ ' : 'ℹ︎ '}${esc(n.title)}</b><button class="nclose" data-read="${n.id}" aria-label="Gelesen, ausblenden">✕</button></div>
      ${noticeBody(n)}
      <button class="linkbtn" data-read="${n.id}">Gelesen</button>
    </section>`).join('');
  // Angepinnte immer ganz oben, danach ungelesene, dann die neuesten
  const all = notices.slice().sort((a, b) => (b.pinned - a.pinned) || (a.read - b.read) || b.id - a.id);
  $('infoList').innerHTML = all.length ? all.map(n => `<article class="infocard ${n.level}${n.read ? ' read' : ''}${n.pinned ? ' pinned' : ''}">
      <div class="nhead"><b>${n.pinned ? '📌 ' : ''}${esc(n.title)}</b>${n.read ? '' : '<span class="pill new">Neu</span>'}</div>
      ${noticeBody(n)}
      <div class="nfoot"><small>${esc(n.createdBy)}${n.ends ? ` · gilt bis ${deDate(n.ends)}` : ''}</small>${n.read ? '' : `<button class="linkbtn" data-read="${n.id}">Als gelesen markieren</button>`}</div>
    </article>`).join('') : '<div class="none">Gerade gibt es keine Mitteilungen.</div>';
}
async function markRead(id) {
  const n = notices.find(x => x.id === Number(id));
  if (n) n.read = true;
  renderNotices();
  try { await api('POST', `/api/me/notices/${id}/read`); } catch (err) { /* nächstes Mal erneut */ }
}
['notices', 'infoList'].forEach(id => $(id).addEventListener('click', e => {
  const b = e.target.closest('[data-read]');
  if (b) markRead(b.dataset.read);
}));

/* ===== Urlaub und unbezahltes Frei beantragen ===== */
const LEAVE_NAME = { vacation: 'Urlaub', unpaid: 'Unbezahltes Frei' };
const LEAVE_STATE = { pending: ['Wartet auf HR', 'wait'], approved: ['Genehmigt', 'ok'], rejected: ['Abgelehnt', 'no'], cancelled: ['Zurückgezogen', 'off'] };
const rangeText = (a, b) => a === b ? deDate(a) : `${deDate(a)} bis ${deDate(b)}`;
function renderLeave() {
  $('lvList').innerHTML = myLeave.length ? myLeave.map(l => {
    const [t, c] = LEAVE_STATE[l.status] || ['', ''];
    return `<div class="swapcard leavecard ${l.status}">
      <div class="l">
        <b>${LEAVE_NAME[l.type]} <span class="pill ${c}">${t}</span></b>
        <span class="num">${rangeText(l.from, l.to)} · ${plural(l.days, 'Tag', 'Tage')}</span>
        ${l.note ? `<span>„${esc(l.note)}“</span>` : ''}
        ${l.hrNote ? `<span><b>Antwort:</b> ${esc(l.hrNote)}</span>` : ''}
      </div>
      ${l.status === 'pending' ? `<button class="btn" data-lvcancel="${l.id}">Zurückziehen</button>` : ''}
    </div>`;
  }).join('') : '<div class="none">Du hast noch keine Anträge gestellt.</div>';
  lvInfo();
}
function lvInfo() {
  const f = $('lvFrom').value, t = $('lvTo').value || f;
  if (!f || t < f) { $('lvInfo').textContent = 'Wähle den ersten und letzten Tag. Für einen einzelnen Tag beide gleich setzen.'; return; }
  const days = Math.round((new Date(t + 'T00:00') - new Date(f + 'T00:00')) / 864e5) + 1;
  const hit = upcoming.filter(s => s.date >= f && s.date <= t && !s.absence).length;
  $('lvInfo').textContent = `${plural(days, 'Tag', 'Tage')}${hit ? `, an ${plural(hit, 'Tag', 'Tagen')} davon hast du eine Schicht. Wird der Antrag genehmigt, wird daraus ${$('lvType').value === 'vacation' ? 'Urlaub' : 'unbezahltes Frei'}.` : '.'}`;
}
['lvFrom', 'lvTo', 'lvType'].forEach(id => $(id).addEventListener('change', () => {
  if (id === 'lvFrom' && (!$('lvTo').value || $('lvTo').value < $('lvFrom').value)) $('lvTo').value = $('lvFrom').value;
  lvInfo();
}));
$('lvForm').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('lvMsg'), body = { type: $('lvType').value, from: $('lvFrom').value, to: $('lvTo').value || $('lvFrom').value, note: $('lvNote').value.trim() };
  msg.classList.remove('ok');
  if (!body.from) { msg.textContent = 'Bitte den ersten Tag wählen.'; return; }
  try {
    await api('POST', '/api/me/leave', body);
    $('lvForm').reset(); msg.textContent = 'Antrag gestellt. Die Personalabteilung meldet sich.'; msg.classList.add('ok');
    await loadLeave(); renderLeave();
  } catch (err) { msg.textContent = err.message; }
});
$('lvList').addEventListener('click', async e => {
  const b = e.target.closest('[data-lvcancel]');
  if (!b || !armed(b, 'Sicher?')) return;
  try { await api('DELETE', `/api/me/leave/${b.dataset.lvcancel}`); await loadLeave(); renderLeave(); toast('Antrag zurückgezogen.'); } catch (err) { toast(err.message); }
});
$('lvFrom').min = $('lvTo').min = isoDate(new Date());

/* ===== Anzeige ===== */
function render() {
  if (!me) return;
  const y = view.getFullYear(), m = view.getMonth();
  $('whoText').innerHTML = `<img src="/logo.png" alt="">${esc(me.name + (me.profile.location ? ', ' + me.profile.location : ''))}`;
  const titles = { home: `${MONTHS[m]} ${y}`, year: String(yearSel), avail: `${MONTHS[m]} ${y}`, leave: 'Anträge', swap: 'Anträge', tickets: 'Tickets', info: 'Infos', profile: 'Profil' };
  $('monthTitle').textContent = titles[page];
  const arrows = ['home', 'year', 'avail'].includes(page) ? 'visible' : 'hidden';
  const subs = SUBS[GROUP[page]];
  $('subtabs').hidden = !subs;
  $('subtabs').innerHTML = subs ? subs.map(([k, l]) => `<button role="tab" data-sub="${k}" aria-selected="${k === page}">${l}</button>`).join('') : '';
  $('prev').style.visibility = $('next').style.visibility = arrows;
  $('prev').setAttribute('aria-label', page === 'year' ? 'Vorheriges Jahr' : 'Vorheriger Monat');
  $('next').setAttribute('aria-label', page === 'year' ? 'Nächstes Jahr' : 'Nächster Monat');
  const n = offers.filter(o => o.swapTo !== me.id).length + openShifts.filter(o => !o.requested).length;
  $('swapBadge').hidden = !n; $('swapBadge').textContent = n;
  renderNotices();
  if (page === 'home') renderMonth();
  else if (page === 'year') renderYear();
  else if (page === 'avail') renderAvail();
  else if (page === 'swap') renderSwap();
  else if (page === 'leave') renderLeave();
  else if (page === 'info') renderNotices();
  else renderProfile();
}

function renderNext() {
  const card = $('nextCard'), s = upcoming.find(x => x.absence !== 'cancelled');
  if (!s) {
    card.innerHTML = '<div><small>Nächste Schicht</small><span>In den nächsten 60 Tagen ist keine Schicht für dich eingetragen.</span></div>';
    card.onclick = null; card.disabled = true;
    return;
  }
  const a = areaOf(s.area);
  const isToday = s.date === isoDate(new Date());
  card.disabled = false;
  card.innerHTML = `<div><small>${isToday ? 'Heute' : 'Nächste Schicht'}</small><b>${esc(longDate(s.date))}</b><span class="num">${s.start} bis ${s.end}</span>${tag(a)}${absTag(s)}</div><span aria-hidden="true">›</span>`;
  card.onclick = () => openDay(upcoming.filter(x => x.date === s.date));
}

function renderMonth() {
  const y = view.getFullYear(), m = view.getMonth(), set = S();
  const prefix = `${y}-${pad(m + 1)}-`;
  const list = (cache[y] || []).filter(s => s.date.startsWith(prefix)).sort(byTime);
  const calcs = list.map(s => calc(s, set));
  // Nur angetretene Schichten zählen zum Verdienst, geplante werden extra gezeigt
  const done = list.map((s, i) => [s, calcs[i]]).filter(([s]) => !isPlanned(s));
  const plan = list.map((s, i) => [s, calcs[i]]).filter(([s]) => isPlanned(s));
  const sum = done.reduce((x, [, c]) => x + c.sum, 0);
  const planSum = plan.reduce((x, [, c]) => x + c.sum, 0);
  const worked = done.filter(([s]) => !s.absence).length, planned = plan.filter(([s]) => !s.absence).length;

  renderNext();
  $('earned').textContent = eur.format(sum);
  const leftEl = $('left');
  const planLine = planSum > 0 ? `+ ${eur.format(planSum)} geplant (${plural(plan.length, 'Eintrag', 'Einträge')})` : '';
  if (isMini()) {
    $('of').textContent = `bisher verdient, von ${eur.format(set.limit)} Grenze`;
    $('bar').hidden = false;
    const pct = set.limit > 0 ? sum / set.limit * 100 : 0, ppct = set.limit > 0 ? planSum / set.limit * 100 : 0;
    const all = pct + ppct;
    $('fill').style.width = Math.min(pct, 100) + '%';
    $('fill').className = 'fill' + (all > 100 ? ' over' : all >= 85 ? ' warn' : '');
    $('fillPlan').style.width = (ppct > 0 ? Math.min(all, 100) : 0) + '%';
    $('bar').setAttribute('aria-valuenow', Math.round(Math.min(all, 100)));
    const left = set.limit - sum - planSum;
    if (left < 0) {
      leftEl.className = 'left num over';
      leftEl.textContent = `${planSum ? 'Mit geplanten Schichten ' : ''}${eur.format(-left)} über der Grenze`;
      $('hint').textContent = `Mehr als ${eur.format(set.limit)} gehen beim Minijob nur in Ausnahmefällen. Sprich bitte die Personalabteilung an.`;
    } else {
      leftEl.className = 'left num';
      leftEl.textContent = planSum ? `${planLine} · danach noch ${eur.format(left)} frei` : `Noch ${eur.format(left)} bis zur Grenze`;
      $('hint').textContent = 'Brutto. Geplante Schichten zählen erst, wenn sie begonnen haben.';
    }
  } else {
    $('of').textContent = 'bisher verdient im Monat (brutto)';
    $('bar').hidden = true;
    leftEl.className = 'left num';
    leftEl.textContent = planLine || plural(worked, 'Schicht', 'Schichten') + ' gearbeitet';
    const yearSum = (cache[y] || []).filter(s => !isPlanned(s)).reduce((x, s) => x + calc(s, set).sum, 0);
    $('hint').textContent = `Dieses Jahr bisher: ${eur.format(yearSum)}. Geplante Schichten zählen erst, wenn sie begonnen haben.`;
  }
  $('sCount').textContent = worked;
  $('sCountLbl').textContent = planned ? `gearbeitet, ${planned} geplant` : 'gearbeitet';
  $('sHours').textContent = hm(done.reduce((x, [, c]) => x + c.paid, 0));
  $('sBonus').textContent = eur.format(done.reduce((x, [, c]) => x + c.bonus, 0));

  // Kalender
  const grid = $('grid'); grid.innerHTML = '';
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const today = isoDate(new Date());
  for (let i = 0; i < offset; i++) { const d = document.createElement('div'); d.className = 'day empty'; grid.appendChild(d); }
  for (let d = 1; d <= days; d++) {
    const k = key(y, m, d), here = list.filter(s => s.date === k);
    const b = document.createElement('button');
    b.className = 'day' + (k === today ? ' today' : '');
    let inner = `<span class="d">${d}</span>`;
    if (here.length) {
      const ab = absOf(here[0]), fut = here.every(isPlanned);
      if (fut) b.classList.add('planned');
      if (ab) {
        b.classList.add('abs-' + here[0].absence);
        inner += `<span class="amt">${ab.short}</span><span class="tm num">${here[0].start}</span>`;
      } else {
        const a = areaOf(here[0].area), cc = col(a);
        if (!fut) b.style.background = cc.bg;
        const tot = here.reduce((x, s) => x + calc(s, set).sum, 0);
        const night = here.some(s => calc(s, set).bonusMin > 0);
        inner += fut
          ? `<span class="amt num" style="color:${cc.fg}">${here[0].start}</span><span class="tm">geplant</span>`
          : `<span class="amt num" style="color:${cc.fg}">${Math.round(tot)} €</span><span class="tm">${a ? esc(a.name) : here[0].start}</span>` + (night ? `<span class="moon" style="color:${cc.fg}" aria-hidden="true">☾</span>` : '');
      }
      b.onclick = () => openDay(here);
    } else {
      b.style.cursor = 'default';
      b.tabIndex = -1;
    }
    b.innerHTML = inner;
    b.setAttribute('aria-label', `${d}. ${MONTHS[m]}` + (here.length ? `, ${plural(here.length, 'Eintrag', 'Einträge')}${here.every(isPlanned) ? ', geplant' : ''}` : ', keine Schicht'));
    grid.appendChild(b);
  }

  // Liste
  const ul = $('list'); ul.innerHTML = '';
  if (!list.length) ul.innerHTML = '<div class="none">In diesem Monat sind noch keine Schichten für dich eingetragen.</div>';
  list.forEach((s, i) => {
    const c = calcs[i], ab = absOf(s), fut = isPlanned(s);
    const el = document.createElement('button');
    el.className = 'shift' + (fut ? ' planned' : '');
    const detail = ab
      ? (ab.paid ? `${hm(c.paid)} bezahlt` : 'unbezahlt')
      : `${hm(c.paid)} bezahlt, ${c.brk ? `Pause ${s.brkStart} bis ${s.brkEnd}` : 'ohne Pause'}${c.bonusMin ? `, ${hm(c.bonusMin)} mit Zuschlag` : ''}${s.note ? ', mit Notiz' : ''}${s.offered ? ', zum Tausch freigegeben' : ''}`;
    el.innerHTML = `<div class="l"><b class="num">${shortDate(s.date)} &nbsp;${s.start} bis ${s.end}${ab ? absTag(s) : tag(areaOf(s.area))}${fut ? '<span class="tag plantag">geplant</span>' : ''}</b><span class="num">${detail}</span></div><div class="r num">${fut ? `<small>ca.</small> ${eur.format(c.sum)}` : eur.format(c.sum)}</div>`;
    el.onclick = () => openDay([s]);
    ul.appendChild(el);
  });
}

function renderYear() {
  const y = yearSel, set = S(), all = cache[y] || [];
  let total = 0, planTotal = 0, count = 0, paid = 0;
  const rows = MONTHS.map((name, m) => {
    const prefix = `${y}-${pad(m + 1)}-`;
    let sum = 0, plan = 0, n = 0;
    all.filter(s => s.date.startsWith(prefix)).forEach(s => {
      const c = calc(s, set);
      if (isPlanned(s)) { plan += c.sum; return; }
      sum += c.sum; paid += c.paid; if (!s.absence) n++;
    });
    total += sum; planTotal += plan; count += n;
    return { m, name, sum, plan, n };
  });
  $('yTotal').textContent = eur.format(total);
  $('yHint').textContent = `${plural(count, 'Schicht', 'Schichten')} gearbeitet, ${hm(paid)} bezahlt${planTotal ? ` · + ${eur.format(planTotal)} geplant` : ''}`;
  if (isMini()) {
    const yl = set.limit * 12, left = yl - total - planTotal;
    $('yHint2').textContent = left >= 0 ? `Jahresgrenze ${eur.format(yl)}, noch ${eur.format(left)} frei` : `Jahresgrenze ${eur.format(yl)}, ${eur.format(-left)} darüber`;
  } else $('yHint2').textContent = '';
  $('yHint2').hidden = !$('yHint2').textContent;

  const wrap = $('yList'); wrap.innerHTML = '';
  rows.forEach(r => {
    const b = document.createElement('button'); b.className = 'mrow';
    const over = isMini() && r.sum + r.plan > set.limit;
    const small = [r.n ? plural(r.n, 'Schicht', 'Schichten') : '', r.plan ? `+ ${eur.format(r.plan)} geplant` : ''].filter(Boolean).join(' · ');
    b.innerHTML = `<div>${r.name}${small ? `<small>${small}</small>` : ''}</div><div class="v num${r.sum === 0 ? ' zero' : over ? ' over' : ''}">${r.sum === 0 ? '–' : eur.format(r.sum)}</div>`;
    b.onclick = () => { view = new Date(y, r.m, 1); showPage('home'); };
    wrap.appendChild(b);
  });
}

/* ===== Verfügbarkeit ===== */
function renderAvail() {
  const y = view.getFullYear(), m = view.getMonth(), days = new Date(y, m + 1, 0).getDate();
  const av = avCache[ym()] || {}, today = isoDate(new Date());
  const shifts = (cache[y] || []).filter(s => s.date.startsWith(ym()));
  const label = { full: 'Ganztags', part: 'Teilweise', none: 'Nicht' };
  let h = '';
  for (let d = 1; d <= days; d++) {
    const k = key(y, m, d), a = av[k], past = k < today;
    const wd = new Date(y, m, d).getDay();
    const sh = shifts.filter(s => s.date === k);
    const open = a && (a.status === 'part' || a.note || expanded.has(k));
    h += `<div class="avrow${a ? ' st-' + a.status : ''}${past ? ' past' : ''}${wd === 0 || wd === 6 ? ' we' : ''}" data-date="${k}">
      <div class="avhead">
        <div class="avday"><b>${WD[wd]} ${d}.</b>${sh.length ? `<small>${sh.map(s => absOf(s) ? absOf(s).short : s.start + ' Uhr').join(', ')}</small>` : ''}</div>
        <div class="seg" role="group" aria-label="Verfügbarkeit am ${d}. ${MONTHS[m]}">
          ${['full', 'part', 'none'].map(st => `<button type="button" data-st="${st}" aria-pressed="${a && a.status === st}"${past ? ' disabled' : ''}>${label[st]}</button>`).join('')}
        </div>
      </div>
      ${open ? `<div class="avmore">
        ${a.status === 'part' ? `<label>Von<input type="time" data-f="start" value="${a.start}"${past ? ' disabled' : ''}></label><label>Bis<input type="time" data-f="end" value="${a.end}"${past ? ' disabled' : ''}></label>` : ''}
        <label class="full">Wunsch oder Notiz (freiwillig)<input type="text" data-f="note" maxlength="200" value="${esc(a.note)}" placeholder="z. B. lieber Spätschicht"${past ? ' disabled' : ''}></label>
      </div>` : a && !past ? '<button type="button" class="linkbtn addnote" data-note>+ Notiz</button>' : ''}
    </div>`;
  }
  $('avList').innerHTML = h;
}

async function saveAvail(items) {
  try {
    await api('PUT', '/api/me/availability', { items });
  } catch (e) {
    toast(e.message);
    try { await ensureAvail(true); } catch (e2) { /* Anzeige bleibt */ }
    renderAvail();
  }
}

$('avList').addEventListener('click', e => {
  const row = e.target.closest('.avrow');
  if (!row) return;
  const k = row.dataset.date, map = avCache[ym()] || (avCache[ym()] = {});
  const b = e.target.closest('button[data-st]');
  if (b) {
    const cur = map[k], st = b.dataset.st;
    if (cur && cur.status === st) {
      delete map[k];
      expanded.delete(k);
      saveAvail([{ date: k, status: '' }]);
    } else {
      const a = { date: k, status: st, start: '', end: '', note: cur ? cur.note : '' };
      if (st === 'part') { a.start = (cur && cur.start) || S().defStart; a.end = (cur && cur.end) || S().defEnd; }
      map[k] = a;
      saveAvail([a]);
    }
    renderAvail();
    return;
  }
  if (e.target.closest('[data-note]')) {
    expanded.add(k);
    renderAvail();
    const inp = $('avList').querySelector(`[data-date="${k}"] [data-f="note"]`);
    if (inp) inp.focus();
  }
});
$('avList').addEventListener('change', e => {
  const inp = e.target.closest('[data-f]'), row = e.target.closest('.avrow');
  if (!inp || !row) return;
  const a = (avCache[ym()] || {})[row.dataset.date];
  if (!a) return;
  a[inp.dataset.f] = inp.value.trim();
  if (a.status === 'part' && (!a.start || !a.end)) return toast('Bitte von und bis ausfüllen.');
  saveAvail([a]);
});
document.querySelectorAll('[data-bulk]').forEach(b => {
  b.onclick = async () => {
    const y = view.getFullYear(), m = view.getMonth(), days = new Date(y, m + 1, 0).getDate();
    const map = avCache[ym()] || (avCache[ym()] = {}), today = isoDate(new Date()), items = [];
    for (let d = 1; d <= days; d++) {
      const k = key(y, m, d);
      if (k >= today && !map[k]) { map[k] = { date: k, status: b.dataset.bulk, start: '', end: '', note: '' }; items.push(map[k]); }
    }
    if (!items.length) return toast('Alle Tage in diesem Monat haben schon eine Angabe.');
    renderAvail();
    await saveAvail(items);
    toast(`${plural(items.length, 'Tag', 'Tage')} eingetragen.`);
  };
});

/* ===== Schichttausch ===== */
function renderSwap() {
  const set = S();
  $('openList').innerHTML = openShifts.length ? openShifts.map(o => {
    const c = calc(o, set), cc = PALETTE[o.areaColor % PALETTE.length];
    return `<div class="swapcard">
      <div class="l">
        <b class="num">${shortDate(o.date)} &nbsp;${o.start} bis ${o.end}${o.areaName ? `<span class="tag" style="background:${cc.bg};color:${cc.fg}">${esc(o.areaName)}</span>` : ''}</b>
        <span>Von der Personalabteilung angeboten${o.note ? `: „${esc(o.note)}“` : ''}</span>
        <span class="num">Für dich etwa ${eur.format(c.sum)}, ${hm(c.paid)} bezahlt</span>
      </div>
      ${o.requested
        ? `<div class="swapstate"><span class="pill wait">Gemeldet, wartet auf HR</span><button class="linkbtn" data-unopen="${o.id}">Zurückziehen</button></div>`
        : `<button class="btn primary" data-open="${o.id}">Ich übernehme</button>`}
    </div>`;
  }).join('') : '<div class="none">Gerade gibt es keine offenen Schichten.</div>';

  const ol = $('offerList');
  ol.innerHTML = offers.length ? offers.map(o => {
    const c = calc(o, set), cc = PALETTE[o.areaColor % PALETTE.length];
    return `<div class="swapcard">
      <div class="l">
        <b class="num">${shortDate(o.date)} &nbsp;${o.start} bis ${o.end}${o.areaName ? `<span class="tag" style="background:${cc.bg};color:${cc.fg}">${esc(o.areaName)}</span>` : ''}</b>
        <span>von ${esc(o.fromName)}${o.offerNote ? `: „${esc(o.offerNote)}“` : ''}</span>
        <span class="num">Für dich etwa ${eur.format(c.sum)}, ${hm(c.paid)} bezahlt</span>
      </div>
      ${o.swapTo === me.id
        ? '<div class="swapstate"><span class="pill wait">Angefragt, wartet auf HR</span><button class="linkbtn" data-untake="' + o.id + '">Zurückziehen</button></div>'
        : `<button class="btn primary" data-take="${o.id}">Übernahme anfragen</button>`}
    </div>`;
  }).join('') : '<div class="none">Gerade gibt niemand eine Schicht ab.</div>';

  const mine = upcoming.filter(s => !s.absence).sort(byTime);
  $('myList').innerHTML = mine.length ? mine.map(s => `<div class="swapcard${s.offered ? ' offered' : ''}">
      <div class="l">
        <b class="num">${shortDate(s.date)} &nbsp;${s.start} bis ${s.end}${tag(areaOf(s.area))}</b>
        <span>${!s.offered ? 'Nicht freigegeben' : s.swapTo ? `${esc(s.swapToName)} möchte übernehmen, wartet auf Bestätigung durch HR` : `Zum Tausch freigegeben${s.offerNote ? `: „${esc(s.offerNote)}“` : ''}`}</span>
      </div>
      ${s.offered ? `<button class="btn" data-unoffer="${s.id}">Zurücknehmen</button>` : `<button class="btn" data-offer="${s.id}">Freigeben</button>`}
    </div>`).join('') : '<div class="none">In den nächsten 60 Tagen hast du keine Schichten.</div>';
}

async function afterSwap(msg) {
  cache = {};
  await Promise.all([loadUpcoming(), ensureYear(view.getFullYear())]);
  render();
  toast(msg);
}
$('offerList').addEventListener('click', async e => {
  const un = e.target.closest('[data-untake]');
  if (un) {
    try { await api('DELETE', `/api/me/offers/${un.dataset.untake}/request`); await afterSwap('Anfrage zurückgezogen.'); } catch (err) { toast(err.message); }
    return;
  }
  const b = e.target.closest('[data-take]');
  if (!b || !armed(b, 'Wirklich anfragen?')) return;
  b.disabled = true;
  try {
    await api('POST', `/api/me/offers/${b.dataset.take}/request`);
    await afterSwap('Angefragt. Die Personalabteilung muss noch zustimmen.');
  } catch (err) {
    toast(err.message);
    await loadUpcoming().catch(() => {});
    render();
  }
});
$('openList').addEventListener('click', async e => {
  const un = e.target.closest('[data-unopen]'), b = e.target.closest('[data-open]');
  if (un) {
    try { await api('DELETE', `/api/me/open-shifts/${un.dataset.unopen}/request`); await afterSwap('Meldung zurückgezogen.'); } catch (err) { toast(err.message); }
    return;
  }
  if (!b || !armed(b, 'Wirklich melden?')) return;
  b.disabled = true;
  try {
    await api('POST', `/api/me/open-shifts/${b.dataset.open}/request`);
    await afterSwap('Gemeldet. Die Personalabteilung entscheidet, wer die Schicht bekommt.');
  } catch (err) {
    toast(err.message);
    await loadUpcoming().catch(() => {});
    render();
  }
});
let offerShift = null;
$('myList').addEventListener('click', async e => {
  const off = e.target.closest('[data-offer]'), un = e.target.closest('[data-unoffer]');
  if (off) {
    offerShift = upcoming.find(s => s.id === Number(off.dataset.offer));
    $('offInfo').textContent = `${longDate(offerShift.date, true)}, ${offerShift.start} bis ${offerShift.end} Uhr`;
    $('offNote').value = '';
    $('scrimOffer').classList.add('open');
    $('offNote').focus();
  } else if (un) {
    try {
      await api('DELETE', `/api/me/shifts/${un.dataset.unoffer}/offer`);
      await afterSwap('Freigabe zurückgenommen.');
    } catch (err) { toast(err.message); }
  }
});
const closeOffer = () => $('scrimOffer').classList.remove('open');
$('offCancel').onclick = closeOffer;
$('offerForm').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api('POST', `/api/me/shifts/${offerShift.id}/offer`, { note: $('offNote').value.trim() });
    closeOffer();
    await afterSwap('Schicht zum Tausch freigegeben.');
  } catch (err) { toast(err.message); }
});

/* ===== Profil ===== */
const ibanFmt = v => String(v || '').replace(/\s+/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
function renderProfile() {
  const p = me.profile, s = p.settings, mini = isMini();
  const f = $('pdForm').elements, req = me.personalReq, pd = req || me.personal || {};
  $('pdReq').hidden = !req;
  if (req) $('pdReqText').textContent = 'Bis dahin gelten deine bisherigen Daten. Unten siehst du die beantragten Angaben.';
  if (!$('pdForm').contains(document.activeElement)) {
    ['street', 'zip', 'city', 'phone', 'email', 'holder', 'bic'].forEach(n => { f[n].value = pd[n] || ''; });
    f.iban.value = ibanFmt(pd.iban);
  }
  const rows = [
    ['Name', esc(me.name)],
    ['Benutzername', esc(me.username)],
    ['Beschäftigung', mini ? 'Minijob' : 'Teilzeit'],
    ['Standort', esc(p.location || 'Nicht festgelegt')],
    ['Stundenlohn', eur.format(s.wage)],
    ['Zuschlag', `${s.pct.toLocaleString('de-DE')} % von ${s.from} bis ${s.to} Uhr`],
    ...(mini ? [['Monatsgrenze', eur.format(s.limit)]] : [])
  ];
  $('pfContract').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd class="num">${v}</dd></div>`).join('');
  $('pfAreas').innerHTML = p.areas.map(tag).join('');
  $('rulesNote').textContent = mini
    ? 'Eine Schicht zählt zu dem Monat, in dem sie beginnt. Alle Beträge sind brutto und ohne Gewähr; maßgeblich ist deine Lohnabrechnung.'
    : 'Eine Schicht zählt zu dem Monat, in dem sie beginnt. Alle Beträge sind brutto, ohne Steuern und Sozialabgaben; maßgeblich ist deine Lohnabrechnung.';
}
$('pdForm').elements.iban.addEventListener('blur', e => { e.target.value = ibanFmt(e.target.value); });
$('pdForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = $('pdForm').elements, msg = $('pdMsg');
  const body = {};
  ['street', 'zip', 'city', 'phone', 'email', 'holder', 'iban', 'bic'].forEach(n => { body[n] = f[n].value.trim(); });
  const btn = $('pdForm').querySelector('[type=submit]');
  btn.disabled = true;
  try {
    me = await api('PUT', '/api/me/personal', body);
    renderProfile();
    msg.textContent = me.personalReq ? 'Änderung beantragt. Die Personalabteilung bestätigt sie.' : 'Keine Änderung gegenüber deinen gespeicherten Daten.';
    msg.classList.add('ok');
  } catch (err) {
    msg.textContent = err.message; msg.classList.remove('ok');
  } finally { btn.disabled = false; }
});

$('pdReqCancel').onclick = async () => {
  try {
    me = await api('DELETE', '/api/me/personal');
    $('pdForm').querySelectorAll('input').forEach(i => i.blur());
    renderProfile();
    $('pdMsg').textContent = 'Antrag zurückgezogen.'; $('pdMsg').classList.add('ok');
  } catch (err) { toast(err.message); }
};

/* ===== Schicht ansehen ===== */
function openDay(list) {
  const set = S();
  $('dayTitle').textContent = longDate(list[0].date, true);
  $('dayBody').innerHTML = list.slice().sort(byTime).map(s => {
    const c = calc(s, set), ab = absOf(s);
    return `<div class="detail">
      <div class="dhead"><b class="num">${s.start} bis ${s.end}</b>${tag(areaOf(s.area))}${absTag(s)}</div>
      ${isPlanned(s) ? '<p class="shnote absnote">Geplant. Der Verdienst zählt erst, wenn die Schicht begonnen hat.</p>' : ''}
      ${ab ? `<p class="shnote absnote">${s.absence === 'cancelled' ? 'Diese Schicht wurde von der Personalabteilung abgesagt und wird nicht bezahlt.' : ab.paid ? 'Diese Zeit wird bezahlt.' : 'Diese Zeit wird nicht bezahlt.'}</p>` : ''}
      ${s.offered ? `<p class="shnote absnote">${s.swapTo ? `${esc(s.swapToName)} möchte übernehmen, wartet auf HR.` : 'Zum Tausch freigegeben.'}</p>` : ''}
      ${s.note ? `<p class="shnote">${esc(s.note)}</p>` : ''}
      <dl class="kv">
        <div><dt>Pause</dt><dd class="num">${c.brk ? `${s.brkStart} bis ${s.brkEnd}` : 'keine'}</dd></div>
        <div><dt>Bezahlte Zeit</dt><dd class="num">${hm(c.paid)}</dd></div>
        <div><dt>Davon mit Zuschlag</dt><dd class="num">${c.bonusMin ? hm(c.bonusMin) : '–'}</dd></div>
        <div><dt>Grundlohn</dt><dd class="num">${eur.format(c.base)}</dd></div>
        <div><dt>Zuschlag</dt><dd class="num">${eur.format(c.bonus)}</dd></div>
        <div class="total"><dt>${isPlanned(s) ? 'Voraussichtlich (brutto)' : 'Verdienst (brutto)'}</dt><dd class="num">${eur.format(c.sum)}</dd></div>
      </dl>
    </div>`;
  }).join('');
  $('scrim').classList.add('open');
  $('dayClose').focus();
}
const closeDay = () => $('scrim').classList.remove('open');
$('dayClose').onclick = closeDay;
['scrim', 'scrimOffer'].forEach(id => $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).classList.remove('open'); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeDay(); closeOffer(); } });

/* ===== Navigation ===== */
function showPage(name) {
  page = PAGES.includes(name) ? name : 'home';
  PAGES.forEach(n => { $('page' + n[0].toUpperCase() + n.slice(1)).hidden = n !== page; });
  document.querySelectorAll('.navitem').forEach(b => b.setAttribute('aria-current', b.dataset.page === (GROUP[page] || page) ? 'page' : 'false'));
  window.scrollTo(0, 0);
  if (page === 'tickets') Tickets.load();
  load();
}
async function load() {
  try {
    if (page === 'year') await ensureYear(yearSel);
    else await Promise.all([ensureYear(view.getFullYear()), ensureAvail()]);
  } catch (e) { toast(e.message); }
  render();
}
document.querySelectorAll('.navitem').forEach(b => { b.onclick = () => showPage(b.dataset.page); });
$('subtabs').addEventListener('click', e => { const b = e.target.closest('[data-sub]'); if (b) showPage(b.dataset.sub); });
const move = delta => {
  if (page === 'year') yearSel += delta; else view = new Date(view.getFullYear(), view.getMonth() + delta, 1);
  load();
};
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('logout').onclick = logout;
bindPwForm($('pwForm'), $('pwMsg'));

/* Änderungen regelmäßig holen, aber nicht während man etwas eingibt */
async function quietRefresh() {
  if (document.querySelector('.scrim.open')) return;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  try { await refresh(); } catch (e) { /* nächster Versuch später */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) quietRefresh(); });
setInterval(quietRefresh, 60000);

(async () => {
  try { await refresh(); showPage('home'); } catch (e) { toast(e.message); }
})();

/* ===== Übersicht herunterladen ===== */
(() => {
  const y = new Date().getFullYear(), m = new Date().getMonth();
  $('dlYear').innerHTML = [y - 2, y - 1, y, y + 1].map(v => `<option value="${v}"${v === y ? ' selected' : ''}>${v}</option>`).join('');
  $('dlMonth').innerHTML = MONTHS.map((n, i) => `<option value="${i + 1}"${i === m ? ' selected' : ''}>${n}</option>`).join('');
  $('dlKind').onchange = () => { $('dlMonthWrap').hidden = $('dlKind').value === 'year'; };
})();
const dlRange = () => {
  const y = Number($('dlYear').value), mo = $('dlKind').value === 'month' ? Number($('dlMonth').value) : 0;
  return mo ? { y, mo, from: `${y}-${pad(mo)}-01`, to: key(y, mo - 1, new Date(y, mo, 0).getDate()), label: `${MONTHS[mo - 1]} ${y}`, file: `${y}-${pad(mo)}` }
    : { y, mo, from: `${y}-01-01`, to: `${y}-12-31`, label: String(y), file: String(y) };
};
$('dlPdf').onclick = () => {
  const r = dlRange();
  window.open(`/uebersicht?y=${r.y}${r.mo ? '&m=' + r.mo : ''}`, '_blank');
};
$('dlCsv').onclick = async () => {
  const r = dlRange(), set = S();
  let list;
  try { list = await api('GET', `/api/me/shifts?from=${r.from}&to=${r.to}`); } catch (e) { return toast(e.message); }
  const money = v => v.toFixed(2).replace('.', ',');
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Datum', 'Wochentag', 'Beginn', 'Ende', 'Pause', 'Art', 'Bereich', 'Status', 'Bezahlte Stunden', 'Davon mit Zuschlag', 'Grundlohn €', 'Zuschlag €', 'Summe €']];
  const tot = { done: 0, plan: 0, paid: 0 };
  list.forEach(s => {
    const c = calc(s, set), ab = absOf(s), a = areaOf(s.area), fut = isPlanned(s);
    if (fut) tot.plan += c.sum; else { tot.done += c.sum; tot.paid += c.paid; }
    rows.push([deDate(s.date), WD[new Date(s.date + 'T00:00').getDay()], s.start, s.end, c.brk ? `${s.brkStart}-${s.brkEnd}` : '',
      ab ? ab.name : 'Schicht', a ? a.name : '', fut ? 'geplant' : 'gearbeitet', decH(c.paid), decH(c.bonusMin), money(c.base), money(c.bonus), money(c.sum)]);
  });
  rows.push([], ['Summe gearbeitet', '', '', '', '', '', '', '', decH(tot.paid), '', '', '', money(tot.done)]);
  if (tot.plan) rows.push(['Noch geplant', '', '', '', '', '', '', '', '', '', '', '', money(tot.plan)]);
  rows.push([], [`${me.name}, Übersicht ${r.label}, erstellt am ${new Date().toLocaleDateString('de-DE')}. Alle Beträge brutto und ohne Gewähr.`]);
  const csv = '﻿' + rows.map(x => x.map(q).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = `schichten-${r.file}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
