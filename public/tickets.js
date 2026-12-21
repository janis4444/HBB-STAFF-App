/* Ticket-Oberfläche für Mitarbeiter und HR. Braucht common.js. */
(() => {
const HR = document.body.classList.contains('hr');
const STATUS = { open: 'Offen', progress: 'In Bearbeitung', waiting: 'Wartet', done: 'Erledigt' };
const root = $('tickets'), scrim = $('scrimTicket'), sheet = $('tkSheet');
let me = null, meta = { categories: [], tags: [] }, list = [], staff = [];
let filter = { status: 'active', cat: 0, mine: false, q: '' };
let current = null;   // geöffnetes Ticket
let draft = null;     // neues Ticket

const stamp = s => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const tagChips = ids => ids.map(id => meta.tags.find(t => t.id === id)).filter(Boolean)
  .map(t => `<span class="tag" style="background:${col(t).bg};color:${col(t).fg}">${esc(t.name)}</span>`).join('');
const pill = s => `<span class="tkpill s-${s}">${STATUS[s]}</span>`;
const lines = t => esc(t).replace(/\n/g, '<br>');
const appt = t => t.apptDate ? `${deDate(t.apptDate)}${t.apptTime ? `, ${t.apptTime} Uhr` : ''}` : '';
const wish = t => t.wishDate ? `${deDate(t.wishDate)}${t.wishTime ? `, ${t.wishTime} Uhr` : ''}` : '';
const fail = e => { const m = sheet.querySelector('.msg'); if (m) m.textContent = e.message; else toast(e.message); };

async function badge() {
  try {
    const { n } = await api('GET', '/api/ticket-badge');
    $('tkBadge').hidden = !n; $('tkBadge').textContent = n;
  } catch (e) { /* nächstes Mal */ }
}
async function load() {
  [me, meta, list] = await Promise.all([me || api('GET', '/api/me'), api('GET', '/api/tickets/meta'), api('GET', '/api/tickets')]);
  if (HR) staff = await api('GET', '/api/hr-users');
  render();
  badge();
}

/* ===== Liste ===== */
function visible() {
  const q = filter.q.toLowerCase();
  return list.filter(t => (filter.status === 'all' || (filter.status === 'active' ? t.status !== 'done' : t.status === filter.status))
    && (!filter.cat || t.categoryId === filter.cat) && (!filter.mine || t.assigneeId === me.id)
    && (!q || `${t.title} ${t.body} ${t.author} #${t.id}`.toLowerCase().includes(q)));
}
function cards() {
  const v = visible();
  return v.length ? v.map(t => `<button class="tkcard${t.unread ? ' unread' : ''}" data-open="${t.id}">
    <span class="tkicon">${esc(t.icon)}</span>
    <span class="tkmain">
      <span class="tktitle">${t.priority === 'high' ? '<span class="tkhigh">Wichtig</span> ' : ''}${esc(t.title)}</span>
      ${t.body ? `<span class="tkexcerpt">${esc(t.body)}</span>` : ''}
      <span class="tkmeta">${pill(t.status)}${tagChips(t.tags)}
        <small>${HR ? esc(t.author) + ' · ' : ''}${esc(t.category)} · ${stamp(t.updatedAt)}${t.replies ? ` · 💬 ${t.replies}` : ''}${t.apptDate ? ` · 📅 ${appt(t)}` : ''}${HR && t.assignee ? ` · → ${esc(t.assignee)}` : ''}</small>
      </span>
    </span></button>`).join('') : '<div class="none">Keine Tickets.</div>';
}
function render() {
  const chip = (k, v, label) => `<button class="tkchip" data-f="${k}" data-v="${v}" aria-pressed="${String(filter[k]) === String(v)}">${label}</button>`;
  root.innerHTML = `
    <div class="tkhead">
      <input type="text" id="tkSearch" placeholder="Tickets durchsuchen" value="${esc(filter.q)}" aria-label="Tickets durchsuchen">
      ${HR ? '<button class="btn" data-act="meta">Kategorien &amp; Tags</button>' : '<button class="btn primary" data-act="new">+ Neues Ticket</button>'}
    </div>
    <div class="tkchips">${chip('status', 'active', 'Aktiv')}${Object.entries(STATUS).map(([k, v]) => chip('status', k, v)).join('')}${chip('status', 'all', 'Alle')}</div>
    <div class="tkchips">${chip('cat', 0, 'Alle Kategorien')}${meta.categories.map(c => chip('cat', c.id, `${esc(c.icon)} ${esc(c.name)}`)).join('')}${HR ? `<button class="tkchip" data-act="mine" aria-pressed="${filter.mine}">Mir zugeordnet</button>` : ''}</div>
    <div class="list" id="tkList">${cards()}</div>`;
}
root.addEventListener('input', e => { if (e.target.id === 'tkSearch') { filter.q = e.target.value; $('tkList').innerHTML = cards(); } });
root.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.f) { filter[b.dataset.f] = b.dataset.f === 'cat' ? Number(b.dataset.v) : b.dataset.v; render(); }
  else if (b.dataset.act === 'mine') { filter.mine = !filter.mine; render(); }
  else if (b.dataset.act === 'new') newTicket();
  else if (b.dataset.act === 'meta') editMeta();
  else if (b.dataset.open) open(Number(b.dataset.open));
});

