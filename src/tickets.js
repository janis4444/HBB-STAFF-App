// Ticketsystem: Mitarbeiter sehen nur ihre eigenen Tickets, HR sieht alle.
import { query, tx } from './db.js';

const STATUS = { open: 'Offen', progress: 'In Bearbeitung', waiting: 'Wartet', done: 'Erledigt' };
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const day = v => DATE.test(v) ? v : '';
const clock = v => TIME.test(v) ? v : '';
const rows = async (sql, p = []) => (await query(sql, p)).rows;
const one = async (sql, p = []) => (await rows(sql, p))[0];
const deDate = d => d.split('-').reverse().join('.');

const SELECT = `SELECT t.*, u.name AS author, a.name AS assignee, c.name AS category, c.icon, c.kind,
  (SELECT COUNT(*)::int FROM staff.ticket_messages m WHERE m.ticket_id = t.id AND m.system = 0 AND (m.internal = 0 OR ?1::int = 1)) AS replies
  FROM staff.tickets t
  JOIN staff.users u ON u.id = t.user_id
  LEFT JOIN staff.users a ON a.id = t.assignee_id
  LEFT JOIN staff.ticket_categories c ON c.id = t.category_id`;

const out = (t, hr) => ({
  id: t.id, userId: t.user_id, author: t.author, title: t.title, body: t.body, status: t.status, place: t.place,
  categoryId: t.category_id, category: t.category || 'Ohne Kategorie', icon: t.icon || '🎫', kind: t.kind || 'issue',
  assigneeId: t.assignee_id, assignee: t.assignee || '', tags: JSON.parse(t.tags), replies: t.replies,
  wishDate: t.wish_date, wishTime: t.wish_time, apptDate: t.appt_date, apptTime: t.appt_time,
  unread: !!(hr ? t.hr_unread : t.emp_unread), createdAt: t.created_at, updatedAt: t.updated_at,
  ...(hr ? { priority: t.priority } : {})
});

async function meta() {
  const categories = await rows('SELECT * FROM staff.ticket_categories ORDER BY sort, id');
  return {
    categories: categories.map(c => ({ id: c.id, name: c.name, icon: c.icon, kind: c.kind, presets: JSON.parse(c.presets), active: !!c.active })),
    tags: await rows('SELECT id, name, c FROM staff.ticket_tags ORDER BY lower(name)')
  };
}

async function saveMeta(body, fail) {
  const cats = (Array.isArray(body.categories) ? body.categories.slice(0, 30) : []).map((c, i) => ({
    id: Number(c?.id) || 0, name: str(c?.name, 60), icon: str(c?.icon, 8) || '🎫', kind: c?.kind === 'appointment' ? 'appointment' : 'issue',
    presets: JSON.stringify((Array.isArray(c?.presets) ? c.presets : []).map(x => str(x, 100)).filter(Boolean).slice(0, 20)),
    active: c?.active === false ? 0 : 1, sort: i + 1
  }));
  const tags = (Array.isArray(body.tags) ? body.tags.slice(0, 50) : [])
    .map(t => ({ id: Number(t?.id) || 0, name: str(t?.name, 30), c: Math.abs(parseInt(t?.c, 10) || 0) % 6 }));
  if (cats.some(c => !c.name) || tags.some(t => !t.name)) fail(400, 'Jede Kategorie und jeder Tag braucht einen Namen.');
  await tx(async () => {
    await query('DELETE FROM staff.ticket_categories WHERE NOT (id = ANY(string_to_array(?, \',\')::int[]))', [cats.map(c => c.id).join(',') || '0']);
    for (const c of cats) {
      const v = [c.name, c.icon, c.kind, c.presets, c.active, c.sort];
      if (c.id) await query('UPDATE staff.ticket_categories SET name = ?, icon = ?, kind = ?, presets = ?, active = ?, sort = ? WHERE id = ?', [...v, c.id]);
      else await query('INSERT INTO staff.ticket_categories (name, icon, kind, presets, active, sort) VALUES (?, ?, ?, ?, ?, ?)', v);
    }
    await query('DELETE FROM staff.ticket_tags WHERE NOT (id = ANY(string_to_array(?, \',\')::int[]))', [tags.map(t => t.id).join(',') || '0']);
    for (const t of tags) {
      if (t.id) await query('UPDATE staff.ticket_tags SET name = ?, c = ? WHERE id = ?', [t.name, t.c, t.id]);
      else await query('INSERT INTO staff.ticket_tags (name, c) VALUES (?, ?)', [t.name, t.c]);
    }
  });
  return meta();
}

