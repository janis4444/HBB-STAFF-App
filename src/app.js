// Anwendungslogik (aus dem alten server.js übernommen).
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { db, tx, ctx, query } from './db.js';
import { ticketsApi, ticketBadge } from './tickets.js';
import { fullConfig, mergeConfig, myChecklists, hrChecklists, calendarFeed } from './extras.js';

const SESSION_MS = 14 * 24 * 3600e3;

/* Der für Mitarbeiter sichtbare Stand einer Schicht */
const snap = s => JSON.stringify({
  user_id: s.user_id, date: s.date, start_time: s.start_time, end_time: s.end_time, brk_start: s.brk_start, brk_end: s.brk_end,
  area: s.area, note: s.note, absence: s.absence || ''
});
const st = {
  countHr: db.prepare(`SELECT COUNT(*)::int AS n FROM staff.users WHERE role = 'hr'`),
  userById: db.prepare(`SELECT * FROM staff.users WHERE id = ?`),
  userByName: db.prepare(`SELECT * FROM staff.users WHERE lower(username) = lower(?)`),
  listByRole: db.prepare(`SELECT * FROM staff.users WHERE role = ? ORDER BY lower(name)`),
  insertUser: db.prepare(`INSERT INTO staff.users (username, name, role, pw_hash, must_change, profile) VALUES (?, ?, ?, ?, 1, ?)`),
  updateEmp: db.prepare(`UPDATE staff.users SET username = ?, name = ?, profile = ? WHERE id = ? AND role = 'emp'`),
  setPw: db.prepare(`UPDATE staff.users SET pw_hash = ?, must_change = ? WHERE id = ?`),
  deleteUser: db.prepare(`DELETE FROM staff.users WHERE id = ?`),

  insertSession: db.prepare(`INSERT INTO staff.sessions (token_hash, user_id, expires) VALUES (?, ?, ?)`),
  getSession: db.prepare(`SELECT u.*, s.token_hash, s.expires FROM staff.sessions s JOIN staff.users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?`),
  touchSession: db.prepare(`UPDATE staff.sessions SET expires = ? WHERE token_hash = ?`),
  deleteSession: db.prepare(`DELETE FROM staff.sessions WHERE token_hash = ?`),
  deleteUserSessions: db.prepare(`DELETE FROM staff.sessions WHERE user_id = ?`),
  deleteOtherSessions: db.prepare(`DELETE FROM staff.sessions WHERE user_id = ? AND token_hash <> ?`),
  purgeSessions: db.prepare(`DELETE FROM staff.sessions WHERE expires <= ?`),

  shiftsRange: db.prepare(`SELECT * FROM staff.shifts WHERE deleted = 0 AND date BETWEEN ? AND ? ORDER BY date, start_time`),
  shiftsRangeUser: db.prepare(`SELECT * FROM staff.shifts WHERE deleted = 0 AND user_id = ? AND date BETWEEN ? AND ? ORDER BY date, start_time`),
  shiftsByUser: db.prepare(`SELECT * FROM staff.shifts WHERE deleted = 0 AND user_id = ? ORDER BY date, start_time`),
  myPublished: db.prepare(`SELECT * FROM staff.shifts WHERE pub <> '' AND (nullif(pub, '')::jsonb->>'user_id')::int = ? AND nullif(pub, '')::jsonb->>'date' BETWEEN ? AND ?`),
  dirtyShifts: db.prepare(`SELECT * FROM staff.shifts WHERE dirty = 1`),
  publishShift: db.prepare(`UPDATE staff.shifts SET pub = ?, dirty = 0 WHERE id = ?`),
  markDeleted: db.prepare(`UPDATE staff.shifts SET deleted = 1, dirty = 1, offered = 0, offer_note = '', swap_to = 0 WHERE id = ?`),
  setPub: db.prepare(`UPDATE staff.shifts SET pub = ?, dirty = 0 WHERE id = ?`),
  shiftById: db.prepare(`SELECT * FROM staff.shifts WHERE id = ?`),
  insertShift: db.prepare(`INSERT INTO staff.shifts (user_id, date, start_time, end_time, brk_start, brk_end, area, note, absence, updated_by, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`),
  updateShift: db.prepare(`UPDATE staff.shifts SET user_id = ?, date = ?, start_time = ?, end_time = ?, brk_start = ?, brk_end = ?, area = ?, note = ?, absence = ?, offered = ?, offer_note = ?, updated_by = ?, updated_at = staff.now_text(), dirty = 1 WHERE id = ?`),
  deleteShift: db.prepare(`DELETE FROM staff.shifts WHERE id = ?`),

  setPersonal: db.prepare(`UPDATE staff.users SET personal = ? WHERE id = ?`),
  setPersonalReq: db.prepare(`UPDATE staff.users SET personal_req = ?, personal_req_at = CASE WHEN ? = '' THEN '' ELSE staff.now_text() END WHERE id = ?`),

  setOffer: db.prepare(`UPDATE staff.shifts SET offered = ?, offer_note = ?, swap_to = 0 WHERE id = ?`),
  setSwapTo: db.prepare(`UPDATE staff.shifts SET swap_to = ? WHERE id = ?`),
  // Ein bestätigter Tausch gilt sofort, auch im freigegebenen Stand
  transferShift: db.prepare(`UPDATE staff.shifts SET user_id = ?1::int, area = ?2::text, pub = (pub::jsonb || jsonb_build_object('user_id', ?1::int, 'area', ?2::text))::text, offered = 0, offer_note = '', swap_to = 0, updated_by = ?3, updated_at = staff.now_text() WHERE id = ?4 AND offered = 1 AND swap_to = ?5 AND pub <> ''`),
  openOffers: db.prepare(`SELECT s.*, u.name AS owner_name, u.profile AS owner_profile FROM staff.shifts s JOIN staff.users u ON u.id = s.user_id WHERE s.offered = 1 AND s.deleted = 0 AND s.pub <> '' AND nullif(s.pub, '')::jsonb->>'date' >= ? ORDER BY s.date, s.start_time`),
  insertSwap: db.prepare(`INSERT INTO staff.swaps (shift_id, date, start_time, end_time, from_name, to_name, by_name) VALUES (?, ?, ?, ?, ?, ?, ?)`),
  recentSwaps: db.prepare(`SELECT * FROM staff.swaps ORDER BY id DESC LIMIT 50`),

  availRange: db.prepare(`SELECT * FROM staff.availability WHERE date BETWEEN ? AND ? ORDER BY date`),
  availRangeUser: db.prepare(`SELECT * FROM staff.availability WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date`),
  upsertAvail: db.prepare(`INSERT INTO staff.availability (user_id, date, status, start_time, end_time, note) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET status = excluded.status, start_time = excluded.start_time, end_time = excluded.end_time, note = excluded.note, updated_at = staff.now_text()`),
  deleteAvail: db.prepare(`DELETE FROM staff.availability WHERE user_id = ? AND date = ?`),

  getSetting: db.prepare(`SELECT value FROM staff.settings WHERE key = ?`),
  putSetting: db.prepare(`INSERT INTO staff.settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`),
  setProfile: db.prepare(`UPDATE staff.users SET profile = ? WHERE id = ?`),
  renameNoticeLoc: db.prepare(`UPDATE staff.notices SET location = ? WHERE location = ?`),
  renameOpenLoc: db.prepare(`UPDATE staff.open_shifts SET location = ? WHERE location = ?`),

  openShiftsFrom: db.prepare(`SELECT * FROM staff.open_shifts WHERE date >= ? ORDER BY date, start_time`),
  openShiftById: db.prepare(`SELECT * FROM staff.open_shifts WHERE id = ?`),
  insertOpen: db.prepare(`INSERT INTO staff.open_shifts (date, start_time, end_time, brk_start, brk_end, area, location, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  updateOpen: db.prepare(`UPDATE staff.open_shifts SET date = ?, start_time = ?, end_time = ?, brk_start = ?, brk_end = ?, area = ?, location = ?, note = ? WHERE id = ?`),
  deleteOpen: db.prepare(`DELETE FROM staff.open_shifts WHERE id = ?`),
  purgeOpen: db.prepare(`DELETE FROM staff.open_shifts WHERE date < ?`),
  openReqs: db.prepare(`SELECT r.user_id, r.at, u.name FROM staff.open_requests r JOIN staff.users u ON u.id = r.user_id WHERE r.open_id = ? ORDER BY r.at`),
  addOpenReq: db.prepare(`INSERT INTO staff.open_requests (open_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING`),
  delOpenReq: db.prepare(`DELETE FROM staff.open_requests WHERE open_id = ? AND user_id = ?`),
  myOpenReqs: db.prepare(`SELECT open_id FROM staff.open_requests WHERE user_id = ?`),

  myLeave: db.prepare(`SELECT * FROM staff.leave_requests WHERE user_id = ? ORDER BY date_from DESC LIMIT 100`),
  leaveById: db.prepare(`SELECT * FROM staff.leave_requests WHERE id = ?`),
  leaveOverlap: db.prepare(`SELECT * FROM staff.leave_requests WHERE user_id = ? AND status IN ('pending', 'approved') AND date_from <= ? AND date_to >= ? AND (type = 'sick') = (?::int = 1)`),
  userByCal: db.prepare(`SELECT * FROM staff.users WHERE cal_token = ? AND cal_token <> ''`),
  setCal: db.prepare(`UPDATE staff.users SET cal_token = ? WHERE id = ?`),
  teamPublished: db.prepare(`SELECT s.*, u.name AS uname, u.profile AS uprofile FROM staff.shifts s JOIN staff.users u ON u.id = (nullif(s.pub, '')::jsonb->>'user_id')::int WHERE s.pub <> '' AND nullif(s.pub, '')::jsonb->>'date' BETWEEN ? AND ?`),
  insertLeave: db.prepare(`INSERT INTO staff.leave_requests (user_id, type, date_from, date_to, note) VALUES (?, ?, ?, ?, ?)`),
  setLeave: db.prepare(`UPDATE staff.leave_requests SET status = ?, hr_note = ?, decided_by = ?, decided_at = staff.now_text() WHERE id = ?`),
  pendingLeave: db.prepare(`SELECT l.*, u.name FROM staff.leave_requests l JOIN staff.users u ON u.id = l.user_id WHERE l.status = 'pending' ORDER BY l.date_from`),
  decidedLeave: db.prepare(`SELECT l.*, u.name FROM staff.leave_requests l JOIN staff.users u ON u.id = l.user_id WHERE l.status IN ('approved', 'rejected') ORDER BY l.decided_at DESC LIMIT 30`),
  // Genehmigte Abwesenheit gilt sofort, auch im freigegebenen Stand
  markAbsence: db.prepare(`UPDATE staff.shifts SET absence = ?1::text, offered = 0, offer_note = '', swap_to = 0, pub = CASE WHEN pub <> '' THEN (pub::jsonb || jsonb_build_object('absence', ?1::text))::text ELSE pub END
    WHERE user_id = ?2 AND deleted = 0 AND date BETWEEN ?3 AND ?4`),
  // Absage durch HR gilt sofort, auch im freigegebenen Stand
  setCancelled: db.prepare(`UPDATE staff.shifts SET absence = ?1::text, offered = 0, offer_note = '', swap_to = 0, updated_by = ?2, updated_at = staff.now_text(),
    pub = CASE WHEN pub <> '' THEN (pub::jsonb || jsonb_build_object('absence', ?1::text))::text ELSE pub END WHERE id = ?3`),

  allNotices: db.prepare(`SELECT * FROM staff.notices ORDER BY pinned DESC, id DESC`),
  noticeById: db.prepare(`SELECT * FROM staff.notices WHERE id = ?`),
  insertNotice: db.prepare(`INSERT INTO staff.notices (title, body, level, location, starts, ends, pinned, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
  updateNotice: db.prepare(`UPDATE staff.notices SET title = ?, body = ?, level = ?, location = ?, starts = ?, ends = ?, pinned = ?, updated_at = staff.now_text() WHERE id = ?`),
  pinNotice: db.prepare(`UPDATE staff.notices SET pinned = ? WHERE id = ?`),
  deleteNotice: db.prepare(`DELETE FROM staff.notices WHERE id = ?`),
  clearReads: db.prepare(`DELETE FROM staff.notice_reads WHERE notice_id = ?`),
  markRead: db.prepare(`INSERT INTO staff.notice_reads (notice_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING`),
  myReads: db.prepare(`SELECT notice_id FROM staff.notice_reads WHERE user_id = ?`),
  readersOf: db.prepare(`SELECT u.name FROM staff.notice_reads r JOIN staff.users u ON u.id = r.user_id WHERE r.notice_id = ? ORDER BY lower(u.name)`)
};

/* ===== Einstellungen: Standorte und Abteilungen zentral ===== */
const getSetting = (k, def) => { const v = ctx.getStore().settings.get(k); return v ? JSON.parse(v) : def; };
const putSetting = (k, v) => {
  const s = JSON.stringify(v);
  ctx.getStore().settings.set(k, s);
  ctx.getStore().pending.push(st.putSetting.run(k, s));
};
const newDeptId = () => 'd' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const depts = () => getSetting('departments', []);
const locations = () => getSetting('locations', []);
const config = () => fullConfig(getSetting('config', {}));
const needs = (feature, msg = 'Diese Funktion ist ausgeschaltet.') => { if (!config().features[feature]) fail(403, msg); };

/* Abteilungen eines Mitarbeiters auf die zentrale Liste abbilden; unbekannte Namen werden neu angelegt */
function resolveAreas(list) {
  const all = depts(), out = [], map = {};
  let added = false;
  for (const a of list) {
    let d = all.find(x => x.id === a.id) || all.find(x => x.name.toLowerCase() === a.name.toLowerCase());
    if (!d) { d = { id: newDeptId(), name: a.name, c: a.c }; all.push(d); added = true; }
    map[a.id] = d.id;
    if (!out.some(o => o.id === d.id)) out.push({ id: d.id, name: d.name, c: d.c });
  }
  if (added) putSetting('departments', all);
  if (!out.length && all[0]) out.push({ ...all[0] });
  return { areas: out, map };
}
function ensureLocation(name) {
  const l = locations();
  if (name && !l.includes(name)) putSetting('locations', [...l, name].sort((a, b) => a.localeCompare(b, 'de')));
}

/* ===== Passwörter ===== */
const hashPw = async pw => (await query(`SELECT extensions.crypt(?, extensions.gen_salt('bf', 10)) AS h`, [pw])).rows[0].h;
const checkPw = async (pw, stored) => (await query(`SELECT extensions.crypt(?1, ?2) = ?2 AS ok`, [pw, stored])).rows[0].ok;
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';
function startPassword() {
  const b = crypto.randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) { s += ALPHA[b[i] % ALPHA.length]; if (i === 3 || i === 7) s += '-'; }
  return s;
}

/* ===== Prüfen und Bereinigen ===== */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/i;

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const num = (v, def, max) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : def; };
const time = (v, def) => TIME.test(v) ? v : def;
const optTime = (v, def) => v === '' ? '' : time(v, def);

const baseSettings = () => config().defaults;

function cleanProfile(p) {
  p = p && typeof p === 'object' ? p : {};
  const b = baseSettings(), s = p.settings && typeof p.settings === 'object' ? p.settings : {};
  const seen = new Set();
  let areas = (Array.isArray(p.areas) ? p.areas.slice(0, 20) : [])
    .map((a, i) => ({ id: str(a && a.id, 40) || 'a' + i, name: str(a && a.name, 40), c: Math.abs(parseInt(a && a.c, 10) || 0) % 6 }))
    .filter(a => a.name && !seen.has(a.id) && seen.add(a.id));
  const resolved = resolveAreas(areas);
  areas = resolved.areas;
  if (p.areaMap) Object.assign(p.areaMap, resolved.map);
  ensureLocation(str(p.location, 80));
  let brkStart = optTime(s.brkStart, b.brkStart), brkEnd = optTime(s.brkEnd, b.brkEnd);
  if (!brkStart || !brkEnd) brkStart = brkEnd = '';
  return {
    kind: p.kind === 'teilzeit' ? 'teilzeit' : 'minijob',
    location: str(p.location, 80),
    settings: {
      wage: num(s.wage, b.wage, 1000), pct: num(s.pct, b.pct, 500),
      from: time(s.from, b.from), to: time(s.to, b.to), limit: num(s.limit, b.limit, 100000),
      brkStart, brkEnd, defStart: time(s.defStart, b.defStart), defEnd: time(s.defEnd, b.defEnd)
    },
    areas
  };
}

function shiftFields(s, profile) {
  if (!s || typeof s !== 'object') fail(400, 'Ungültige Schicht.');
  if (!DATE.test(s.date)) fail(400, 'Bitte ein gültiges Datum angeben.');
  if (!TIME.test(s.start) || !TIME.test(s.end)) fail(400, 'Bitte Beginn und Ende angeben.');
  const bs = s.brkStart || '', be = s.brkEnd || '';
  if (!!bs !== !!be || (bs && (!TIME.test(bs) || !TIME.test(be)))) fail(400, 'Bitte Pause von und bis ausfüllen oder beide leeren.');
  const want = s.area ?? s.type;
  const area = profile.areas.some(a => a.id === want) ? want : profile.areas[0].id;
  const absence = ABSENCES.includes(s.absence) ? s.absence : '';
  return { date: s.date, start: s.start, end: s.end, brkStart: bs, brkEnd: be, area, note: str(s.note, 300), absence };
}
// Urlaub, Krank mit Attest, Krank ohne LFZ, Unbezahltes Frei, Unentschuldigtes Fehlen, von HR abgesagt
const ABSENCES = ['vacation', 'sickcert', 'sick', 'unpaid', 'unex', 'cancelled'];

/* Verfügbarkeit eines Tages; leerer Status löscht die Angabe */
function availFields(a, today) {
  if (!a || typeof a !== 'object' || !DATE.test(a.date)) fail(400, 'Ungültiger Tag.');
  if (a.date < today) fail(400, today > todayStr() ? `Änderungen sind erst ab dem ${today.split('-').reverse().join('.')} möglich.` : 'Vergangene Tage können nicht mehr geändert werden.');
  const status = ['full', 'part', 'none'].includes(a.status) ? a.status : '';
  let start = '', end = '';
  if (status === 'part') {
    if (!TIME.test(a.start) || !TIME.test(a.end)) fail(400, 'Bitte bei „teilweise“ von und bis angeben.');
    if (a.start === a.end) fail(400, 'Von und bis dürfen nicht gleich sein.');
    start = a.start; end = a.end;
  }
  return { date: a.date, status, start, end, note: status ? str(a.note, 200) : '' };
}

/* Urlaubs- und Freianträge */
const LEAVE = { vacation: 'Urlaub', unpaid: 'Unbezahltes Frei', sick: 'Krankmeldung' };
const leaveOut = l => ({
  id: l.id, userId: l.user_id, name: l.name, type: l.type, from: l.date_from, to: l.date_to, note: l.note,
  status: l.status, hrNote: l.hr_note, decidedBy: l.decided_by, decidedAt: l.decided_at, createdAt: l.created_at,
  days: dayNo(l.date_to) - dayNo(l.date_from) + 1
});

/* Mitteilungen */
function noticeFields(b) {
  const title = str(b.title, 120), body = str(b.body, 2000);
  if (!title) fail(400, 'Bitte einen Titel eintragen.');
  const starts = DATE.test(b.starts) ? b.starts : '', ends = DATE.test(b.ends) ? b.ends : '';
  if (starts && ends && ends < starts) fail(400, 'Das Ende liegt vor dem Beginn.');
  return { title, body, level: b.level === 'important' ? 'important' : 'info', location: str(b.location, 80), starts, ends, pinned: b.pinned ? 1 : 0 };
}
const noticeActive = (n, today, loc) => (!n.starts || n.starts <= today) && (!n.ends || n.ends >= today) && (!n.location || n.location === loc);
const noticeOut = n => ({ id: n.id, title: n.title, body: n.body, level: n.level, location: n.location, starts: n.starts, ends: n.ends, pinned: !!n.pinned, createdBy: n.created_by, updatedAt: n.updated_at });

/* Stammdaten, die der Mitarbeiter selbst pflegt */
function ibanOk(iban) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  let r = 0;
  for (const ch of digits) r = (r * 10 + Number(ch)) % 97;
  return r === 1;
}
function cleanPersonal(p, strict) {
  p = p && typeof p === 'object' ? p : {};
  const o = {
    street: str(p.street, 100), zip: str(p.zip, 10), city: str(p.city, 60),
    phone: str(p.phone, 40), email: str(p.email, 120), holder: str(p.holder, 80),
    iban: str(p.iban, 50).replace(/\s+/g, '').toUpperCase(), bic: str(p.bic, 20).replace(/\s+/g, '').toUpperCase()
  };
  if (strict) {
    if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) fail(400, 'Bitte eine gültige E-Mail-Adresse eintragen.');
    if (o.phone && !/^[+0-9 ()/-]{5,40}$/.test(o.phone)) fail(400, 'Die Telefonnummer darf nur Ziffern, Leerzeichen und + ( ) / - enthalten.');
    if (o.iban && !ibanOk(o.iban)) fail(400, 'Die IBAN ist nicht gültig. Bitte prüfe sie noch einmal.');
    if (o.bic && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(o.bic)) fail(400, 'Die BIC ist nicht gültig.');
  }
  return o;
}