/* ===== Fenster ===== */
const show = html => { sheet.innerHTML = html; scrim.classList.add('open'); };
const close = () => { scrim.classList.remove('open'); current = draft = null; };
scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
const tagPick = sel => meta.tags.length ? `<div class="tkchips wrap">${meta.tags.map(t => `<button type="button" class="tkchip" data-tag="${t.id}" aria-pressed="${sel.includes(t.id)}">${esc(t.name)}</button>`).join('')}</div>` : '';

/* ===== Neues Ticket ===== */
function newTicket() {
  draft = { categoryId: 0, tags: [], title: '', body: '', place: '', wishDate: '', wishTime: '' };
  renderNew();
}
function renderNew() {
  const c = meta.categories.find(x => x.id === draft.categoryId);
  show(`<h3>Neues Ticket</h3>
    <div class="tkcats">${meta.categories.filter(x => x.active).map(x => `<button type="button" class="tkcat" data-cat="${x.id}" aria-pressed="${x.id === draft.categoryId}"><span>${esc(x.icon)}</span>${esc(x.name)}</button>`).join('')}</div>
    ${c ? `${c.presets.length ? `<div class="tkchips wrap">${c.presets.map(p => `<button type="button" class="tkchip" data-preset="${esc(p)}" aria-pressed="${p === draft.title}">${esc(p)}</button>`).join('')}</div>` : ''}
      <div class="fields">
        <label class="full">Titel<input type="text" data-k="title" maxlength="120" value="${esc(draft.title)}"></label>
        <label class="full">Beschreibung<textarea data-k="body" rows="4" maxlength="4000">${esc(draft.body)}</textarea></label>
        <label class="full">Raum oder Ort (freiwillig)<input type="text" data-k="place" maxlength="80" value="${esc(draft.place)}" placeholder="z. B. Raum 3"></label>
        ${c.kind === 'appointment' ? `<label>Wunschtermin<input type="date" data-k="wishDate" value="${draft.wishDate}"></label><label>Uhrzeit<input type="time" data-k="wishTime" value="${draft.wishTime}"></label>` : ''}
      </div>${tagPick(draft.tags)}` : '<p class="note">Wähle zuerst eine Kategorie.</p>'}
    <p class="msg" aria-live="polite"></p>
    <div class="actions"><button type="button" class="btn" data-act="close">Abbrechen</button><button type="button" class="btn primary" data-act="create"${c ? '' : ' disabled'}>Ticket senden</button></div>`);
}

