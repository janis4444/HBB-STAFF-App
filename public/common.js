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
const hm = min => `${Math.floor(min / 60)} h ${pad(min % 60)} min`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const col = a => PALETTE[((a && a.c) || 0) % PALETTE.length];
const tag = a => a ? `<span class="tag" style="background:${col(a).bg};color:${col(a).fg}">${esc(a.name)}</span>` : '';
const shortDate = date => { const d = new Date(date + 'T00:00'); return `${WD[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.`; };
const longDate = (date, year) => new Date(date + 'T00:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

/* Abwesenheiten: bezahlte zählen wie die geplante Schicht, unbezahlte mit 0 € */
const ABSENCES = {
  vacation: { name: 'Urlaub', short: 'URL', paid: true },
  sickcert: { name: 'Krank mit Attest', short: 'AU', paid: true },
  sick: { name: 'Krank ohne LFZ', short: 'KR', paid: false },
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