/* Datum und Zeit für Tausch-Prüfungen */
const todayStr = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const dayNo = date => Date.parse(date + 'T00:00:00Z') / 864e5;
const addDays = (date, n) => new Date((dayNo(date) + n) * 864e5).toISOString().slice(0, 10);
const tMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
function span(s) {
  const a = dayNo(s.date) * 1440 + tMin(s.start_time);
  let b = dayNo(s.date) * 1440 + tMin(s.end_time);
  if (b <= a) b += 1440;
  return [a, b];
}
const sameLocation = (u1, u2) => {
  const a = JSON.parse(u1.profile).location, b = JSON.parse(u2.profile).location;
  return !a || !b || a === b;
};

const slug = s => String(s).toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');

async function uniqueUsername(base) {
  base = slug(base).slice(0, 28);
  if (base.length < 3) base = 'mitarbeiter';
  let u = base, i = 2;
  while ((await st.userByName.get(u))) u = base + i++;
  return u;
}
async function checkUsername(username, selfId) {
  if (!USERNAME.test(username)) fail(400, 'Der Benutzername braucht 3 bis 32 Zeichen: Buchstaben, Ziffern, Punkt, Strich oder Unterstrich.');
  const other = (await st.userByName.get(username));
  if (other && other.id !== selfId) fail(409, 'Dieser Benutzername ist schon vergeben.');
}
function checkNewPw(pw) {
  if (pw.length < 8) fail(400, 'Das neue Passwort braucht mindestens 8 Zeichen.');
  if (Buffer.byteLength(pw) > 72) fail(400, 'Das Passwort ist zu lang.');
}

