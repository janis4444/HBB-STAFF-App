// Konfiguration durch HR, Checklisten und Kalender-Abo.
import { query, tx } from './db.js';

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const int = (v, def, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= max ? n : def; };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const rows = async (sql, p = []) => (await query(sql, p)).rows;

/* ===== Konfiguration ===== */
export const ACCENTS = ['cyan', 'blue', 'violet', 'green', 'orange', 'pink'];
const FEATURES = { availability: true, swap: true, open: true, leave: true, sick: true, tickets: true, calendar: true, checklists: true, earnings: true, team: false };
const RULES = { leaveNotice: [0, 365], leaveMax: [62, 365], availNotice: [0, 90], swapNotice: [0, 90] };
export const BASE = { wage: 14, pct: 15, from: '00:00', to: '06:00', limit: 603, brkStart: '22:00', brkEnd: '22:45', defStart: '18:45', defEnd: '01:25' };

/* Fehlende Werte mit Vorgaben auffüllen, damit alte Stände immer funktionieren */
export function fullConfig(c = {}) {
  return {
    name: c.name || 'Bergfels Staff',
    accent: ACCENTS.includes(c.accent) ? c.accent : 'cyan',
    features: { ...FEATURES, ...c.features },
    rules: { ...Object.fromEntries(Object.entries(RULES).map(([k, v]) => [k, v[0]])), sickHint: '', ...c.rules },
    defaults: { ...BASE, ...c.defaults },
    templates: c.templates || [],
    contacts: c.contacts || []
  };
}
/* Nur die mitgeschickten Teile ändern */
export function mergeConfig(cur, b, fail) {
  const n = structuredClone(cur);
  if (b.name !== undefined) { n.name = str(b.name, 40); if (!n.name) fail(400, 'Bitte einen Namen eintragen.'); }
  if (b.accent !== undefined && ACCENTS.includes(b.accent)) n.accent = b.accent;
  for (const k of Object.keys(FEATURES)) if (typeof b.features?.[k] === 'boolean') n.features[k] = b.features[k];
  for (const [k, [, max]] of Object.entries(RULES)) if (b.rules?.[k] !== undefined) n.rules[k] = int(b.rules[k], n.rules[k], max);
  if (n.rules.leaveMax < 1) n.rules.leaveMax = 1;
  if (b.rules?.sickHint !== undefined) n.rules.sickHint = str(b.rules.sickHint, 300);
  if (b.defaults) {
    const d = { ...n.defaults };
    for (const [k, max] of [['wage', 1000], ['pct', 500], ['limit', 100000]]) {
      const v = Number(b.defaults[k]);
      if (b.defaults[k] !== undefined && b.defaults[k] !== '' && Number.isFinite(v) && v >= 0 && v <= max) d[k] = Math.round(v * 100) / 100;
    }
    for (const k of ['from', 'to', 'defStart', 'defEnd']) if (TIME.test(b.defaults[k])) d[k] = b.defaults[k];
    if (b.defaults.brkStart !== undefined || b.defaults.brkEnd !== undefined) {
      const x = b.defaults.brkStart || '', y = b.defaults.brkEnd || '';
      if (!!x !== !!y || (x && (!TIME.test(x) || !TIME.test(y)))) fail(400, 'Bitte Pause von und bis ausfüllen oder beide leeren.');
      d.brkStart = x; d.brkEnd = y;
    }
    n.defaults = d;
  }
  if (Array.isArray(b.templates)) n.templates = b.templates.slice(0, 20).map(t => {
    const o = { name: str(t?.name, 40), start: t?.start, end: t?.end, brkStart: t?.brkStart || '', brkEnd: t?.brkEnd || '' };
    if (!o.name) fail(400, 'Jede Vorlage braucht einen Namen.');
    if (!TIME.test(o.start) || !TIME.test(o.end)) fail(400, 'Bitte Beginn und Ende angeben.');
    if (!!o.brkStart !== !!o.brkEnd || (o.brkStart && (!TIME.test(o.brkStart) || !TIME.test(o.brkEnd)))) fail(400, 'Bitte Pause von und bis ausfüllen oder beide leeren.');
    return o;
  });
  if (Array.isArray(b.contacts)) n.contacts = b.contacts.slice(0, 30).map(c => {
    const o = { name: str(c?.name, 60), role: str(c?.role, 60), phone: str(c?.phone, 40), email: str(c?.email, 120) };
    if (!o.name) fail(400, 'Bitte einen Namen eintragen.');
    if (o.phone && !/^[+0-9 ()/-]{3,40}$/.test(o.phone)) fail(400, 'Die Telefonnummer darf nur Ziffern, Leerzeichen und + ( ) / - enthalten.');
    if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) fail(400, 'Bitte eine gültige E-Mail-Adresse eintragen.');
    return o;
  });
  return n;
}