async function cleanTags(list) {
  const known = new Set((await rows('SELECT id FROM staff.ticket_tags')).map(t => t.id));
  return JSON.stringify([...new Set((Array.isArray(list) ? list : []).map(Number))].filter(id => known.has(id)));
}
const addMessage = (ticketId, user, body, internal = 0, system = 0) => query(
  'INSERT INTO staff.ticket_messages (ticket_id, author_id, author_name, author_role, body, internal, system) VALUES (?, ?, ?, ?, ?, ?, ?)',
  [ticketId, user.id, user.name, user.role, body, internal, system]);

async function detail(id, hr) {
  const t = await one(`${SELECT} WHERE t.id = ?2`, [hr ? 1 : 0, id]);
  const messages = await rows(`SELECT * FROM staff.ticket_messages WHERE ticket_id = ? ${hr ? '' : 'AND internal = 0'} ORDER BY id`, [id]);
  return {
    ...out(t, hr),
    messages: messages.map(m => ({ id: m.id, name: m.author_name, role: m.author_role, body: m.body, internal: !!m.internal, system: !!m.system, at: m.created_at }))
  };
}

export async function ticketBadge(user) {
  const r = user.role === 'hr'
    ? await one('SELECT COUNT(*)::int AS n FROM staff.tickets WHERE hr_unread = 1')
    : await one('SELECT COUNT(*)::int AS n FROM staff.tickets WHERE emp_unread = 1 AND user_id = ?', [user.id]);
  return r.n;
}