/* ===== Ticket ansehen ===== */
async function open(id) {
  try { current = await api('GET', `/api/tickets/${id}`); } catch (e) { return toast(e.message); }
  const row = list.find(t => t.id === id);
  if (row) row.unread = false;
  render(); renderTicket(); badge();
}
function renderTicket(reply = '') {
  const t = current;
  const prop = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  show(`<h3>${esc(t.icon)} ${esc(t.title)}</h3>
    <dl class="kv">
      ${prop('Ticket', `#${t.id} · ${esc(t.category)}`)}${prop('Von', `${esc(t.author)} · ${stamp(t.createdAt)}`)}${prop('Status', pill(t.status))}
      ${prop('Zuständig', t.assignee ? esc(t.assignee) : '')}${prop('Ort', esc(t.place))}${prop('Wunschtermin', wish(t))}${prop('Bestätigter Termin', appt(t))}
    </dl>
    ${HR ? `<div class="fields">
      <label>Status<select data-set="status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}"${k === t.status ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Priorität<select data-set="priority"><option value="normal">Normal</option><option value="high"${t.priority === 'high' ? ' selected' : ''}>Wichtig</option></select></label>
      <label class="full">Zuständig<select data-set="assigneeId"><option value="">Niemand</option>${staff.map(u => `<option value="${u.id}"${u.id === t.assigneeId ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      ${t.assigneeId !== me.id ? '<button type="button" class="smallbtn full" data-act="take">Mir zuordnen</button>' : ''}
      ${t.kind === 'appointment' || t.apptDate ? `<label>Termin<input type="date" id="tkDate" value="${t.apptDate || t.wishDate}"></label><label>Uhrzeit<input type="time" id="tkTime" value="${t.apptTime || t.wishTime}"></label>
        <button type="button" class="smallbtn full" data-act="appt">Termin bestätigen</button>` : ''}
    </div>` : ''}
    ${tagPick(t.tags) || tagChips(t.tags)}
    <div class="tkthread">
      ${t.body ? `<div class="tkmsg"><b>${esc(t.author)}</b> <small>${stamp(t.createdAt)}</small><p>${lines(t.body)}</p></div>` : ''}
      ${t.messages.map(m => m.system ? `<div class="tksys">${esc(m.body)} · ${esc(m.name)}, ${stamp(m.at)}</div>`
        : `<div class="tkmsg ${m.role}${m.internal ? ' internal' : ''}"><b>${esc(m.name)}</b> <small>${stamp(m.at)}${m.internal ? ' · interne Notiz' : ''}</small><p>${lines(m.body)}</p></div>`).join('')}
    </div>
    <div class="fields"><label class="full">Antwort<textarea id="tkReply" rows="3" maxlength="4000">${esc(reply)}</textarea></label>
      ${HR ? '<label class="full check"><input type="checkbox" id="tkInternal"> Interne Notiz (sieht nur HR)</label>' : ''}</div>
    <p class="msg" aria-live="polite"></p>
    <div class="actions"><button type="button" class="btn" data-act="close">Schließen</button>
      ${HR ? '' : `<button type="button" class="btn" data-act="toggle">${t.status === 'done' ? 'Wieder öffnen' : 'Als erledigt markieren'}</button>`}
      <button type="button" class="btn primary" data-act="send">Senden</button></div>`);
}
async function change(patch) {
  const reply = $('tkReply').value, y = sheet.scrollTop;
  try { current = await api('PUT', `/api/tickets/${current.id}`, patch); renderTicket(reply); sheet.scrollTop = y; await load(); }
  catch (e) { fail(e); }
}

/* ===== Kategorien und Tags (HR) ===== */
let edit = null;
function editMeta() { edit = JSON.parse(JSON.stringify(meta)); renderMeta(); }
function renderMeta() {
  show(`<h3>Kategorien &amp; Tags</h3>
    ${edit.categories.map((c, i) => `<div class="sheetbox" data-ci="${i}"><div class="fields">
      <label>Symbol<input type="text" data-c="icon" maxlength="8" value="${esc(c.icon)}"></label>
      <label>Art<select data-c="kind"><option value="issue">Meldung</option><option value="appointment"${c.kind === 'appointment' ? ' selected' : ''}>Mit Termin</option></select></label>
      <label class="full">Name<input type="text" data-c="name" maxlength="60" value="${esc(c.name)}"></label>
      <label class="full">Vorgefertigte Titel (einer pro Zeile)<textarea data-c="presets" rows="3">${esc(c.presets.join('\n'))}</textarea></label>
    </div><button type="button" class="linkbtn" data-delcat="${i}">Kategorie löschen</button></div>`).join('')}
    <button type="button" class="smallbtn" data-act="addcat">+ Kategorie</button>
    <div class="ghead" style="margin-top:18px">Tags</div>
    ${edit.tags.map((t, i) => `<div class="tktagrow" data-ti="${i}"><input type="text" maxlength="30" value="${esc(t.name)}" aria-label="Tag"><button type="button" class="smallbtn" data-deltag="${i}">Entfernen</button></div>`).join('')}
    <button type="button" class="smallbtn" data-act="addtag">+ Tag</button>
    <p class="msg" aria-live="polite"></p>
    <div class="actions"><button type="button" class="btn" data-act="close">Abbrechen</button><button type="button" class="btn primary" data-act="savemeta">Speichern</button></div>`);
}

sheet.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.k && draft) draft[el.dataset.k] = el.value;
  if (el.dataset.c) {
    const c = edit.categories[el.closest('[data-ci]').dataset.ci];
    c[el.dataset.c] = el.dataset.c === 'presets' ? el.value.split('\n') : el.value;
  }
  const row = el.closest('[data-ti]');
  if (row) edit.tags[row.dataset.ti].name = el.value;
});
sheet.addEventListener('change', e => {
  const k = e.target.dataset.set;
  if (k) change({ [k]: k === 'assigneeId' ? Number(e.target.value) || null : e.target.value });
});
sheet.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.cat) { draft.categoryId = Number(d.cat); renderNew(); }
  else if (d.preset !== undefined) { draft.title = d.preset; renderNew(); }
  else if (d.tag) {
    const id = Number(d.tag), cur = (draft || current).tags;
    const tags = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id];
    if (draft) { draft.tags = tags; renderNew(); } else change({ tags });
  }
  else if (d.delcat) { edit.categories.splice(Number(d.delcat), 1); renderMeta(); }
  else if (d.deltag) { edit.tags.splice(Number(d.deltag), 1); renderMeta(); }
  else if (d.act === 'addcat') { edit.categories.push({ name: '', icon: '🎫', kind: 'issue', presets: [], active: true }); renderMeta(); }
  else if (d.act === 'addtag') { edit.tags.push({ name: '', c: edit.tags.length % 6 }); renderMeta(); }
  else if (d.act === 'close') close();
  else if (d.act === 'take') change({ assigneeId: me.id });
  else if (d.act === 'appt') change({ apptDate: $('tkDate').value, apptTime: $('tkTime').value });
  else if (d.act === 'toggle') change({ status: current.status === 'done' ? 'open' : 'done' });
  else if (d.act) {
    b.disabled = true;
    try {
      if (d.act === 'create') { current = await api('POST', '/api/tickets', draft); draft = null; renderTicket(); toast('Ticket gesendet.'); }
      else if (d.act === 'send') { current = await api('POST', `/api/tickets/${current.id}/messages`, { body: $('tkReply').value, internal: HR && $('tkInternal').checked }); renderTicket(); }
      else if (d.act === 'savemeta') { meta = await api('PUT', '/api/tickets/meta', edit); close(); }
      await load();
    } catch (err) { b.disabled = false; fail(err); }
  }
});

window.Tickets = { load: () => load().catch(e => toast(e.message)), badge };
badge();
setInterval(() => { if (!document.hidden) badge(); }, 60000);
})();
