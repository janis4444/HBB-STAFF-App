/* Gemeinsame Hilfen für Anmeldung, Mitarbeiter- und HR-Seite */
const $ = id => document.getElementById(id);
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const PALETTE = [
  { bg: '#E6E3F6', fg: '#4B3F9E' }, { bg: '#FFF1CC', fg: '#7A5600' }, { bg: '#D5F0EC', fg: '#0F5F58' },
  { bg: '#FBE0E8', fg: '#9B1F46' }, { bg: '#DCE9FB', fg: '#1D4E9E' }, { bg: '#DDF0D6', fg: '#2C6B1C' }
];
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const isoDate = d => key(d.getFullYear(), d.getMonth(), d.getDate());
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
const hm = min => `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const col = a => PALETTE[((a && a.c) || 0) % PALETTE.length];
const tag = a => a ? `<span class="tag" style="background:${col(a).bg};color:${col(a).fg}">${esc(a.name)}</span>` : '';
const shortDate = date => { const d = new Date(date + 'T00:00'); return `${WD[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.`; };
const longDate = (date, year) => new Date(date + 'T00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

const initials = n => n.trim().split(/\s+/).map(w => w[0]).filter((c, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
const nl = t => esc(t).replace(/\n/g, '<br>');
const stamp = s => new Date(s.replace(' ', 'T') + 'Z');
/* „14:20“, „gestern“ oder „12.12.“ */
function ago(s) {
  const d = stamp(s), today = isoDate(new Date()), y = new Date(); y.setDate(y.getDate() - 1);
  return isoDate(d) === today ? d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : isoDate(d) === isoDate(y) ? 'Gestern' : `${d.getDate()}.${d.getMonth() + 1}.`;
}
const fullStamp = s => stamp(s).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ===== Symbole ===== */
const ICONS = {
  home: '<path d="M4 10.500 12 4l8 6.500V19a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19Z"/><path d="M9.500 20.500V14h5v6.500"/>',
  cal: '<rect x="3.500" y="5" width="17" height="15.500" rx="3"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
  inbox: '<path d="M3.500 13.500 6 5.800A1.800 1.800 0 0 1 7.700 4.500h8.600A1.800 1.800 0 0 1 18 5.800l2.500 7.700V18a1.800 1.800 0 0 1-1.800 1.800H5.300A1.800 1.800 0 0 1 3.500 18Z"/><path d="M3.500 13.500H8l1.500 2.500h5l1.500-2.500h4.500"/>',
  user: '<circle cx="12" cy="8" r="3.700"/><path d="M4.500 20c.9-3.900 3.900-6 7.500-6s6.600 2.100 7.500 6"/>',
  users: '<circle cx="9" cy="8.500" r="3.300"/><path d="M2.800 19.500c.7-3.500 3.200-5.300 6.200-5.300s5.500 1.800 6.200 5.300M15.500 5.500a3.300 3.300 0 0 1 0 6.200M17.500 14.500c2 .7 3.300 2.400 3.800 5"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15Z"/><path d="M10 20.800a2.200 2.200 0 0 0 4 0"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.200"/><circle cx="9" cy="17" r="2.200"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  chev: '<path d="m9 5.500 6.500 6.500L9 18.500"/>', back: '<path d="M15 5.500 8.500 12l6.500 6.500"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  sick: '<path d="M10 14.500V5.500a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0Z"/><path d="M12 9v8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>',
  moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10Z"/>',
  ticket: '<path d="M4 7.500A1.500 1.500 0 0 1 5.500 6h13A1.500 1.500 0 0 1 20 7.500v2a2.500 2.500 0 0 0 0 5v2a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 16.500v-2a2.500 2.500 0 0 0 0-5Z"/><path d="M14 9v1.200M14 13.800V15"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>', swap: '<path d="M7 4 3.500 7.500 7 11M3.500 7.500h13M17 13l3.500 3.500L17 20M20.500 16.500h-13"/>',
  euro: '<path d="M17.500 6.500A7 7 0 1 0 17.500 17.500M3.500 10.500h9M3.500 13.500h9"/>', bank: '<path d="m4 9.500 8-5 8 5ZM5.500 9.500v8M10 9.500v8M14 9.500v8M18.500 9.500v8M4 20h16"/>',
  doc: '<path d="M7 3.500h7l4.500 4.500v11a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500Z"/><path d="M14 3.500V8h4.500M9 12.500h6M9 16h4"/>',
  down: '<path d="M12 4v11M7 10.500l5 5 5-5M5 20h14"/>', lock: '<rect x="5" y="10.500" width="14" height="9.500" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  phone: '<path d="M6.500 4h3l1.500 4-2 1.500a11 11 0 0 0 5.500 5.500l1.500-2 4 1.500v3a2 2 0 0 1-2.200 2A16 16 0 0 1 4.500 6.200 2 2 0 0 1 6.500 4Z"/>',
  mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="m4.500 7.500 7.500 6 7.500-6"/>', list: '<path d="m4 6.500 1.500 1.500L8 5M4 16.500 5.500 18 8 15M11.500 7H20M11.500 17H20"/>',
  pin: '<path d="M12 21s6.500-5.800 6.500-11a6.500 6.500 0 0 0-13 0C5.500 15.200 12 21 12 21Z"/><circle cx="12" cy="10" r="2.300"/>', tag: '<path d="M4 11.500V5.500A1.500 1.500 0 0 1 5.500 4h6l8.500 8.500-7.500 7.500Z"/><path d="M8.500 8.500h.01"/>',
  cam: '<path d="M4 8.500A1.500 1.500 0 0 1 5.500 7H8l1.500-2.500h5L16 7h2.500A1.500 1.500 0 0 1 20 8.500V17a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 17Z"/><circle cx="12" cy="12.500" r="3.300"/>',
  send: '<path d="M12 19.500V5M5.500 11.500 12 5l6.500 6.500"/>', out: '<path d="M10 4.500H6.500A1.500 1.500 0 0 0 5 6v12a1.500 1.500 0 0 0 1.500 1.500H10M15 8l4 4-4 4M19 12h-9"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const chev = '<svg class="i chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.500 6.500 6.500L9 18.500"/></svg>';
/* Zeile in einer Einstellungsliste */
function row({ ic, c, emoji, label, sub, value, attr = '', tag: t = 'button', cls = '', right, arrow = true }) {
  return `<${t} class="row ${cls}" ${t === 'button' ? 'type="button" ' : ''}${attr}>${emoji ? `<span class="ic emoji">${esc(emoji)}</span>` : ic ? `<span class="ic" style="--c:${c || '#5B6975'}">${icon(ic)}</span>` : ''}<span class="rl">${label}${sub ? `<small>${sub}</small>` : ''}</span>${value !== undefined ? `<span class="rv">${value}</span>` : ''}${right || ''}${arrow && (t === 'button' || t === 'a') ? chev : ''}</${t}>`;
}

/* ===== Hinweis und Bestätigen durch zweimal Tippen ===== */
function toast(t) {
  const el = $('toast');
  el.textContent = t; el.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { el.hidden = true; }, 3800);
}
function disarm(btn) {
  if (btn.classList.contains('armed')) { btn.innerHTML = btn.dataset.label; btn.classList.remove('armed'); }
}
function armed(btn, label) {
  if (btn.classList.contains('armed')) return true;
  btn.dataset.label = btn.innerHTML;
  btn.textContent = label;
  btn.classList.add('armed');
  setTimeout(() => { if (btn.isConnected) disarm(btn); }, 4000);
  return false;
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };

/* ===== Fenster ===== */
const sheetInner = (title, body, foot) => `<div class="shead"><h3>${title}</h3><button type="button" class="iconbtn fill" data-close aria-label="Schließen">${icon('x')}</button></div><div class="sbody">${body}</div>${foot ? `<div class="sfoot">${foot}</div>` : ''}`;
const Sheet = (() => {
  let scrim, el, last;
  const make = () => {
    scrim = document.createElement('div'); scrim.className = 'scrim';
    el = document.createElement('form'); el.className = 'sheet'; el.tabIndex = -1; el.noValidate = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    scrim.appendChild(el); document.body.appendChild(scrim);
    scrim.addEventListener('mousedown', e => { if (e.target === scrim) close(); });
    el.addEventListener('click', e => { if (e.target.closest('[data-close]')) close(); });
  };
  /* click, input, change und submit gelten nur für dieses Fenster */
  const open = ({ title, body, foot, click, input, change, submit }) => {
    if (!el) make();
    if (!scrim.classList.contains('open')) last = document.activeElement;
    el.innerHTML = sheetInner(title, body, foot);
    el.onclick = click || null; el.oninput = input || null; el.onchange = change || null;
    el.onsubmit = async e => {
      e.preventDefault();
      if (!submit) return;
      const b = el.querySelector('[type=submit]'); if (b) b.disabled = true;
      try { await submit(e); } catch (err) { const m = el.querySelector('.msg'); if (m) m.textContent = err.message; else toast(err.message); }
      if (b && b.isConnected) b.disabled = false;
    };
    scrim.classList.add('open'); el.setAttribute('aria-label', el.querySelector('h3').textContent); el.focus({ preventScroll: true });
    return el;
  };
  const close = () => { if (!scrim || !scrim.classList.contains('open')) return; scrim.classList.remove('open'); el.innerHTML = ''; if (last && last.isConnected) last.focus({ preventScroll: true }); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  return { open, close, get el() { return el; } };
})();
const saveFoot = (label = 'Speichern', extra = '') => `<p class="msg" aria-live="polite"></p>${extra}<button type="submit" class="btn primary">${label}</button>`;

/* Abwesenheiten: bezahlte zählen wie die geplante Schicht, unbezahlte mit 0 € */
const ABSENCES = {
  vacation: { name: 'Urlaub', short: 'URL', paid: true },
  sickcert: { name: 'Krank (bezahlt)', short: 'KR', paid: true },
  sick: { name: 'Krank (unbezahlt)', short: 'KR', paid: false },
  unpaid: { name: 'Unbezahltes Frei', short: 'UF', paid: false },
  unex: { name: 'Unentschuldigtes Fehlen', short: 'UE', paid: false },
  cancelled: { name: 'Abgesagt', short: 'ABG', paid: false }
};
const absOf = s => (s && ABSENCES[s.absence]) || null;
const absTag = s => absOf(s) ? `<span class="tag abs-${s.absence}">${absOf(s).name}</span>` : '';

/* Verfügbarkeit, die Mitarbeiter je Tag angeben */
const AVAIL = { full: 'Ganztags verfügbar', part: 'Teilweise verfügbar', none: 'Nicht verfügbar' };
const availText = a => !a ? 'Keine Angabe' : a.status === 'part' ? `Verfügbar von ${a.start} bis ${a.end} Uhr` : AVAIL[a.status];
/* Passt die Schicht in die angegebene Verfügbarkeit? Ohne Angabe: ja */
function availFits(av, sh) {
  if (!av || av.status === 'full') return true;
  if (av.status === 'none') return false;
  const ws = toMin(av.start); let we = toMin(av.end); if (we <= ws) we += 1440;
  const s = toMin(sh.start); let e = toMin(sh.end); if (e <= s) e += 1440;
  return s >= ws && e <= we;
}

/* Hat die Schicht schon begonnen? Geplante zählen noch nicht zum Verdienst */
const startOf = s => new Date(`${s.date}T${s.start}`);
const isPlanned = s => startOf(s) > new Date();
const deDate = d => d.split('-').reverse().join('.');
const decH = min => (min / 60).toFixed(2).replace('.', ',');

/* Verdienst einer Schicht: Grundlohn plus Zuschlag im Zuschlagsfenster, Pause abgezogen */
function calc(sh, set) {
  const s = toMin(sh.start);
  let e = toMin(sh.end); if (e <= s) e += 1440;
  const total = e - s;
  const bs = toMin(set.from);
  let be = toMin(set.to); if (be <= bs) be += 1440;
  const wins = [-1, 0, 1].map(k => [bs + 1440 * k, be + 1440 * k]);
  let bonusMin = wins.reduce((a, w) => a + overlap(s, e, w[0], w[1]), 0);

  let b1 = 0, b2 = 0;
  if (sh.brkStart && sh.brkEnd) {
    let x = toMin(sh.brkStart); if (x < s) x += 1440;
    let y = toMin(sh.brkEnd); if (y <= x) y += 1440;
    b1 = Math.max(s, x); b2 = Math.min(e, y);
    if (b2 < b1) b2 = b1;
    bonusMin -= wins.reduce((a, w) => a + overlap(b1, b2, w[0], w[1]), 0);
  }
  const brk = b2 - b1;
  const ab = ABSENCES[sh.absence];
  if (ab && !ab.paid) return { total, paid: 0, brk, bonusMin: 0, base: 0, bonus: 0, sum: 0, unpaid: true };
  const paid = total - brk;
  bonusMin = Math.min(Math.max(bonusMin, 0), paid);
  const base = paid / 60 * set.wage;
  const bonus = bonusMin / 60 * set.wage * set.pct / 100;
  return { total, paid, brk, bonusMin, base, bonus, sum: base + bonus };
}

/* Anfrage an den Server; bei abgelaufener Anmeldung zurück zur Startseite */
async function api(method, url, body, opts = {}) {
  const headers = { 'X-Requested-With': 'schichtplaner' };
  if (body !== undefined && body !== null) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(url, { method, headers, credentials: 'same-origin', body: body == null ? undefined : JSON.stringify(body) });
  } catch (e) {
    throw new Error('Keine Verbindung zum Server.');
  }
  let data = null;
  try { data = await r.json(); } catch (e) { /* leere Antwort */ }
  if (r.status === 401 && !opts.stay) { location.href = '/'; throw new Error('Bitte melde dich an.'); }
  if (!r.ok) throw new Error((data && data.error) || `Fehler ${r.status}`);
  return data;
}

/* Formular „Passwort ändern“ mit den Feldern pwOld, pwNew, pwRep */
function bindPwForm(form, msgEl, onDone) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = form.elements, say = (t, ok) => { msgEl.textContent = t; msgEl.classList.toggle('ok', !!ok); };
    if (f.pwNew.value.length < 8) return say('Das neue Passwort braucht mindestens 8 Zeichen.');
    if (f.pwNew.value !== f.pwRep.value) return say('Die beiden neuen Passwörter stimmen nicht überein.');
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await api('POST', '/api/me/password', { old: f.pwOld.value, password: f.pwNew.value });
      form.reset();
      say('Passwort geändert.', true);
      if (onDone) onDone();
    } catch (err) {
      say(err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

async function logout() {
  try { await api('POST', '/api/logout', {}, { stay: true }); } catch (e) { /* trotzdem abmelden */ }
  location.href = '/';
}