/* ===== Ausgabe ===== */
const userOut = u => ({
  id: u.id, username: u.username, name: u.name, role: u.role, mustChange: !!u.must_change,
  ...(u.role === 'emp' ? {
    profile: JSON.parse(u.profile), personal: JSON.parse(u.personal || '{}'),
    personalReq: u.personal_req ? JSON.parse(u.personal_req) : null, personalReqAt: u.personal_req_at || ''
  } : {})
});
const nameOf = id => ctx.getStore().names.get(id) || '';
const shiftOut = s => ({
  id: s.id, userId: s.user_id, date: s.date, start: s.start_time, end: s.end_time, brkStart: s.brk_start, brkEnd: s.brk_end,
  area: s.area, note: s.note, absence: s.absence || '', offered: !!s.offered, offerNote: s.offer_note || '',
  swapTo: s.swap_to || 0, swapToName: nameOf(s.swap_to)
});
// Für HR: ist die Schicht neu oder geändert und noch nicht freigegeben?
const draftOf = s => !s.pub ? 'new' : s.dirty && s.pub !== snap(s) ? 'changed' : '';
const hrShiftOut = s => ({ ...shiftOut(s), draft: draftOf(s) });
// Für Mitarbeiter: nur der freigegebene Stand
const pubRow = s => s && s.pub && !s.deleted ? { ...s, ...JSON.parse(s.pub) } : null;
const pubOut = s => shiftOut({ ...s, ...JSON.parse(s.pub) });
const availOut = a => ({ userId: a.user_id, date: a.date, status: a.status, start: a.start_time, end: a.end_time, note: a.note });
const offerOut = s => {
  const o = pubOut(s), a = JSON.parse(s.owner_profile).areas.find(x => x.id === o.area);
  return { ...o, fromName: s.owner_name, areaName: a ? a.name : '', areaColor: a ? a.c : 0 };
};
/* Offene Schichten */
function openFields(b) {
  const f = shiftFields(b, { areas: depts() });
  const location = str(b.location, 80);
  if (location && !locations().includes(location)) fail(400, 'Diesen Standort gibt es nicht.');
  if (f.date < todayStr()) fail(400, 'Offene Schichten können nur für heute oder später angeboten werden.');
  return { ...f, location };
}
const openOut = o => {
  const d = depts().find(x => x.id === o.area);
  return {
    id: o.id, date: o.date, start: o.start_time, end: o.end_time, brkStart: o.brk_start, brkEnd: o.brk_end,
    area: o.area, areaName: d ? d.name : '', areaColor: d ? d.c : 0, location: o.location, note: o.note, createdBy: o.created_by, createdAt: o.created_at
  };
};
// Sichtbar für Mitarbeiter am selben Standort, die in der Abteilung eingesetzt werden können
const openVisible = (o, u) => {
  const p = JSON.parse(u.profile);
  return (!o.location || !p.location || o.location === p.location) && (!depts().some(d => d.id === o.area) || p.areas.some(a => a.id === o.area));
};
const asShift = o => ({ id: 0, date: o.date, start_time: o.start_time, end_time: o.end_time });
const swapOut = w => ({ id: w.id, date: w.date, start: w.start_time, end: w.end_time, fromName: w.from_name, toName: w.to_name, byName: w.by_name, at: w.at });

/* Überschneidet sich die Schicht mit etwas, das der Mitarbeiter schon hat? */
async function clashFor(userId, s) {
  const [a, b] = span(s);
  return (await st.shiftsRangeUser.all(userId, addDays(s.date, -1), addDays(s.date, 1))).find(x => { const [c, d] = span(x); return x.id !== s.id && c < b && a < d; });
}
const clashMsg = (who, x) => `${who} zu dieser Zeit schon etwas eingetragen (${x.date.split('-').reverse().join('.')}, ${x.start_time} bis ${x.end_time}).`;