/* ===== Checklisten ===== */
// Nach Mitternacht läuft noch der Arbeitstag davor: Der Tag wechselt erst um 5 Uhr.
export const workDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() - 5 * 3600e3));
const listOut = c => ({ id: c.id, name: c.name, location: c.location, items: JSON.parse(c.items), active: !!c.active });
async function withChecks(lists, day) {
  if (!lists.length) return [];
  const checks = await rows('SELECT * FROM staff.checklist_checks WHERE date = ?', [day]);
  return lists.map(c => ({
    ...listOut(c), date: day,
    done: Object.fromEntries(checks.filter(x => x.checklist_id === c.id).map(x => [x.item_id, { name: x.user_name, at: x.at }]))
  }));
}
export async function myChecklists(m, p, body, user, location, fail) {
  const mine = (await rows('SELECT * FROM staff.checklists WHERE active = 1 ORDER BY sort, id')).filter(c => !c.location || !location || c.location === location);
  if (m === 'GET') return withChecks(mine, workDay());
  const c = mine.find(x => x.id === Number(p.split('/').pop()));
  if (m !== 'PUT' || !c) fail(404, 'Checkliste nicht gefunden.');
  if (!JSON.parse(c.items).some(i => i.id === body.itemId)) fail(409, 'Dieser Punkt wurde geändert. Bitte lade neu.');
  if (body.done) await query('INSERT INTO staff.checklist_checks (checklist_id, date, item_id, user_id, user_name) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', [c.id, workDay(), body.itemId, user.id, user.name]);
  else await query('DELETE FROM staff.checklist_checks WHERE checklist_id = ? AND date = ? AND item_id = ?', [c.id, workDay(), body.itemId]);
  return (await withChecks([c], workDay()))[0];
}
export async function hrChecklists(m, body, day, fail) {
  if (m === 'PUT') {
    const lists = (Array.isArray(body.lists) ? body.lists.slice(0, 40) : []).map((c, i) => ({
      id: int(c?.id, 0, 2e9), name: str(c?.name, 60), location: str(c?.location, 80), active: c?.active === false ? 0 : 1, sort: i + 1,
      items: (Array.isArray(c?.items) ? c.items.slice(0, 60) : []).map(x => ({ id: /^[a-z0-9]{4,20}$/.test(x?.id || '') ? x.id : crypto.randomUUID().replace(/-/g, '').slice(0, 12), text: str(x?.text, 200) })).filter(x => x.text)
    }));
    if (lists.some(c => !c.name)) fail(400, 'Jede Checkliste braucht einen Namen.');
    if (lists.some(c => !c.items.length)) fail(400, 'Bitte mindestens einen Punkt eintragen.');
    await tx(async () => {
      await query("DELETE FROM staff.checklists WHERE NOT (id = ANY(string_to_array(?, ',')::int[]))", [lists.map(c => c.id).join(',') || '0']);
      for (const c of lists) {
        const v = [c.name, c.location, JSON.stringify(c.items), c.active, c.sort];
        if (c.id) await query('UPDATE staff.checklists SET name = ?, location = ?, items = ?, active = ?, sort = ? WHERE id = ?', [...v, c.id]);
        else await query('INSERT INTO staff.checklists (name, location, items, active, sort) VALUES (?, ?, ?, ?, ?)', v);
      }
    });
  }
  return withChecks(await rows('SELECT * FROM staff.checklists ORDER BY sort, id'), day || workDay());
}

/* ===== Kalender-Abo (iCalendar) ===== */
const ics = t => String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const fold = line => { // höchstens 75 Bytes je Zeile
  const out = []; let cur = '', n = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (n + b > 73) { out.push(cur); cur = ' '; n = 1; }
    cur += ch; n += b;
  }
  return [...out, cur].join('\r\n');
};
export function calendarFeed(title, shifts, addDays) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const dt = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HBB Staff//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${ics(title)}`, 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Berlin', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE'];
  for (const s of shifts) {
    L.push('BEGIN:VEVENT', `UID:schicht-${s.id}@hbb-staff`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Europe/Berlin:${dt(s.date, s.start)}`, `DTEND;TZID=Europe/Berlin:${dt(s.end <= s.start ? addDays(s.date, 1) : s.date, s.end)}`,
      `SUMMARY:${ics(s.title)}`, ...(s.location ? [`LOCATION:${ics(s.location)}`] : []), ...(s.note ? [`DESCRIPTION:${ics(s.note)}`] : []), 'END:VEVENT');
  }
  return [...L, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
