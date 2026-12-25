/* Ticket-Oberfläche für Mitarbeiter und HR. Braucht common.js. */
const Tickets = (() => {
const HR = document.body.classList.contains('hr');
const STATUS = { open: 'Offen', progress: 'In Arbeit', waiting: 'Wartet', done: 'Erledigt' };
const root = $('tickets');
let me = null, meta = { categories: [], tags: [] }, list = [], staff = [], onBadge = () => {};
const filter = { status: 'active', cat: 0, mine: false, q: '' };
let cur = null, draft = null;

const pill = s => `<span class="pill s-${s}">${STATUS[s]}</span>`;
const when = (d, t) => d ? `${shortDate(d)}${t ? ` ${t} Uhr` : ''}` : '';
const tagChips = ids => ids.map(id => meta.tags.find(t => t.id === id)).filter(Boolean).map(tag).join('');
const tagPick = sel => meta.tags.length ? `<div class="chips">${meta.tags.map(t => `<button type="button" class="chipbtn" data-tag="${t.id}" aria-pressed="${sel.includes(t.id)}">${esc(t.name)}</button>`).join('')}</div>` : '';

async function badge() {
  try { onBadge((await api('GET', '/api/ticket-badge')).n); } catch (e) { /* nächstes Mal */ }
}
async function load() {
  [me, meta, list] = await Promise.all([me || api('GET', '/api/me'), api('GET', '/api/tickets/meta'), api('GET', '/api/tickets')]);
  if (HR) staff = await api('GET', '/api/hr-users');
  render(); badge();
}

/* ===== Liste ===== */
function rows() {
  const q = filter.q.toLowerCase();
  const v = list.filter(t => (filter.status === 'all' || (t.status === 'done') === (filter.status === 'done'))
    && (!filter.cat || t.categoryId === filter.cat) && (!filter.mine || t.assigneeId === me.id)
    && (!q || `${t.title} ${t.body} ${t.author} ${t.place} #${t.id}`.toLowerCase().includes(q)));
  if (!v.length) return `<div class="none">${filter.status === 'done' ? 'Noch nichts erledigt' : 'Keine offenen Tickets'}</div>`;
  if (HR) v.sort((a, b) => (b.priority === 'high' && b.status !== 'done') - (a.priority === 'high' && a.status !== 'done'));
  return `<div class="group">${v.map(t => `<button class="row tkrow${t.unread ? ' unread' : ''}" data-open="${t.id}">
    <span class="ic emoji">${esc(t.icon)}</span>
    <span class="rl"><b>${esc(t.title)}</b><small>${esc([HR ? t.author : t.category, t.place, HR && t.assignee ? `→ ${t.assignee}` : ''].filter(Boolean).join(' · '))}</small>
      <span class="meta">${pill(t.status)}${t.priority === 'high' ? '<span class="pill high">Wichtig</span>' : ''}${t.apptDate ? `<span class="pill ok">${when(t.apptDate, t.apptTime)}</span>` : ''}${tagChips(t.tags)}</span></span>
    <span class="when">${ago(t.updatedAt)}${t.unread ? '<span class="dot"></span>' : ''}</span></button>`).join('')}</div>`;
}
function render() {
  const s = (v, l) => `<button type="button" data-status="${v}" aria-pressed="${filter.status === v}">${l}</button>`;
  root.innerHTML = `<div class="tkhead">
      <div class="seg">${s('active', 'Offen')}${s('done', 'Erledigt')}${HR ? s('all', 'Alle') : ''}</div>
      ${HR ? `<input class="search" type="search" id="tkSearch" placeholder="Suchen" value="${esc(filter.q)}" aria-label="Tickets durchsuchen">
        <select id="tkCat" aria-label="Kategorie"><option value="0">Alle Kategorien</option>${meta.categories.map(c => `<option value="${c.id}"${c.id === filter.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <button type="button" class="chipbtn" data-mine aria-pressed="${filter.mine}">Meine</button>`
      : `<button type="button" class="smallbtn primary" data-new>${icon('plus')}Neues Ticket</button>`}
    </div><div id="tkList">${rows()}</div>`;
}
root.addEventListener('input', e => { if (e.target.id === 'tkSearch') { filter.q = e.target.value; $('tkList').innerHTML = rows(); } });
root.addEventListener('change', e => { if (e.target.id === 'tkCat') { filter.cat = Number(e.target.value); render(); } });
root.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.status) { filter.status = b.dataset.status; render(); }
  else if (b.dataset.mine !== undefined) { filter.mine = !filter.mine; render(); }
  else if (b.dataset.new !== undefined) create();
  else if (b.dataset.open) open(Number(b.dataset.open));
});

/* ===== Neues Ticket ===== */
const create = guard(async () => {
  if (!meta.categories.length) meta = await api('GET', '/api/tickets/meta');
  const cats = meta.categories.filter(c => c.active);
  if (!cats.length) return toast('Es gibt noch keine Kategorien.');
  Sheet.open({
    title: 'Neues Ticket',
    body: `<div class="group">${cats.map(c => row({ emoji: c.icon, label: esc(c.name), attr: `data-cat="${c.id}"` })).join('')}</div>`,
    click: e => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      const c = cats.find(x => x.id === Number(b.dataset.cat));
      draft = { categoryId: c.id, title: '', own: !c.presets.length, body: '', place: '', wishDate: '', wishTime: '', tags: [], fields: c.rules.fields.map(() => ''), photos: [] };
      form(c);
    }
  });
});
function form(c, msg = '', y = 0) {
  const R = c.rules, d = draft, rq = m => m === 'req' || m === true ? ' class="req"' : '';
  const lab = (t, m, ctl, cls = 'full') => `<label class="${cls}"><span${rq(m)}>${esc(t)}</span>${ctl}</label>`;
  const opts = (l, v) => `<option value="">Bitte wählen</option>${l.map(o => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}`;
  const el = Sheet.open({
    title: `${esc(c.icon)} ${esc(c.name)}`,
    body: `${R.hint ? `<div class="notice" style="margin:0"><p>${nl(R.hint)}</p></div>` : ''}
      ${c.presets.length ? `<div><div class="lbl"><span class="req">Worum geht es?</span></div><div class="chips">${c.presets.map(p => `<button type="button" class="chipbtn" data-preset="${esc(p)}" aria-pressed="${!d.own && p === d.title}">${esc(p)}</button>`).join('')}${R.ownTitle ? `<button type="button" class="chipbtn" data-own aria-pressed="${d.own}">Etwas anderes</button>` : ''}</div></div>` : ''}
      <div class="fields">
        ${d.own ? lab(c.presets.length ? 'Titel' : 'Worum geht es?', true, `<input type="text" data-k="title" maxlength="120" value="${esc(d.title)}">`) : ''}
        ${R.place !== 'off' ? lab('Ort', R.place, R.places.length ? `<select data-k="place">${opts(R.places, d.place)}</select>` : `<input type="text" data-k="place" maxlength="80" value="${esc(d.place)}" placeholder="z. B. Raum 3">`) : ''}
        ${R.fields.map((f, i) => lab(f.label, f.req, f.type === 'select' ? `<select data-f="${i}">${opts(f.options, d.fields[i])}</select>` : `<input type="${f.type === 'number' ? 'text' : f.type}"${f.type === 'number' ? ' inputmode="decimal"' : ''} data-f="${i}" maxlength="200" value="${esc(d.fields[i])}">`)).join('')}
        ${R.body !== 'off' ? lab('Beschreibung', R.body, `<textarea data-k="body" rows="3" maxlength="4000">${esc(d.body)}</textarea>`) : ''}
        ${R.wish !== 'off' ? lab('Wunschtermin', R.wish, `<input type="date" data-k="wishDate" min="${isoDate(new Date())}" value="${d.wishDate}">`, '') + lab('Uhrzeit', 'opt', `<input type="time" data-k="wishTime" value="${d.wishTime}">`, '') : ''}
      </div>
      ${R.photo !== 'off' ? `<div><div class="lbl"><span${rq(R.photo)}>Fotos</span></div><div class="photos">${d.photos.map((p, i) => `<div class="ph"><img src="${p}" alt="Foto ${i + 1}"><button type="button" class="iconbtn" data-delphoto="${i}" aria-label="Foto entfernen">${icon('x')}</button></div>`).join('')}${d.photos.length < 3 ? `<label class="addphoto">${icon('cam')}Hinzufügen<input type="file" accept="image/*" multiple></label>` : ''}</div></div>` : ''}
      ${meta.tags.length ? `<div><div class="lbl">Markieren</div>${tagPick(d.tags)}</div>` : ''}`,
    foot: `<p class="msg" aria-live="polite">${esc(msg)}</p><button type="submit" class="btn primary">Senden</button>`,
    input: e => {
      const t = e.target;
      if (t.dataset.k) d[t.dataset.k] = t.value;
      if (t.dataset.f) d.fields[t.dataset.f] = t.value;
    },
    change: async e => {
      if (e.target.type !== 'file') return;
      let err = '';
      for (const f of [...e.target.files].slice(0, 3 - d.photos.length)) {
        try { d.photos.push(await shrink(f)); } catch (x) { err = 'Dieses Foto konnte nicht gelesen werden.'; }
      }
      again(err);
    },
    click: e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.preset !== undefined) { d.title = b.dataset.preset; d.own = false; again(); }
      else if (b.dataset.own !== undefined) { if (!d.own) d.title = ''; d.own = true; again(); Sheet.el.querySelector('[data-k=title]').focus(); }
      else if (b.dataset.tag) { const id = Number(b.dataset.tag); d.tags = d.tags.includes(id) ? d.tags.filter(x => x !== id) : [...d.tags, id]; again(); }
      else if (b.dataset.delphoto) { d.photos.splice(Number(b.dataset.delphoto), 1); again(); }
    },
    submit: async () => {
      if (!d.title.trim()) throw new Error('Bitte angeben, worum es geht.');
      cur = await api('POST', '/api/tickets', d);
      draft = null; Sheet.close(); toast('Ticket gesendet.');
      filter.status = 'active';
      await load();
    }
  });
  const again = m => form(c, m, el.querySelector('.sbody').scrollTop);
  el.querySelector('.sbody').scrollTop = y;
}
/* Fotos vor dem Senden verkleinern */
function shrink(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = rej;
    r.onload = () => {
      const im = new Image();
      im.onerror = rej;
      im.onload = () => {
        let size = 1280, q = .72, out;
        do {
          const k = Math.min(1, size / Math.max(im.width, im.height)), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
          const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
          out = cv.toDataURL('image/jpeg', q); size *= .75; q -= .08;
        } while (out.length > 450000 && size > 400);
        res(out);
      };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

/* ===== Ticket ansehen ===== */
const open = guard(async id => {
  cur = await api('GET', `/api/tickets/${id}`);
  const x = list.find(t => t.id === id); if (x) x.unread = false;
  if (root.innerHTML) render();
  view(); badge();
});
function view(reply = '', y = 0, internal = false) {
  const t = cur, sel = (k, o, v) => `<select class="in" data-set="${k}">${o.map(([a, b]) => `<option value="${a}"${String(a) === String(v ?? '') ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
  const prop = (k, v) => v ? `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>` : '';
  const locked = !HR && t.status === 'done' && !t.canReopen;
  const el = Sheet.open({
    title: esc(t.title),
    body: `<div class="chips" style="align-items:center">${pill(t.status)}${!HR && t.priority === 'high' ? '<span class="pill high">Wichtig</span>' : ''}${HR ? '' : tagChips(t.tags)}<span class="small muted">#${t.id} · ${esc(t.icon)} ${esc(t.category)}</span></div>
      ${HR ? `<div class="group">
        <label class="row"><span class="rl">Status</span>${sel('status', Object.entries(STATUS), t.status)}</label>
        <label class="row"><span class="rl">Zuständig</span>${sel('assigneeId', [['', 'Niemand'], ...staff.map(u => [u.id, u.id === me.id ? `${u.name} (ich)` : u.name])], t.assigneeId)}</label>
        <label class="row"><span class="rl">Wichtig</span><input type="checkbox" class="switch" data-high${t.priority === 'high' ? ' checked' : ''}></label>
        ${t.kind === 'appointment' || t.apptDate || t.wishDate ? `<div class="row"><span class="rl">Termin${t.apptDate ? '<small>bestätigt</small>' : ''}</span></div>
        <div style="padding:0 16px 14px"><div class="fields"><input type="date" id="tkDate" aria-label="Datum" value="${t.apptDate || t.wishDate}"><input type="time" id="tkTime" aria-label="Uhrzeit" value="${t.apptTime || (t.apptDate ? '' : t.wishTime)}"><button type="button" class="smallbtn full" data-act="appt">${t.apptDate ? 'Termin ändern' : 'Termin bestätigen'}</button></div></div>` : ''}
      </div>` : ''}
      <dl class="kv">${prop('Von', HR ? esc(t.author) : '')}${prop('Erstellt', fullStamp(t.createdAt))}${prop('Zuständig', HR ? '' : esc(t.assignee))}${prop('Ort', esc(t.place))}${t.fields.map(f => prop(f.label, esc(f.value))).join('')}${prop('Wunschtermin', when(t.wishDate, t.wishTime))}${prop('Termin', HR ? '' : when(t.apptDate, t.apptTime))}</dl>
      ${t.photos.length ? `<div class="photos">${t.photos.map((p, i) => `<a href="/api/tickets/${t.id}/photos/${p}" target="_blank" rel="noopener"><img src="/api/tickets/${t.id}/photos/${p}" alt="Foto ${i + 1}"></a>`).join('')}</div>` : ''}
      ${HR && meta.tags.length ? tagPick(t.tags) : ''}
      <div class="thread">
        ${t.body ? `<div class="bub${HR ? '' : ' mine'}"><small>${esc(t.author)}</small><p>${nl(t.body)}</p></div>` : ''}
        ${t.messages.map(m => m.system ? `<div class="sys">${esc(m.body)} · ${fullStamp(m.at)}</div>`
          : `<div class="bub${(m.role === 'hr') === HR ? ' mine' : ''}${m.internal ? ' internal' : ''}"><small>${esc(m.name)} · ${fullStamp(m.at)}${m.internal ? ' · intern' : ''}</small><p>${nl(m.body)}</p></div>`).join('')}
      </div>
      ${!HR && t.status !== 'done' && t.canClose ? `<button type="button" class="btn" data-act="done">${icon('check')}Erledigt</button>` : ''}
      ${!HR && t.status === 'done' && t.canReopen ? '<button type="button" class="btn" data-act="reopen">Wieder öffnen</button>' : ''}
      ${HR ? '<button type="button" class="btn danger" data-act="del">Ticket löschen</button>' : ''}`,
    foot: locked ? '' : `<p class="msg" aria-live="polite"></p>${HR ? `<div class="seg" style="flex:1 0 100%"><button type="button" data-int="0" aria-pressed="${!internal}">Antwort</button><button type="button" data-int="1" aria-pressed="${internal}">Interne Notiz</button></div>` : ''}
      <div class="composer"><textarea id="tkReply" rows="1" maxlength="4000" placeholder="${internal ? 'Notiz' : 'Nachricht'}" aria-label="Nachricht">${esc(reply)}</textarea><button type="submit" class="btn primary" aria-label="Senden">${icon('send')}</button></div>`,
    input: e => { if (e.target.id === 'tkReply') { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 2 + 'px'; } },
    change: e => {
      const k = e.target.dataset.set;
      if (k) patch({ [k]: k === 'assigneeId' ? Number(e.target.value) || null : e.target.value });
      else if (e.target.dataset.high !== undefined) patch({ priority: e.target.checked ? 'high' : 'normal' });
    },
    click: guard(async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const a = b.dataset.act;
      if (b.dataset.int) { internal = b.dataset.int === '1'; el.querySelectorAll('[data-int]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('tkReply').placeholder = internal ? 'Notiz' : 'Nachricht'; }
      else if (b.dataset.tag) { const id = Number(b.dataset.tag); await patch({ tags: t.tags.includes(id) ? t.tags.filter(x => x !== id) : [...t.tags, id] }); }
      else if (a === 'appt') await patch({ apptDate: $('tkDate').value, apptTime: $('tkTime').value });
      else if (a === 'done') { await patch({ status: 'done' }); if (cur.status === 'done') { Sheet.close(); toast('Erledigt.'); } }
      else if (a === 'reopen') await patch({ status: 'open' });
      else if (a === 'del') { if (!armed(b, 'Wirklich löschen?')) return; await api('DELETE', `/api/tickets/${t.id}`); Sheet.close(); toast('Ticket gelöscht.'); await load(); }
    }),
    submit: async () => {
      if (!$('tkReply').value.trim()) return;
      cur = await api('POST', `/api/tickets/${t.id}/messages`, { body: $('tkReply').value, internal });
      view(); toEnd(); await load();
    }
  });
  const body = el.querySelector('.sbody'), toEnd = () => { const s = Sheet.el.querySelector('.sbody'); if (s) s.scrollTop = s.scrollHeight; };
  body.scrollTop = y;
  const patch = async p => {
    const txt = $('tkReply') ? $('tkReply').value : '', pos = body.scrollTop;
    try { cur = await api('PUT', `/api/tickets/${t.id}`, p); } catch (e) { toast(e.message); }
    view(txt, pos, internal); await load();
  };
}
return { load: guard(load), badge, create, open, count: () => list, set onBadge(f) { onBadge = f; } };
})();