export async function ticketsApi(m, p, body, user, fail) {
  const hr = user.role === 'hr';
  if (p === '/api/tickets/meta') {
    if (m === 'GET') return meta();
    if (m === 'PUT' && hr) return saveMeta(body, fail);
    fail(403, 'Dafür hast du keine Berechtigung.');
  }
  if (p === '/api/tickets') {
    if (m === 'GET') {
      const list = hr
        ? await rows(`${SELECT} ORDER BY t.updated_at DESC, t.id DESC LIMIT 500`, [1])
        : await rows(`${SELECT} WHERE t.user_id = ?2 ORDER BY t.updated_at DESC, t.id DESC LIMIT 200`, [0, user.id]);
      return list.map(t => out(t, hr));
    }
    if (m === 'POST') {
      if (hr) fail(403, 'Tickets werden von Mitarbeitern angelegt.');
      const title = str(body.title, 120);
      if (!title) fail(400, 'Bitte einen Titel eintragen.');
      const c = await one('SELECT * FROM staff.ticket_categories WHERE id = ? AND active = 1', [Number(body.categoryId) || 0]);
      if (!c) fail(400, 'Bitte eine Kategorie wählen.');
      const appt = c.kind === 'appointment';
      const r = await one(`INSERT INTO staff.tickets (user_id, category_id, title, body, place, tags, wish_date, wish_time)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        [user.id, c.id, title, str(body.body, 4000), str(body.place, 80), await cleanTags(body.tags), appt ? day(body.wishDate) : '', appt ? clock(body.wishTime) : '']);
      return detail(r.id, false);
    }
  }
  const mm = p.match(/^\/api\/tickets\/(\d{1,9})(\/messages)?$/);
  if (!mm) fail(404, 'Unbekannte Anfrage.');
  const t = await one('SELECT * FROM staff.tickets WHERE id = ?', [Number(mm[1])]);
  // Fremde Tickets sehen für Mitarbeiter aus wie nicht vorhanden
  if (!t || (!hr && t.user_id !== user.id)) fail(404, 'Ticket nicht gefunden.');

  if (!mm[2] && m === 'GET') {
    await query(`UPDATE staff.tickets SET ${hr ? 'hr_unread' : 'emp_unread'} = 0 WHERE id = ?`, [t.id]);
    return detail(t.id, hr);
  }
  if (mm[2] && m === 'POST') {
    const text = str(body.body, 4000), internal = hr && body.internal ? 1 : 0;
    if (!text) fail(400, 'Bitte eine Nachricht eingeben.');
    await tx(async () => {
      await addMessage(t.id, user, text, internal);
      if (internal) return query('UPDATE staff.tickets SET updated_at = staff.now_text() WHERE id = ?', [t.id]);
      // Antwort eines Mitarbeiters öffnet ein erledigtes oder wartendes Ticket wieder
      const status = !hr && (t.status === 'done' || t.status === 'waiting') ? 'open' : t.status;
      await query(`UPDATE staff.tickets SET status = ?, ${hr ? 'emp_unread' : 'hr_unread'} = 1, updated_at = staff.now_text() WHERE id = ?`, [status, t.id]);
    });
    return detail(t.id, hr);
  }
  if (!mm[2] && m === 'PUT') {
    const next = { ...t }, log = [];
    if (body.status !== undefined && body.status !== t.status) {
      if (!STATUS[body.status] || (!hr && !['open', 'done'].includes(body.status))) fail(400, 'Ungültiger Status.');
      next.status = body.status; log.push(`Status: ${STATUS[body.status]}`);
    }
    if (body.tags !== undefined) next.tags = await cleanTags(body.tags);
    if (hr) {
      if (body.priority !== undefined) next.priority = body.priority === 'high' ? 'high' : 'normal';
      if (body.assigneeId !== undefined) {
        const a = body.assigneeId ? await one("SELECT id, name FROM staff.users WHERE id = ? AND role = 'hr'", [Number(body.assigneeId)]) : null;
        if (body.assigneeId && !a) fail(400, 'Tickets können nur HR-Zugängen zugeordnet werden.');
        next.assignee_id = a?.id ?? null;
        if (next.assignee_id !== t.assignee_id) {
          log.push(a ? `${a.name} kümmert sich um das Ticket` : 'Zuordnung aufgehoben');
          if (a && next.status === 'open') { next.status = 'progress'; log.push(`Status: ${STATUS.progress}`); }
        }
      }
      if (body.apptDate !== undefined) {
        next.appt_date = day(body.apptDate); next.appt_time = next.appt_date ? clock(body.apptTime) : '';
        if (next.appt_date !== t.appt_date || next.appt_time !== t.appt_time)
          log.push(next.appt_date ? `Termin bestätigt: ${deDate(next.appt_date)}${next.appt_time ? `, ${next.appt_time} Uhr` : ''}` : 'Termin entfernt');
      }
    }
    await tx(async () => {
      await query(`UPDATE staff.tickets SET status = ?, priority = ?, assignee_id = ?, tags = ?, appt_date = ?, appt_time = ?, updated_at = staff.now_text() WHERE id = ?`,
        [next.status, next.priority, next.assignee_id, next.tags, next.appt_date, next.appt_time, t.id]);
      for (const l of log) await addMessage(t.id, user, l, 0, 1);
      if (log.length) await query(`UPDATE staff.tickets SET ${hr ? 'emp_unread' : 'hr_unread'} = 1 WHERE id = ?`, [t.id]);
    });
    return detail(t.id, hr);
  }
  fail(405, 'Nicht erlaubt.');
}