const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  return new Response(body, { status, headers: { ...SEC_HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store', ...res.headers, ...extra } });
}
const json = (res, data, status = 200) => send(res, status, JSON.stringify(data));
const redirect = (res, to) => send(res, 302, null, 'text/plain; charset=utf-8', { Location: to });
async function file(res, name, req, env) {
  const r = await env.ASSETS.fetch(new URL('/' + name, req.url));
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries({ ...SEC_HEADERS, ...res.headers, 'Cache-Control': 'no-cache' })) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}
async function readJson(req, limit = 4e6) {
  const t = await req.text();
  if (t.length > limit) fail(413, 'Die Daten sind zu groß.');
  if (!t) return {};
  try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : {}; } catch { fail(400, 'Ungültige Daten.'); }
}

/* ===== Sitzungen ===== */
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
function cookies(req) {
  const o = {};
  String(req.headers.get('cookie') || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) { try { o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* kaputter Cookie */ } }
  });
  return o;
}
function setCookie(req, res, token, maxAgeSec) {
  const secure = new URL(req.url).protocol === 'https:';
  res.headers['Set-Cookie'] = `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}${secure ? '; Secure' : ''}`;
}
async function currentUser(req, res) {
  const token = cookies(req).sid;
  if (!token) return null;
  const now = Date.now();
  const u = (await st.getSession.get(sha(token), now));
  if (!u) return null;
  if (u.expires - now < SESSION_MS / 2) {
    (await st.touchSession.run(now + SESSION_MS, u.token_hash));
    setCookie(req, res, token, SESSION_MS / 1000);
  }
  return u;
}
/* Schutz gegen Passwort-Raten: 8 Fehlversuche, dann 15 Minuten Pause */
const clientIp = req => req.headers.get('cf-connecting-ip') || '';
const isLimited = async k => !!(await query('SELECT 1 FROM staff.login_fails WHERE k = ? AND n >= 8 AND until > ?', [k, Date.now()])).rows[0];
const noteFail = k => query(`INSERT INTO staff.login_fails AS f (k, n, until) VALUES (?1, 1, ?2)
  ON CONFLICT (k) DO UPDATE SET n = CASE WHEN f.until < ?3 THEN 1 ELSE f.n + 1 END,
  until = CASE WHEN f.until < ?3 THEN ?2 ELSE f.until END`, [k, Date.now() + 15 * 60e3, Date.now()]);

/* Erster HR-Zugang: entsteht aus dem Secret INIT_HR_PASSWORD, solange es noch keinen gibt */
async function firstHr(env) {
  if (!env.INIT_HR_PASSWORD || (await st.countHr.get()).n) return;
  (await st.insertUser.run('admin', 'HR-Admin', 'hr', (await hashPw(env.INIT_HR_PASSWORD)), '{}'));
}

/* ===== Seiten ===== */
async function route(req, res, env) {
  const url = new URL(req.url);
  const p = url.pathname;
  if (/^\/[a-z0-9-]+\.(css|js|svg|png|webmanifest)$/.test(p) && req.method === 'GET') return file(res, p.slice(1), req, env);
  // Einstellungen und Namen einmal je Anfrage laden
  const store = ctx.getStore();
  store.settings = new Map((await query('SELECT key, value FROM staff.settings')).rows.map(r => [r.key, r.value]));
  store.names = new Map((await query('SELECT id, name FROM staff.users')).rows.map(r => [r.id, r.name]));
  if (!depts().length) putSetting('departments', [{ id: 'd1', name: 'Allgemein', c: 0 }]);
  if (p === '/api/public' && req.method === 'GET') { const c = config(); return json(res, { name: c.name, accent: c.accent }); }
  const feed = p.match(/^\/kalender\/([a-f0-9]{40})\.ics$/);
  if (feed && req.method === 'GET') return calendar(res, feed[1]);
  const user = (await currentUser(req, res));
  if (p.startsWith('/api/')) return api(req, res, url, user, env);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Nicht erlaubt', 'text/plain; charset=utf-8');
  const home = u => u.role === 'hr' ? '/hr' : '/mitarbeiter';
  const page = n => file(res, n, req, env);
  if (p === '/') return user && !user.must_change ? redirect(res, home(user)) : page('index.html');
  if (p === '/hr') return user && user.role === 'hr' && !user.must_change ? page('hr.html') : redirect(res, '/');
  if (p === '/mitarbeiter') return user && user.role === 'emp' && !user.must_change ? page('mitarbeiter.html') : redirect(res, '/');
  if (p === '/uebersicht') return user && user.role === 'emp' && !user.must_change ? page('uebersicht.html') : redirect(res, '/');
  return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
}

export async function handle(req, env, database) {
  return ctx.run({ ...database, pending: [] }, async () => {
    const res = { headers: {} };
    try {
      const r = await route(req, res, env);
      await Promise.all(ctx.getStore().pending);
      return r;
    } catch (e) {
      if (e instanceof HttpError) return json(res, { error: e.message }, e.status);
      console.error(e);
      return json(res, { error: 'Auf dem Server ist ein Fehler passiert.', code: String(e.code || e.name || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 40) }, 500);
    } finally {
      await database.close?.();
    }
  });
}

/* Eigene Schichten als Kalender-Abo; der geheime Link ersetzt die Anmeldung */
async function calendar(res, token) {
  const u = await st.userByCal.get(token);
  if (!u || u.role !== 'emp' || !config().features.calendar) return send(res, 404, 'Nicht gefunden', 'text/plain; charset=utf-8');
  const profile = JSON.parse(u.profile), today = todayStr();
  const list = (await st.myPublished.all(u.id, addDays(today, -60), addDays(today, 365))).map(pubOut).filter(s => s.absence !== 'cancelled');
  const items = list.sort((a, b) => a.date.localeCompare(b.date)).map(s => {
    const a = profile.areas.find(x => x.id === s.area);
    // Abwesenheiten ohne Grund, weil Kalender oft geteilt werden
    return { ...s, title: s.absence ? 'Abwesend' : `Schicht${a ? ' ' + a.name : ''}`, location: s.absence ? '' : profile.location, note: s.absence ? '' : s.note };
  });
  return send(res, 200, calendarFeed(config().name, items, addDays), 'text/calendar; charset=utf-8');
}

/* ===== Schnittstelle ===== */
function range(url) {
  const from = url.searchParams.get('from'), to = url.searchParams.get('to');
  if (!DATE.test(from) || !DATE.test(to)) fail(400, 'Ungültiger Zeitraum.');
  return [from, to];
}
async function employee(id) {
  const e = (await st.userById.get(Number(id)));
  if (!e || e.role !== 'emp') fail(404, 'Mitarbeiter nicht gefunden.');
  return e;
}
async function resetPw(u) {
  const pw = startPassword();
  (await st.setPw.run((await hashPw(pw)), 1, u.id));
  (await st.deleteUserSessions.run(u.id));
  return pw;
}

async function api(req, res, url, user, env) {
  const m = req.method, p = url.pathname;
  // Schreibende Anfragen nur von der eigenen Seite (ein fremder Ursprung kann diesen Header nicht setzen)
  if (m !== 'GET' && req.headers.get('x-requested-with') !== 'schichtplaner') fail(403, 'Ungültige Anfrage.');
  const body = m === 'POST' || m === 'PUT' ? await readJson(req) : {};

  if (m === 'POST' && p === '/api/login') {
    const username = str(body.username, 64), pw = String(body.password || '');
    const k = clientIp(req) + '|' + username.toLowerCase();
    if ((await isLimited(k))) fail(429, 'Zu viele Fehlversuche. Bitte warte 15 Minuten.');
    await firstHr(env);
    const u = username ? (await st.userByName.get(username)) : null;
    const ok = u ? (await checkPw(pw, u.pw_hash)) : ((await hashPw(pw)), false);
    if (!u || !ok) { (await noteFail(k)); fail(401, 'Benutzername oder Passwort stimmt nicht.'); }
    await query('DELETE FROM staff.login_fails WHERE k = ?', [k]);
    (await st.purgeSessions.run(Date.now()));
    const token = crypto.randomBytes(32).toString('base64url');
    (await st.insertSession.run(sha(token), u.id, Date.now() + SESSION_MS));
    setCookie(req, res, token, SESSION_MS / 1000);
    return json(res, { role: u.role, mustChange: !!u.must_change });
  }

  if (!user) fail(401, 'Bitte melde dich an.');

  if (m === 'POST' && p === '/api/logout') {
    (await st.deleteSession.run(user.token_hash));
    setCookie(req, res, '', 0);
    return json(res, { ok: true });
  }
  const meOut = u => {
    const { defaults, templates, ...pub } = config();
    return { ...userOut(u), config: u.role === 'hr' ? config() : pub, ...(u.role === 'emp' ? { calendar: u.cal_token ? `/kalender/${u.cal_token}.ics` : '' } : {}) };
  };
  if (m === 'GET' && p === '/api/me') return json(res, meOut(user));
  if (m === 'POST' && p === '/api/me/logout-others') { await st.deleteOtherSessions.run(user.id, user.token_hash); return json(res, { ok: true }); }
  if (m === 'POST' && p === '/api/me/password') {
    const old = String(body.old || ''), pw = String(body.password || '');
    if (!(await checkPw(old, user.pw_hash))) fail(400, 'Das bisherige Passwort stimmt nicht.');
    checkNewPw(pw);
    if (pw === old) fail(400, 'Das neue Passwort muss sich vom bisherigen unterscheiden.');
    (await st.setPw.run((await hashPw(pw)), 0, user.id));
    (await st.deleteOtherSessions.run(user.id, user.token_hash));
    return json(res, { ok: true });
  }

  if (user.must_change) fail(403, 'Bitte ändere zuerst dein Passwort.');

  if (p === '/api/tickets' || p.startsWith('/api/tickets/')) {
    if (user.role === 'emp') needs('tickets');
    const photo = p.match(/^\/api\/tickets\/(\d{1,9})\/photos\/(\d{1,9})$/);
    if (photo && m === 'GET') {
      const f = (await query('SELECT f.data, t.user_id FROM staff.ticket_photos f JOIN staff.tickets t ON t.id = f.ticket_id WHERE f.id = ? AND f.ticket_id = ?', [Number(photo[2]), Number(photo[1])])).rows[0];
      if (!f || (user.role !== 'hr' && f.user_id !== user.id)) fail(404, 'Foto nicht gefunden.');
      return send(res, 200, Buffer.from(f.data, 'base64'), 'image/jpeg', { 'Cache-Control': 'private, max-age=86400' });
    }
    const out = await ticketsApi(m, p, body, user, fail);
    return json(res, out, m === 'POST' && p === '/api/tickets' ? 201 : 200);
  }
  if (m === 'GET' && p === '/api/ticket-badge') return json(res, { n: await ticketBadge(user) });

  // Mitarbeiter: eigene Schichten lesen
  if (m === 'GET' && p === '/api/me/shifts') {
    const [from, to] = range(url);
    const list = (await st.myPublished.all(user.id, from, to)).map(pubOut);
    return json(res, list.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)));
  }

  if (user.role === 'emp') {
    // Persönliche Daten: Mitarbeiter stellen nur einen Änderungsantrag, HR übernimmt ihn
    if (p === '/api/me/personal') {
      if (m === 'PUT') {
        const o = cleanPersonal(body, true);
        const cur = cleanPersonal(JSON.parse(user.personal || '{}'), false);
        const req = JSON.stringify(o) === JSON.stringify(cur) ? '' : JSON.stringify(o);
        (await st.setPersonalReq.run(req, req, user.id));
        return json(res, meOut((await st.userById.get(user.id))));
      }
      if (m === 'DELETE') {
        (await st.setPersonalReq.run('', '', user.id));
        return json(res, meOut((await st.userById.get(user.id))));
      }
    }

    // Kalender-Abo einrichten, erneuern oder beenden
    if (p === '/api/me/calendar' && (m === 'POST' || m === 'DELETE')) {
      if (m === 'POST') needs('calendar');
      await st.setCal.run(m === 'POST' ? crypto.randomBytes(20).toString('hex') : '', user.id);
      return json(res, meOut(await st.userById.get(user.id)));
    }
    // Wer arbeitet mit? Nur freigegebene Schichten am selben Standort, ohne Abwesenheiten
    if (m === 'GET' && p === '/api/me/team') {
      needs('team');
      const [from, to] = range(url);
      if (dayNo(to) - dayNo(from) > 62) fail(400, 'Ungültiger Zeitraum.');
      const list = (await st.teamPublished.all(from, to)).filter(s => sameLocation({ profile: s.uprofile }, user)).map(s => ({ o: pubOut(s), s })).filter(({ o }) => !o.absence && o.userId !== user.id);
      return json(res, list.map(({ o, s }) => {
        const a = JSON.parse(s.uprofile).areas.find(x => x.id === o.area);
        return { date: o.date, start: o.start, end: o.end, name: s.uname, areaName: a ? a.name : '', areaColor: a ? a.c : 0 };
      }).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)));
    }
    if (p === '/api/me/checklists' || /^\/api\/me\/checklists\/\d{1,9}$/.test(p)) {
      needs('checklists');
      return json(res, await myChecklists(m, p, body, user, JSON.parse(user.profile).location, fail));
    }

    if (p === '/api/me/availability') {
      needs('availability');
      if (m === 'GET') {
        const [from, to] = range(url);
        return json(res, (await st.availRangeUser.all(user.id, from, to)).map(availOut));
      }
      if (m === 'PUT') {
        const today = addDays(todayStr(), config().rules.availNotice);
        const items = (Array.isArray(body.items) ? body.items.slice(0, 400) : []).map(a => availFields(a, today));
        (await tx(async () => {
          for (const a of items) {
            if (a.status) (await st.upsertAvail.run(user.id, a.date, a.status, a.start, a.end, a.note));
            else (await st.deleteAvail.run(user.id, a.date));
          }
        }));
        return json(res, { ok: true });
      }
    }

    // Schichttausch: Angebote anderer am selben Standort
    if (p.startsWith('/api/me/offers') || p.startsWith('/api/me/shifts/')) needs('swap');
    if (p.startsWith('/api/me/open-shifts')) needs('open');
    const swapFrom = addDays(todayStr(), config().rules.swapNotice);
    const swapLate = `Tauschen geht nur bis ${config().rules.swapNotice} Tage vor der Schicht.`;
    if (m === 'GET' && p === '/api/me/offers') {
      const list = (await st.openOffers.all(todayStr())).filter(s => pubRow(s).user_id !== user.id && (!s.swap_to || s.swap_to === user.id) && sameLocation({ profile: s.owner_profile }, user));
      return json(res, list.map(offerOut));
    }
    let om = p.match(/^\/api\/me\/shifts\/(\d+)\/offer$/);
    if (om) {
      const s = (await st.shiftById.get(Number(om[1]))), ps = pubRow(s);
      if (!ps || ps.user_id !== user.id || s.user_id !== user.id) fail(404, 'Schicht nicht gefunden.');
      if (m === 'POST') {
        if (ps.date < todayStr()) fail(400, 'Vergangene Schichten können nicht getauscht werden.');
        if (ps.date < swapFrom) fail(400, swapLate);
        if (ps.absence) fail(400, 'Diese Schicht ist als Abwesenheit eingetragen und kann nicht getauscht werden.');
        (await st.setOffer.run(1, str(body.note, 200), s.id));
        return json(res, pubOut((await st.shiftById.get(s.id))));
      }
      if (m === 'DELETE') {
        (await st.setOffer.run(0, '', s.id));
        return json(res, pubOut((await st.shiftById.get(s.id))));
      }
    }
    // Offene Schichten ansehen und sich dafür melden
    if (m === 'GET' && p === '/api/me/open-shifts') {
      const mine = new Set((await st.myOpenReqs.all(user.id)).map(r => r.open_id));
      return json(res, (await st.openShiftsFrom.all(todayStr())).filter(o => openVisible(o, user)).map(o => ({ ...openOut(o), requested: mine.has(o.id) })));
    }
    om = p.match(/^\/api\/me\/open-shifts\/(\d+)\/request$/);
    if (om) {
      const o = (await st.openShiftById.get(Number(om[1])));
      if (m === 'DELETE') {
        if (o) (await st.delOpenReq.run(o.id, user.id));
        return json(res, { ok: true });
      }
      if (m === 'POST') {
        if (!o || !openVisible(o, user)) fail(409, 'Diese offene Schicht gibt es nicht mehr.');
        if (o.date < todayStr()) fail(400, 'Diese Schicht liegt schon in der Vergangenheit.');
        const clash = (await clashFor(user.id, asShift(o)));
        if (clash) fail(409, clashMsg('Du hast', clash));
        (await st.addOpenReq.run(o.id, user.id));
        return json(res, { ...openOut(o), requested: true });
      }
    }
    // Übernahme anfragen; wirksam erst, wenn HR zustimmt
    om = p.match(/^\/api\/me\/offers\/(\d+)\/request$/);
    if (om) {
      const s = (await st.shiftById.get(Number(om[1])));
      if (m === 'DELETE') {
        if (s && s.swap_to === user.id) (await st.setSwapTo.run(0, s.id));
        return json(res, { ok: true });
      }
      if (m === 'POST') {
        const ps = pubRow(s);
        if (!ps || !s.offered || ps.user_id === user.id) fail(409, 'Dieses Angebot gibt es nicht mehr.');
        if (s.swap_to && s.swap_to !== user.id) fail(409, 'Jemand anderes hat diese Schicht schon angefragt.');
        if (ps.date < todayStr()) fail(400, 'Diese Schicht liegt schon in der Vergangenheit.');
        if (ps.date < swapFrom) fail(400, swapLate);
        if (!sameLocation((await st.userById.get(s.user_id)), user)) fail(403, 'Diese Schicht gehört zu einem anderen Standort.');
        const clash = (await clashFor(user.id, ps));
        if (clash) fail(409, clashMsg('Du hast', clash));
        (await st.setSwapTo.run(user.id, s.id));
        return json(res, pubOut((await st.shiftById.get(s.id))));
      }
    }
  }

  if (user.role === 'emp') {
    if (m === 'GET' && p === '/api/me/notices') {
      const today = todayStr(), loc = JSON.parse(user.profile).location || '';
      const read = new Set((await st.myReads.all(user.id)).map(r => r.notice_id));
      return json(res, (await st.allNotices.all()).filter(n => noticeActive(n, today, loc)).map(n => ({ ...noticeOut(n), read: read.has(n.id) })));
    }
    if (p === '/api/me/leave') {
      if (m === 'GET') return json(res, (await st.myLeave.all(user.id)).map(leaveOut));
      if (m === 'POST') {
        const type = LEAVE[body.type] ? body.type : '';
        const sick = type === 'sick', R = config().rules;
        if (!type) fail(400, 'Bitte die Art des Antrags wählen.');
        needs(sick ? 'sick' : 'leave');
        if (!DATE.test(body.from) || !DATE.test(body.to)) fail(400, 'Bitte Von und Bis angeben.');
        if (body.to < body.from) fail(400, 'Das Ende liegt vor dem Beginn.');
        if (body.from < todayStr()) fail(400, sick ? 'Eine Krankmeldung geht ab heute. Für frühere Tage sprich bitte die Personalabteilung an.' : 'Für vergangene Tage kann kein Antrag gestellt werden.');
        if (!sick && body.from < addDays(todayStr(), R.leaveNotice)) fail(400, `Anträge müssen mindestens ${R.leaveNotice} Tage vorher gestellt werden.`);
        if (dayNo(body.to) - dayNo(body.from) + 1 > (sick ? 62 : R.leaveMax)) fail(400, `Höchstens ${sick ? 62 : R.leaveMax} Tage am Stück.`);
        if ((await st.leaveOverlap.get(user.id, body.to, body.from, sick ? 1 : 0))) fail(409, 'Für diesen Zeitraum gibt es schon ' + (sick ? 'eine Krankmeldung.' : 'einen offenen oder genehmigten Antrag.'));
        const r = (await st.insertLeave.run(user.id, type, body.from, body.to, str(body.note, 300)));
        return json(res, leaveOut((await st.leaveById.get(Number(r.lastInsertRowid)))), 201);
      }
    }
    const lm = p.match(/^\/api\/me\/leave\/(\d+)$/);
    if (lm && m === 'DELETE') {
      const l = (await st.leaveById.get(Number(lm[1])));
      if (!l || l.user_id !== user.id) fail(404, 'Antrag nicht gefunden.');
      if (l.status !== 'pending') fail(400, 'Nur offene Anträge können zurückgezogen werden.');
      (await st.setLeave.run('cancelled', '', '', l.id));
      return json(res, { ok: true });
    }
    const nm = p.match(/^\/api\/me\/notices\/(\d+)\/read$/);
    if (nm && m === 'POST') {
      if ((await st.noticeById.get(Number(nm[1])))) (await st.markRead.run(Number(nm[1]), user.id));
      return json(res, { ok: true });
    }
  }

  if (user.role !== 'hr') fail(403, 'Dafür hast du keine Berechtigung.');

  /* --- Urlaubs- und Freianträge entscheiden --- */
  if (m === 'GET' && p === '/api/leave') {
    const withShifts = async l => ({ ...leaveOut(l), shifts: (await st.shiftsRangeUser.all(l.user_id, l.date_from, l.date_to)).length });
    return json(res, { pending: await Promise.all((await st.pendingLeave.all()).map(withShifts)), decided: (await st.decidedLeave.all()).map(leaveOut) });
  }
  const lv = p.match(/^\/api\/leave\/(\d+)\/(approve|reject)$/);
  if (lv && m === 'POST') {
    const l = (await st.leaveById.get(Number(lv[1])));
    if (!l || l.status !== 'pending') fail(409, 'Dieser Antrag ist nicht mehr offen.');
    const note = str(body.note, 300);
    if (lv[2] === 'reject') { (await st.setLeave.run('rejected', note, user.name, l.id)); return json(res, { ok: true }); }
    let changed = 0;
    const absence = l.type === 'sick' ? (body.absence === 'sickcert' ? 'sickcert' : 'sick') : l.type;
    (await tx(async () => {
      (await st.setLeave.run('approved', note, user.name, l.id));
      // Eingetragene Schichten im Zeitraum werden zur Abwesenheit, die Tage gelten als nicht verfügbar
      changed = Number((await st.markAbsence.run(absence, l.user_id, l.date_from, l.date_to)).changes);
      const today = todayStr();
      for (let d = l.date_from; d <= l.date_to; d = addDays(d, 1)) {
        if (d >= today) (await st.upsertAvail.run(l.user_id, d, 'none', '', '', l.type === 'sick' ? 'Krankgemeldet' : `${LEAVE[l.type]} genehmigt`));
      }
    }));
    return json(res, { ok: true, shifts: changed });
  }

  /* --- Konfiguration und Checklisten --- */
  if (p === '/api/config') {
    if (m === 'PUT') putSetting('config', mergeConfig(config(), body, fail));
    if (m === 'GET' || m === 'PUT') return json(res, config());
  }
  if (p === '/api/checklists' && (m === 'GET' || m === 'PUT')) {
    const d = url.searchParams.get('date');
    return json(res, await hrChecklists(m, body, DATE.test(d) ? d : '', fail));
  }

  /* --- Einstellungen: Standorte und Abteilungen --- */
  if (p === '/api/settings') {
    const emps = (await st.listByRole.all('emp')).map(u => JSON.parse(u.profile));
    if (m === 'GET') {
      return json(res, {
        locations: locations().map(name => ({ name, count: emps.filter(x => x.location === name).length })),
        departments: depts().map(d => ({ ...d, count: emps.filter(x => x.areas.some(a => a.id === d.id)).length }))
      });
    }
    if (m === 'PUT') {
      const oldLocs = locations(), oldDeps = depts();
      const locs = (Array.isArray(body.locations) ? body.locations.slice(0, 100) : [])
        .map(l => ({ old: l && typeof l.old === 'string' && oldLocs.includes(l.old) ? l.old : '', name: str(l && l.name, 80) }));
      const deps = (Array.isArray(body.departments) ? body.departments.slice(0, 50) : [])
        .map(d => ({ id: str(d && d.id, 40), name: str(d && d.name, 40), c: Math.abs(parseInt(d && d.c, 10) || 0) % 6 }));
      if (locs.some(l => !l.name)) fail(400, 'Jeder Standort braucht einen Namen.');
      if (deps.some(d => !d.name)) fail(400, 'Jede Abteilung braucht einen Namen.');
      if (!deps.length) fail(400, 'Es muss mindestens eine Abteilung geben.');
      const dup = a => a.find((x, i) => a.findIndex(y => y.toLowerCase() === x.toLowerCase()) !== i);
      const dl = dup(locs.map(l => l.name)), dd = dup(deps.map(d => d.name));
      if (dl) fail(400, `Den Standort „${dl}“ gibt es doppelt.`);
      if (dd) fail(400, `Die Abteilung „${dd}“ gibt es doppelt.`);
      deps.forEach(d => { if (!oldDeps.some(o => o.id === d.id)) d.id = newDeptId(); });
      (await tx(async () => {
        for (const u of (await st.listByRole.all('emp'))) {
          const pr = JSON.parse(u.profile), before = JSON.stringify(pr);
          // Umbenannte Standorte übernehmen, gelöschte leeren
          if (pr.location && oldLocs.includes(pr.location)) {
            const l = locs.find(x => x.old === pr.location);
            pr.location = l ? l.name : '';
          }
          pr.areas = pr.areas.map(a => deps.find(d => d.id === a.id)).filter(Boolean).map(d => ({ ...d }));
          if (!pr.areas.length) pr.areas = [{ ...deps[0] }];
          if (JSON.stringify(pr) !== before) (await st.setProfile.run(JSON.stringify(pr), u.id));
        }
        for (const l of locs) if (l.old && l.old !== l.name) { await st.renameNoticeLoc.run(l.name, l.old); await st.renameOpenLoc.run(l.name, l.old); await query('UPDATE staff.checklists SET location = ? WHERE location = ?', [l.name, l.old]); }
        putSetting('locations', locs.map(l => l.name));
        putSetting('departments', deps);
      }));
      return json(res, { ok: true });
    }
  }

  /* --- Mitteilungen verwalten --- */
  if (p === '/api/notices') {
    if (m === 'GET') {
      const emps = (await st.listByRole.all('emp')).map(u => JSON.parse(u.profile).location || '');
      const today = todayStr();
      return json(res, await Promise.all((await st.allNotices.all()).map(async n => ({
        ...noticeOut(n), active: noticeActive({ ...n, location: '' }, today, ''),
        readers: (await st.readersOf.all(n.id)).map(r => r.name),
        audience: emps.filter(l => !n.location || l === n.location).length
      }))));
    }
    if (m === 'POST') {
      const f = noticeFields(body);
      const r = (await st.insertNotice.run(f.title, f.body, f.level, f.location, f.starts, f.ends, f.pinned, user.name));
      return json(res, noticeOut((await st.noticeById.get(Number(r.lastInsertRowid)))), 201);
    }
  }
  const nm = p.match(/^\/api\/notices\/(\d+)(\/pin)?$/);
  if (nm) {
    const n = (await st.noticeById.get(Number(nm[1])));
    if (!n) fail(404, 'Mitteilung nicht gefunden.');
    if (nm[2]) {
      if (m !== 'POST') fail(405, 'Nicht erlaubt.');
      (await st.pinNotice.run(body.pinned ? 1 : 0, n.id));
      return json(res, noticeOut((await st.noticeById.get(n.id))));
    }
    if (m === 'PUT') {
      const f = noticeFields(body);
      // Geänderter Inhalt soll wieder bei allen erscheinen
      (await tx(async () => {
        (await st.updateNotice.run(f.title, f.body, f.level, f.location, f.starts, f.ends, f.pinned, n.id));
        if (body.resetReads) (await st.clearReads.run(n.id));
      }));
      return json(res, noticeOut((await st.noticeById.get(n.id))));
    }
    if (m === 'DELETE') { (await st.deleteNotice.run(n.id)); return json(res, { ok: true }); }
  }

  /* --- Ab hier nur HR --- */
  if (p === '/api/employees') {
    if (m === 'GET') return json(res, (await st.listByRole.all('emp')).map(userOut));
    if (m === 'POST') {
      const name = str(body.name, 80), username = str(body.username, 32);
      if (!name) fail(400, 'Bitte einen Namen eintragen.');
      (await checkUsername(username));
      const personal = JSON.stringify(cleanPersonal(body.personal, true));
      const pw = startPassword();
      const id = (await tx(async () => {
        const nid = Number((await st.insertUser.run(username, name, 'emp', (await hashPw(pw)), JSON.stringify(cleanProfile(body.profile)))).lastInsertRowid);
        (await st.setPersonal.run(personal, nid));
        return nid;
      }));
      return json(res, { employee: userOut((await st.userById.get(id))), password: pw }, 201);
    }
  }
  let mm = p.match(/^\/api\/employees\/(\d+)(\/password)?$/);
  if (mm) {
    const e = (await employee(mm[1]));
    if (mm[2] && m === 'POST') return json(res, { password: (await resetPw(e)) });
    if (!mm[2] && m === 'PUT') {
      const name = str(body.name, 80), username = str(body.username, 32);
      if (!name) fail(400, 'Bitte einen Namen eintragen.');
      (await checkUsername(username, e.id));
      const personal = body.personal ? JSON.stringify(cleanPersonal(body.personal, true)) : null;
      (await tx(async () => {
        (await st.updateEmp.run(username, name, JSON.stringify(cleanProfile(body.profile)), e.id));
        if (personal) (await st.setPersonal.run(personal, e.id));
      }));
      return json(res, userOut((await st.userById.get(e.id))));
    }
    if (!mm[2] && m === 'DELETE') { (await st.deleteUser.run(e.id)); return json(res, { ok: true }); }
  }
  // Änderungsantrag für persönliche Daten übernehmen (POST) oder ablehnen (DELETE)
  mm = p.match(/^\/api\/employees\/(\d+)\/personal-request$/);
  if (mm) {
    const e = (await employee(mm[1]));
    if (m === 'POST') {
      if (!e.personal_req) fail(409, 'Es gibt keinen offenen Antrag.');
      (await tx(async () => {
        (await st.setPersonal.run(JSON.stringify(cleanPersonal(JSON.parse(e.personal_req), false)), e.id));
        (await st.setPersonalReq.run('', '', e.id));
      }));
      return json(res, userOut((await st.userById.get(e.id))));
    }
    if (m === 'DELETE') {
      (await st.setPersonalReq.run('', '', e.id));
      return json(res, userOut((await st.userById.get(e.id))));
    }
  }

  if (p === '/api/hr-users') {
    if (m === 'GET') return json(res, (await st.listByRole.all('hr')).map(userOut));
    if (m === 'POST') {
      const name = str(body.name, 80), username = str(body.username, 32);
      if (!name) fail(400, 'Bitte einen Namen eintragen.');
      (await checkUsername(username));
      const pw = startPassword();
      const r = (await st.insertUser.run(username, name, 'hr', (await hashPw(pw)), '{}'));
      return json(res, { user: userOut((await st.userById.get(Number(r.lastInsertRowid)))), password: pw }, 201);
    }
  }
  mm = p.match(/^\/api\/hr-users\/(\d+)(\/password)?$/);
  if (mm) {
    const u = (await st.userById.get(Number(mm[1])));
    if (!u || u.role !== 'hr') fail(404, 'HR-Zugang nicht gefunden.');
    if (u.id === user.id) fail(400, 'Deinen eigenen Zugang kannst du hier nicht ändern.');
    if (mm[2] && m === 'POST') return json(res, { password: (await resetPw(u)) });
    if (!mm[2] && m === 'DELETE') {
      if ((await st.countHr.get()).n <= 1) fail(400, 'Der letzte HR-Zugang kann nicht entfernt werden.');
      (await st.deleteUser.run(u.id));
      return json(res, { ok: true });
    }
  }

  if (p === '/api/shifts') {
    if (m === 'GET') {
      const [from, to] = range(url);
      const uid = url.searchParams.get('userId');
      return json(res, (uid ? (await st.shiftsRangeUser.all(Number(uid), from, to)) : (await st.shiftsRange.all(from, to))).map(hrShiftOut));
    }
    if (m === 'POST') {
      const e = (await employee(body.userId));
      const f = shiftFields(body, JSON.parse(e.profile));
      const r = (await st.insertShift.run(e.id, f.date, f.start, f.end, f.brkStart, f.brkEnd, f.area, f.note, f.absence, user.id));
      return json(res, hrShiftOut((await st.shiftById.get(Number(r.lastInsertRowid)))), 201);
    }
  }
  mm = p.match(/^\/api\/shifts\/(\d+)(\/offer|\/cancel)?$/);
  if (mm) {
    const s = (await st.shiftById.get(Number(mm[1])));
    if (!s || s.deleted) fail(404, 'Schicht nicht gefunden.');
    if (mm[2] === '/offer' && m === 'DELETE') { (await st.setOffer.run(0, '', s.id)); return json(res, { ok: true }); }
    // HR gibt die Schicht im Namen des Mitarbeiters zum Tausch frei
    if (mm[2] === '/offer' && m === 'POST') {
      const ps = pubRow(s);
      if (!ps || ps.user_id !== s.user_id) fail(400, 'Bitte den Dienstplan zuerst freigeben. Getauscht werden kann nur, was die Mitarbeiter schon sehen.');
      if (ps.date < todayStr()) fail(400, 'Vergangene Schichten können nicht getauscht werden.');
      if (ps.absence || s.absence) fail(400, 'Diese Schicht ist als Abwesenheit eingetragen und kann nicht getauscht werden.');
      (await st.setOffer.run(1, str(body.note, 200), s.id));
      return json(res, hrShiftOut((await st.shiftById.get(s.id))));
    }
    // Absagen (POST) oder Absage zurücknehmen (DELETE): sofort wirksam, Schicht bleibt sichtbar, ohne Lohn
    if (mm[2] === '/cancel' && (m === 'POST' || m === 'DELETE')) {
      if (m === 'DELETE' && s.absence !== 'cancelled') fail(409, 'Diese Schicht ist nicht abgesagt.');
      (await st.setCancelled.run(m === 'POST' ? 'cancelled' : '', user.id, s.id));
      return json(res, hrShiftOut((await st.shiftById.get(s.id))));
    }
    if (!mm[2] && m === 'PUT') {
      const e = (await employee(body.userId));
      const f = shiftFields(body, JSON.parse(e.profile));
      // Tausch-Freigabe bleibt nur, solange es dieselbe Person und keine Abwesenheit ist
      const keep = s.user_id === e.id && !f.absence;
      (await tx(async () => {
        (await st.updateShift.run(e.id, f.date, f.start, f.end, f.brkStart, f.brkEnd, f.area, f.note, f.absence, keep ? s.offered : 0, keep ? s.offer_note : '', user.id, s.id));
        if (!keep) (await st.setSwapTo.run(0, s.id));
      }));
      return json(res, hrShiftOut((await st.shiftById.get(s.id))));
    }
    // Noch nie freigegeben: sofort weg. Sonst bleibt sie für Mitarbeiter sichtbar, bis zur nächsten Freigabe
    if (!mm[2] && m === 'DELETE') { if (s.pub) (await st.markDeleted.run(s.id)); else (await st.deleteShift.run(s.id)); return json(res, { ok: true }); }
  }

  /* Entwurf und Freigabe */
  const pending = async () => (await st.dirtyShifts.all()).map(s => {
    const kind = s.deleted ? 'deleted' : draftOf(s);
    if (!kind) return null;
    const old = s.pub ? JSON.parse(s.pub) : null;
    return { id: s.id, kind, date: s.date, oldDate: old ? old.date : '' };
  }).filter(Boolean);
  if (m === 'GET' && p === '/api/pending') return json(res, (await pending()));
  if (m === 'POST' && p === '/api/publish') {
    const from = DATE.test(body.from) ? body.from : '0000-01-01', to = DATE.test(body.to) ? body.to : '9999-12-31';
    const inRange = d => d && d >= from && d <= to;
    let n = 0;
    (await tx(async () => {
      for (const s of (await st.dirtyShifts.all())) {
        const old = s.pub ? JSON.parse(s.pub) : null;
        if (!inRange(s.date) && !(old && inRange(old.date))) continue;
        if (s.deleted) (await st.deleteShift.run(s.id));
        else (await st.publishShift.run(snap(s), s.id));
        n++;
      }
    }));
    return json(res, { published: n });
  }

  if (m === 'GET' && p === '/api/availability') {
    const [from, to] = range(url);
    return json(res, (await st.availRange.all(from, to)).map(availOut));
  }
  if (m === 'GET' && p === '/api/swaps') {
    const all = (await st.openOffers.all(todayStr())).map(offerOut);
    return json(res, { pending: all.filter(o => o.swapTo), open: all.filter(o => !o.swapTo), done: (await st.recentSwaps.all()).map(swapOut) });
  }
  mm = p.match(/^\/api\/swaps\/(\d+)\/(approve|reject)$/);
  if (mm && m === 'POST') {
    const s = (await st.shiftById.get(Number(mm[1])));
    if (!s || !s.offered || !s.swap_to) fail(409, 'Diese Anfrage gibt es nicht mehr.');
    if (mm[2] === 'reject') { (await st.setSwapTo.run(0, s.id)); return json(res, { ok: true }); }
    const owner = (await st.userById.get(s.user_id)), taker = (await st.userById.get(s.swap_to));
    if (!taker || taker.role !== 'emp') { (await st.setSwapTo.run(0, s.id)); fail(409, 'Den anfragenden Mitarbeiter gibt es nicht mehr.'); }
    const clash = (await clashFor(taker.id, s));
    if (clash) fail(409, clashMsg(`${taker.name} hat`, clash));
    // Bereich über den Namen zuordnen, sonst der erste Bereich des neuen Mitarbeiters
    const fromArea = JSON.parse(owner.profile).areas.find(x => x.id === s.area);
    const areas = JSON.parse(taker.profile).areas;
    const area = (fromArea && areas.find(x => x.name.toLowerCase() === fromArea.name.toLowerCase())) || areas[0];
    (await tx(async () => {
      if (!(await st.transferShift.run(taker.id, area.id, user.id, s.id, taker.id)).changes) fail(409, 'Diese Anfrage gibt es nicht mehr.');
      (await st.insertSwap.run(s.id, s.date, s.start_time, s.end_time, owner.name, taker.name, user.name));
    }));
    return json(res, shiftOut((await st.shiftById.get(s.id))));
  }

  /* --- Offene Schichten --- */
  if (p === '/api/open-shifts') {
    if (m === 'GET') {
      const today = todayStr();
      (await st.purgeOpen.run(today));
      return json(res, await Promise.all((await st.openShiftsFrom.all(today)).map(async o => ({
        ...openOut(o), requests: (await st.openReqs.all(o.id)).map(r => ({ userId: r.user_id, name: r.name, at: r.at }))
      }))));
    }
    if (m === 'POST') {
      const f = openFields(body);
      const r = (await st.insertOpen.run(f.date, f.start, f.end, f.brkStart, f.brkEnd, f.area, f.location, f.note, user.name));
      return json(res, openOut((await st.openShiftById.get(Number(r.lastInsertRowid)))), 201);
    }
  }
  mm = p.match(/^\/api\/open-shifts\/(\d+)(\/assign)?$/);
  if (mm) {
    const o = (await st.openShiftById.get(Number(mm[1])));
    if (!o) fail(404, 'Diese offene Schicht gibt es nicht mehr.');
    if (!mm[2] && m === 'PUT') {
      const f = openFields(body);
      (await st.updateOpen.run(f.date, f.start, f.end, f.brkStart, f.brkEnd, f.area, f.location, f.note, o.id));
      return json(res, openOut((await st.openShiftById.get(o.id))));
    }
    if (!mm[2] && m === 'DELETE') { (await st.deleteOpen.run(o.id)); return json(res, { ok: true }); }
    // Zuteilen: wird sofort eine feste, freigegebene Schicht des Mitarbeiters
    if (mm[2] && m === 'POST') {
      const taker = (await employee(body.userId));
      if (!(await st.openReqs.all(o.id)).some(r => r.user_id === taker.id)) fail(409, `${taker.name} hat sich für diese Schicht nicht gemeldet.`);
      const clash = (await clashFor(taker.id, asShift(o)));
      if (clash) fail(409, clashMsg(`${taker.name} hat`, clash));
      const areas = JSON.parse(taker.profile).areas;
      const area = areas.some(a => a.id === o.area) ? o.area : areas[0].id;
      const sid = (await tx(async () => {
        const id = Number((await st.insertShift.run(taker.id, o.date, o.start_time, o.end_time, o.brk_start, o.brk_end, area, o.note, '', user.id)).lastInsertRowid);
        (await st.setPub.run(snap((await st.shiftById.get(id))), id));
        (await st.deleteOpen.run(o.id));
        (await st.insertSwap.run(id, o.date, o.start_time, o.end_time, 'Offene Schicht', taker.name, user.name));
        return id;
      }));
      return json(res, hrShiftOut((await st.shiftById.get(sid))));
    }
  }

  if (m === 'GET' && p === '/api/export') {
    const employees = await Promise.all((await st.listByRole.all('emp')).map(async u => ({
      name: u.name, username: u.username, profile: JSON.parse(u.profile), personal: JSON.parse(u.personal || '{}'),
      shifts: (await st.shiftsByUser.all(u.id)).map(s => { const o = shiftOut(s); delete o.id; delete o.userId; delete o.offered; delete o.offerNote; delete o.swapTo; delete o.swapToName; return o; })
    })));
    const day = new Date().toISOString().slice(0, 10);
    return send(res, 200, JSON.stringify({ format: 'schichtplaner-hr', exportedAt: new Date().toISOString(), employees }, null, 1),
      'application/json; charset=utf-8', { 'Content-Disposition': `attachment; filename="schichtplaner-export-${day}.json"` });
  }

  // Übernimmt den Export dieser Seite oder die „Sicherung“ der alten Einzeldatei
  if (m === 'POST' && p === '/api/import') {
    if (!Array.isArray(body.employees) || !body.employees.length) fail(400, 'In den Daten wurden keine Mitarbeiter gefunden.');
    const created = (await tx(async () => {
      const out = [];
      for (const e of body.employees.slice(0, 100)) {
      const name = str(e && e.name, 80);
      if (!name) continue;
      const areaMap = {};
      const profile = cleanProfile({ ...(e.profile || e), areaMap });
      const username = USERNAME.test(e.username || '') && !(await st.userByName.get(e.username)) ? e.username : (await uniqueUsername(name));
      const password = startPassword();
      const id = Number((await st.insertUser.run(username, name, 'emp', (await hashPw(password)), JSON.stringify(profile))).lastInsertRowid);
      (await st.setPersonal.run(JSON.stringify(cleanPersonal(e.personal, false)), id));
      let shifts = 0;
      for (const s of Array.isArray(e.shifts) ? e.shifts : []) {
        let f;
        try { f = shiftFields({ ...s, area: areaMap[s.area ?? s.type] ?? s.area }, profile); } catch { continue; }
        const sid = Number((await st.insertShift.run(id, f.date, f.start, f.end, f.brkStart, f.brkEnd, f.area, f.note, f.absence, user.id)).lastInsertRowid);
        (await st.setPub.run(snap((await st.shiftById.get(sid))), sid));
        shifts++;
      }
      out.push({ name, username, password, shifts });
      }
      return out;
    }));
    return json(res, { created });
  }

  fail(404, 'Unbekannte Anfrage.');
}

