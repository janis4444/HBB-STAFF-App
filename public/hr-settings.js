/* Einstellungen im HR-Bereich. Jede Änderung wird sofort gespeichert. */
const Settings = (() => {
const menu = $('setMenu'), panel = $('setPanel');
const wide = matchMedia('(min-width: 900px)');
let meta = null, lists = null, page = '';
const cfg = () => me.config;
const MENU = [
  [['general', 'gear', '#5B6975', 'Allgemein'], ['features', 'grid', '#2B65D9', 'Funktionen'], ['rules', 'list', '#4B3FB0', 'Regeln']],
  [['locations', 'pin', '#C8322B', 'Standorte'], ['departments', 'users', '#0A7C82', 'Abteilungen'], ['templates', 'clock', '#B26A00', 'Schichtvorlagen'], ['defaults', 'euro', '#17803D', 'Standardwerte']],
  [['tickets', 'ticket', '#2B65D9', 'Ticket-Kategorien'], ['tags', 'tag', '#4B3FB0', 'Ticket-Markierungen'], ['checklists', 'check', '#17803D', 'Checklisten'], ['contacts', 'phone', '#0A7C82', 'Kontakte']],
  [['access', 'lock', '#3F4B56', 'HR-Zugänge'], ['data', 'down', '#5B6975', 'Daten & Sicherung'], ['account', 'user', '#C8322B', 'Mein Konto']]
];
const titleOf = k => MENU.flat().find(m => m[0] === k)?.[3];

async function save(part) {
  me.config = await api('PUT', '/api/config', part);
  toast('Gespeichert.');
}
async function render(sub) {
  page = titleOf(sub) ? sub : wide.matches ? 'general' : '';
  menu.innerHTML = MENU.map(g => `<div class="group">${g.map(([k, ic, c, l]) => row({ ic, c, label: esc(l), attr: `data-page="settings/${k}"${k === page ? ' aria-current="page"' : ''}` })).join('')}</div>`).join('');
  $('pgSettings').classList.toggle('detail', !!page);
  if (!page) { panel.innerHTML = ''; return; }
  const at = page;
  try {
    if (['tickets', 'tags'].includes(page)) meta = await api('GET', '/api/tickets/meta');
    if (page === 'checklists') lists = await api('GET', '/api/checklists');
    if (page === 'access' || page === 'tickets') await loadHr();
    if (['locations', 'departments'].includes(page)) await loadSettings();
  } catch (e) { toast(e.message); }
  if (at === page) draw();
}
function draw() {
  const [body, add] = [].concat(V[page]());
  panel.innerHTML = `<div class="sethead"><button class="iconbtn back" data-page="settings" aria-label="Zurück">${icon('back')}</button><h1>${esc(titleOf(page))}</h1>${add ? `<button class="smallbtn primary" data-add>${icon('plus')}${add}</button>` : ''}</div>${body}`;
  if (page === 'account') bindPwForm($('pwForm'), $('pwMsg'));
}
wide.addEventListener('change', () => { if (me && !$('pgSettings').hidden) render(page); });

/* Zeilen, die direkt speichern */
const sw = (path, label, on, sub) => row({ tag: 'label', arrow: false, label, sub, right: `<input type="checkbox" class="switch" data-cfg="${path}"${on ? ' checked' : ''}>` });
const num = (path, label, v, unit, max) => row({ tag: 'label', arrow: false, label, right: `<input type="number" class="in" min="0" max="${max}" step="${unit === '€' ? '0.01' : '1'}" data-cfg="${path}" value="${v}"><span class="unit">${unit}</span>` });
const tm = (path, label, v) => row({ tag: 'label', arrow: false, label, right: `<input type="time" class="in" data-cfg="${path}" value="${v}">` });
const group = (t, rows) => `${t ? `<div class="gt">${t}</div>` : ''}<div class="group">${rows.join('')}</div>`;
const items = (l, none) => l.length ? `<div class="group">${l.join('')}</div>` : `<div class="none">${none}</div>`;

const V = {
  general() {
    const A = { cyan: ['Türkis', '#4BE9E9'], blue: ['Blau', '#2B65F0'], violet: ['Violett', '#7549E0'], green: ['Grün', '#17803D'], orange: ['Orange', '#FF8E42'], pink: ['Pink', '#CF2C6A'] };
    return group('', [row({ tag: 'label', arrow: false, label: 'Name der App', right: `<input type="text" class="in" maxlength="40" data-cfg="name" value="${esc(cfg().name)}">` })])
      + `<div class="gt">Farbe</div><div class="card"><div class="swatches">${Object.entries(A).map(([k, [n, c]]) => `<button type="button" data-accent="${k}" style="--c:${c}" aria-pressed="${k === cfg().accent}" aria-label="${n}" title="${n}">${icon('check')}</button>`).join('')}</div></div>`;
  },
  features() {
    const f = cfg().features;
    return group('Schichten', [sw('features.availability', 'Verfügbarkeit angeben', f.availability), sw('features.swap', 'Schichten tauschen', f.swap), sw('features.open', 'Offene Schichten übernehmen', f.open), sw('features.team', 'Kollegen in der Schicht anzeigen', f.team), sw('features.calendar', 'Kalender-Abo', f.calendar)])
      + group('Anfragen', [sw('features.tickets', 'Tickets', f.tickets), sw('features.leave', 'Urlaub & Frei beantragen', f.leave), sw('features.sick', 'Krankmeldung', f.sick)])
      + group('Weiteres', [sw('features.earnings', 'Verdienst anzeigen', f.earnings), sw('features.checklists', 'Checklisten', f.checklists)]);
  },
  rules() {
    const r = cfg().rules;
    return group('Urlaub & Frei', [num('rules.leaveNotice', 'Antrag mindestens vorher', r.leaveNotice, 'Tage', 365), num('rules.leaveMax', 'Höchstens am Stück', r.leaveMax, 'Tage', 365)])
      + group('Schichten', [num('rules.swapNotice', 'Tauschen bis vor der Schicht', r.swapNotice, 'Tage', 90), num('rules.availNotice', 'Verfügbarkeit ändern bis vorher', r.availNotice, 'Tage', 90)])
      + `<div class="gt">Hinweis bei Krankmeldung</div><div class="card"><textarea rows="3" maxlength="300" data-cfg="rules.sickHint" placeholder="z. B. Bitte zusätzlich anrufen: 069 …" aria-label="Hinweis bei Krankmeldung">${esc(r.sickHint)}</textarea></div>`
      + group('Tickets', [row({ label: 'Regeln pro Kategorie', attr: 'data-page="settings/tickets"' })]);
  },
  defaults() {
    const d = cfg().defaults;
    return group('Lohn', [num('defaults.wage', 'Stundenlohn', d.wage, '€', 1000), num('defaults.limit', 'Minijob-Grenze im Monat', d.limit, '€', 100000)])
      + group('Zuschlag', [num('defaults.pct', 'Höhe', d.pct, '%', 500), tm('defaults.from', 'Von', d.from), tm('defaults.to', 'Bis', d.to)])
      + group('Schicht', [tm('defaults.defStart', 'Beginn', d.defStart), tm('defaults.defEnd', 'Ende', d.defEnd), tm('defaults.brkStart', 'Pause von', d.brkStart), tm('defaults.brkEnd', 'Pause bis', d.brkEnd)])
      + '<p class="gt" style="font-weight:400">Gilt nur für neue Mitarbeiter und neue Schichten.</p>';
  },
  locations: () => [items(settings.locations.map((l, i) => row({ label: esc(l.name), value: plural(l.count, 'Mitarbeiter', 'Mitarbeiter'), attr: `data-edit="${i}"` })), 'Noch keine Standorte'), 'Standort'],
  departments: () => [items(settings.departments.map((d, i) => row({ label: tag(d), value: plural(d.count, 'Mitarbeiter', 'Mitarbeiter'), attr: `data-edit="${i}"` })), ''), 'Abteilung'],
  templates: () => [items(cfg().templates.map((t, i) => row({ label: esc(t.name), sub: t.brkStart ? `Pause ${t.brkStart} – ${t.brkEnd}` : 'Ohne Pause', value: `<span class="num">${t.start} – ${t.end}</span>`, attr: `data-edit="${i}"` })), 'Noch keine Vorlagen'), 'Vorlage'],
  contacts: () => [items(cfg().contacts.map((c, i) => row({ label: esc(c.name), sub: esc(c.role), value: esc(c.phone || c.email), attr: `data-edit="${i}"` })), 'Noch keine Kontakte'), 'Kontakt'],
  tickets: () => [items(meta.categories.map((c, i) => row({ emoji: c.icon, label: esc(c.name), sub: esc(ruleText(c)), attr: `data-edit="${i}"`, right: c.active ? '' : '<span class="pill">Aus</span>' })), 'Noch keine Kategorien'), 'Kategorie'],
  tags: () => [items(meta.tags.map((t, i) => row({ label: tag(t), attr: `data-edit="${i}"` })), 'Noch keine Markierungen'), 'Markierung'],
  checklists: () => [items(lists.map((c, i) => row({ label: esc(c.name), sub: esc([c.location || 'Alle Standorte', plural(c.items.length, 'Punkt', 'Punkte')].join(' · ')), attr: `data-edit="${i}"`, right: c.active ? '' : '<span class="pill">Aus</span>' })), 'Noch keine Checklisten'), 'Checkliste'],
  access: () => [items(hrUsers.map((u, i) => u.id === me.id ? row({ tag: 'div', label: esc(u.name), sub: esc(u.username), value: 'Du' }) : row({ label: esc(u.name), sub: esc(u.username), attr: `data-edit="${i}"`, right: u.mustChange ? '<span class="pill">Startpasswort</span>' : '' })), ''), 'Zugang'],
  data: () => `<div class="group"><a class="row" href="/api/export"><span class="rl">Sicherung herunterladen<small>Mitarbeiter und Schichten, ohne Passwörter</small></span>${chev}</a>${row({ label: 'Sicherung einspielen', attr: 'data-act="import"' })}</div>`,
  account: () => group('', [row({ tag: 'div', label: esc(me.name), value: esc(me.username) }), row({ tag: 'label', arrow: false, label: 'Darstellung', right: `<select class="in" data-theme>${[['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, v]) => `<option value="${k}"${k === Theme.get() ? ' selected' : ''}>${v}</option>`).join('')}</select>` })])
    + `<div class="gt">Passwort</div><form class="card" id="pwForm" novalidate><div class="fields"><label class="full">Bisheriges Passwort<input type="password" name="pwOld" autocomplete="current-password"></label><label>Neues Passwort<input type="password" name="pwNew" autocomplete="new-password"></label><label>Wiederholen<input type="password" name="pwRep" autocomplete="new-password"></label><p class="msg full" id="pwMsg" aria-live="polite"></p><button class="btn full" type="submit">Passwort ändern</button></div></form>`
    + group('', [row({ label: 'Andere Geräte abmelden', attr: 'data-act="others"', arrow: false }), row({ label: 'Abmelden', cls: 'red', attr: 'data-act="logout"', arrow: false })])
};
const RN = { place: 'Ort', body: 'Beschreibung', photo: 'Foto', wish: 'Termin' };
function ruleText(c) {
  const r = c.rules, req = [...Object.keys(RN).filter(k => r[k] === 'req').map(k => RN[k]), ...r.fields.filter(f => f.req).map(f => f.label)];
  return [req.length ? `Pflicht: ${req.join(', ')}` : '', r.empClose ? '' : 'nur HR schließt'].filter(Boolean).join(' · ') || 'Keine Regeln';
}

/* ===== Direkt speichernde Felder ===== */
panel.addEventListener('change', guard(async e => {
  const t = e.target;
  if (t.dataset.theme !== undefined) return Theme.set(t.value);
  const p = t.dataset.cfg;
  if (!p) return;
  const v = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? undefined : Number(t.value)) : t.value;
  const [a, b] = p.split('.');
  // Pause gehört zusammen: erst speichern, wenn beide Felder gefüllt oder beide leer sind
  if (b === 'brkStart' || b === 'brkEnd') {
    const x = panel.querySelector('[data-cfg="defaults.brkStart"]').value, y = panel.querySelector('[data-cfg="defaults.brkEnd"]').value;
    if (!!x !== !!y) return;
    return save({ defaults: { brkStart: x, brkEnd: y } });
  }
  try { await save(b ? { [a]: { [b]: v } } : { [a]: v }); } finally { if (t.type !== 'checkbox') { const cur = b ? cfg()[a][b] : cfg()[a]; t.value = cur; } else t.checked = cfg()[a][b]; }
  $('brandName').textContent = cfg().name;
}));
panel.addEventListener('click', guard(async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.accent) { await save({ accent: d.accent }); Theme.accent(d.accent); draw(); }
  else if (d.add !== undefined) EDIT[page](null, -1);
  else if (d.edit) EDIT[page](({ locations: settings.locations, departments: settings.departments, templates: cfg().templates, contacts: cfg().contacts, tickets: meta?.categories, tags: meta?.tags, checklists: lists, access: hrUsers })[page][d.edit], Number(d.edit));
  else if (d.act === 'logout') logout();
  else if (d.act === 'others') { if (armed(b, 'Wirklich abmelden?')) { await api('POST', '/api/me/logout-others', {}); toast('Alle anderen Geräte sind abgemeldet.'); } }
  else if (d.act === 'import') importSheet();
}));

/* ===== Bearbeiten ===== */
/* Einfaches Fenster: Felder, Speichern, Löschen */
function editor({ title, body, onSave, onDelete, delText = 'Wirklich löschen?', click, input, change }) {
  const el = Sheet.open({
    title, body: body + (onDelete ? '<button type="button" class="smallbtn danger" data-del style="align-self:flex-start">Löschen</button>' : ''), foot: saveFoot(), input, change,
    click: guard(async e => {
      const b = e.target.closest('[data-del]');
      if (!b) return click && click(e);
      if (!armed(b, delText)) return;
      await onDelete(); Sheet.close(); toast('Gelöscht.'); await render(page);
    }),
    submit: async () => { await onSave(el.elements, el); Sheet.close(); toast('Gespeichert.'); await render(page); }
  });
  return el;
}
const without = (l, i) => l.filter((_, j) => j !== i), put = (l, i, x) => i < 0 ? [...l, x] : l.map((o, j) => j === i ? x : o);
async function saveBase(locs, deps) {
  await api('PUT', '/api/settings', { locations: locs.map(l => ({ old: l.old ?? l.name, name: l.name })), departments: deps });
  await Promise.all([loadSettings(), loadEmployees(), loadShifts()]);
}
const field = (n, l, v, x = '', cls = 'full') => `<label class="${cls}">${l}<input name="${n}" type="text" value="${esc(v ?? '')}" ${x}></label>`;
const colors = c => `<div><div class="lbl">Farbe</div><div class="chips">${PALETTE.map((p, i) => `<button type="button" class="tagcol" data-col="${i}" aria-pressed="${i === c}" style="background:${p.bg};color:${p.fg}" aria-label="Farbe ${i + 1}">Aa</button>`).join('')}</div></div>`;
const pickColor = (el, e, set) => { const b = e.target.closest('[data-col]'); if (b) { set(Number(b.dataset.col)); Sheet.el.querySelectorAll('[data-col]').forEach(x => x.setAttribute('aria-pressed', x === b)); } };

const EDIT = {
  locations(l, i) {
    const all = settings.locations;
    editor({ title: l ? 'Standort' : 'Neuer Standort', body: field('name', 'Name', l?.name, 'maxlength="80"'), delText: l?.count ? `${plural(l.count, 'Mitarbeiter', 'Mitarbeiter')} betroffen. Löschen?` : undefined,
      onSave: f => saveBase(put(all, i, { old: l ? l.name : '', name: f.name.value.trim() }), settings.departments), onDelete: l && (() => saveBase(without(all, i), settings.departments)) });
  },
  departments(d, i) {
    const all = settings.departments; let c = d ? d.c : all.length % 6;
    editor({ title: d ? 'Abteilung' : 'Neue Abteilung', body: field('name', 'Name', d?.name, 'maxlength="40"') + colors(c), click: e => pickColor(0, e, x => { c = x; }), delText: d?.count ? `${plural(d.count, 'Mitarbeiter', 'Mitarbeiter')} betroffen. Löschen?` : undefined,
      onSave: f => saveBase(settings.locations, put(all, i, { id: d ? d.id : '', name: f.name.value.trim(), c })), onDelete: d && all.length > 1 && (() => saveBase(settings.locations, without(all, i))) });
  },
  templates(t, i) {
    const all = cfg().templates, x = t || { start: cfg().defaults.defStart, end: cfg().defaults.defEnd, brkStart: cfg().defaults.brkStart, brkEnd: cfg().defaults.brkEnd };
    const tf = (n, l) => `<label>${l}<input type="time" name="${n}" value="${x[n]}"></label>`, put2 = async l => { me.config = await api('PUT', '/api/config', { templates: l }); };
    editor({ title: t ? 'Vorlage' : 'Neue Vorlage', body: `<div class="fields">${field('name', 'Name', t?.name, 'maxlength="40" placeholder="z. B. Spätschicht"')}${tf('start', 'Beginn')}${tf('end', 'Ende')}${tf('brkStart', 'Pause von')}${tf('brkEnd', 'Pause bis')}</div>`,
      onSave: f => put2(put(all, i, { name: f.name.value, start: f.start.value, end: f.end.value, brkStart: f.brkStart.value, brkEnd: f.brkEnd.value })), onDelete: t && (() => put2(without(all, i))) });
  },
  contacts(c, i) {
    const all = cfg().contacts, sv = async l => { me.config = await api('PUT', '/api/config', { contacts: l }); };
    editor({ title: c ? 'Kontakt' : 'Neuer Kontakt', body: `<div class="fields">${field('name', 'Name', c?.name, 'maxlength="60"')}${field('role', 'Funktion', c?.role, 'maxlength="60" placeholder="z. B. Schichtleitung"')}${field('phone', 'Telefon', c?.phone, 'maxlength="40" inputmode="tel"')}${field('email', 'E-Mail', c?.email, 'maxlength="120" inputmode="email" autocapitalize="off"')}</div>`,
      onSave: f => sv(put(all, i, { name: f.name.value, role: f.role.value, phone: f.phone.value, email: f.email.value })), onDelete: c && (() => sv(without(all, i))) });
  },
  tags(t, i) {
    let c = t ? t.c : meta.tags.length % 6; const sv = async l => { meta = await api('PUT', '/api/tickets/meta', { ...meta, tags: l }); };
    editor({ title: t ? 'Markierung' : 'Neue Markierung', body: field('name', 'Name', t?.name, 'maxlength="30"') + colors(c), click: e => pickColor(0, e, x => { c = x; }),
      onSave: f => sv(put(meta.tags, i, { id: t?.id, name: f.name.value, c })), onDelete: t && (() => sv(without(meta.tags, i))) });
  },
  checklists(c, i) {
    const sv = async l => { lists = await api('PUT', '/api/checklists', { lists: l }); };
    const old = c ? c.items : [];
    editor({ title: c ? 'Checkliste' : 'Neue Checkliste', body: `<div class="fields">${field('name', 'Name', c?.name, 'maxlength="60" placeholder="z. B. Schließen"')}<label class="full">Standort<select name="loc"><option value="">Alle Standorte</option>${settings.locations.map(l => `<option${c?.location === l.name ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label><label class="full">Punkte (einer pro Zeile)<textarea name="items" rows="8">${esc(old.map(x => x.text).join('\n'))}</textarea></label></div><div class="group"><label class="row"><span class="rl">Aktiv</span><input type="checkbox" class="switch" name="active"${!c || c.active ? ' checked' : ''}></label></div>`,
      onSave: f => {
        // Unveränderte Punkte behalten ihre Kennung, damit heutige Haken bleiben
        const pool = [...old], its = f.items.value.split('\n').map(x => x.trim()).filter(Boolean).map(text => { const k = pool.findIndex(o => o.text === text); return k < 0 ? { text } : pool.splice(k, 1)[0]; });
        return sv(put(lists, i, { id: c?.id, name: f.name.value, location: f.loc.value, active: f.active.checked, items: its }));
      }, onDelete: c && (() => sv(without(lists, i))) });
  },
  access(u) {
    if (!u) {
      const el = Sheet.open({ title: 'Neuer HR-Zugang', body: `<div class="fields">${field('name', 'Name', '')}${field('username', 'Benutzername', '', 'autocapitalize="off" spellcheck="false"')}</div>`, foot: saveFoot('Anlegen'),
        submit: async () => { const r = await api('POST', '/api/hr-users', { name: el.elements.name.value.trim(), username: el.elements.username.value.trim() }); Sheet.close(); showCreds([{ name: r.user.name, username: r.user.username, password: r.password }]); await render(page); } });
      return;
    }
    Sheet.open({ title: esc(u.name), body: `<div class="group">${row({ label: 'Passwort zurücksetzen', attr: 'data-reset', arrow: false })}${row({ label: 'Zugang entfernen', cls: 'red', attr: 'data-rm', arrow: false })}</div>`,
      click: guard(async e => {
        const b = e.target.closest('[data-reset], [data-rm]');
        if (!b || !armed(b, 'Wirklich? Nochmal tippen')) return;
        if (b.dataset.reset !== undefined) { const r = await api('POST', `/api/hr-users/${u.id}/password`); Sheet.close(); showCreds([{ name: u.name, username: u.username, password: r.password }]); }
        else { await api('DELETE', `/api/hr-users/${u.id}`); Sheet.close(); toast('Zugang entfernt.'); }
        await render(page);
      }) });
  },
  tickets: (c, i) => catSheet(c, i)
};

/* ===== Ticket-Kategorie mit ihren Regeln ===== */
function catSheet(c, i) {
  const x = structuredClone(c || { name: '', icon: '🎫', presets: [], active: true, rules: { place: 'opt', body: 'opt', photo: 'opt', wish: 'off', places: [], fields: [], ownTitle: true, empClose: true, empReopen: true, high: false, assigneeId: 0, hint: '' } });
  const r = x.rules, sv = async l => { meta = await api('PUT', '/api/tickets/meta', { ...meta, categories: l }); };
  const mode = k => `<div class="row"><span class="rl">${RN[k]}</span><div class="seg">${[['off', 'Aus'], ['opt', 'Optional'], ['req', 'Pflicht']].map(([m, l]) => `<button type="button" data-mode="${k}|${m}" aria-pressed="${r[k] === m}">${l}</button>`).join('')}</div></div>`;
  const tog = (k, l, o = r) => `<label class="row"><span class="rl">${l}</span><input type="checkbox" class="switch" data-tog="${k}"${o[k] ? ' checked' : ''}></label>`;
  const TY = { text: 'Text', number: 'Zahl', date: 'Datum', select: 'Auswahl' };
  const body = () => `<div class="fields iconname"><label>Symbol<input type="text" data-k="icon" maxlength="8" value="${esc(x.icon)}"></label><label>Name<input type="text" data-k="name" maxlength="60" value="${esc(x.name)}"></label></div>
    <div class="gt">Angaben</div><div class="group">${Object.keys(RN).map(mode).join('')}</div>
    <div class="gt">Eigene Felder</div>${r.fields.length ? `<div class="group">${r.fields.map((f, n) => `<div class="cfield"><div class="fields"><label>Bezeichnung<input type="text" data-fl="${n}" maxlength="60" value="${esc(f.label)}"></label><label>Art<select data-ft="${n}">${Object.entries(TY).map(([k, v]) => `<option value="${k}"${k === f.type ? ' selected' : ''}>${v}</option>`).join('')}</select></label>${f.type === 'select' ? `<label class="full">Auswahl (eine pro Zeile)<textarea rows="3" data-fo="${n}">${esc(f.options.join('\n'))}</textarea></label>` : ''}</div><div class="cfoot"><label class="inl"><input type="checkbox" class="switch" data-fr="${n}"${f.req ? ' checked' : ''}>Pflicht</label><button type="button" class="linkbtn small" data-fd="${n}">Entfernen</button></div></div>`).join('')}</div>` : ''}
    ${r.fields.length < 10 ? `<button type="button" class="smallbtn" data-fa style="align-self:flex-start">${icon('plus')}Feld hinzufügen</button>` : ''}
    <div class="gt">Regeln für Mitarbeiter</div><div class="group">${tog('empClose', 'Dürfen selbst schließen')}${tog('empReopen', 'Dürfen wieder öffnen')}${tog('ownTitle', 'Dürfen eigenen Titel schreiben')}</div>
    <div class="gt">Bearbeitung</div><div class="group"><label class="row"><span class="rl">Automatisch zuordnen</span><select class="in" data-as><option value="0">Niemand</option>${hrUsers.map(u => `<option value="${u.id}"${u.id === r.assigneeId ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>${tog('high', 'Immer als wichtig')}${tog('active', 'Kategorie aktiv', x)}</div>
    <div class="fields"><label class="full">Vorgegebene Titel (einer pro Zeile)<textarea rows="4" data-l="presets">${esc(x.presets.join('\n'))}</textarea></label>
      ${r.place !== 'off' ? `<label class="full">Orte zur Auswahl (einer pro Zeile)<textarea rows="4" data-l="places" placeholder="Leer: freie Eingabe">${esc(r.places.join('\n'))}</textarea></label>` : ''}
      <label class="full">Hinweis beim Erstellen<textarea rows="2" maxlength="300" data-hint>${esc(r.hint)}</textarea></label></div>
    ${c && i > 0 ? `<button type="button" class="smallbtn" data-up style="align-self:flex-start">${icon('up')}Nach oben schieben</button>` : ''}`;
  const redraw = () => { const s = Sheet.el.querySelector('.sbody'), y = s.scrollTop, del = s.querySelector('[data-del]'); s.innerHTML = body(); if (del) s.appendChild(del); s.scrollTop = y; };
  const L = v => v.split('\n').map(z => z.trim()).filter(Boolean);
  const onInput = e => {
    const t = e.target, d = t.dataset;
    if (d.k) x[d.k] = t.value;
    else if (d.l === 'presets') x.presets = L(t.value);
    else if (d.l === 'places') r.places = L(t.value);
    else if (d.hint !== undefined) r.hint = t.value;
    else if (d.fl) r.fields[d.fl].label = t.value;
    else if (d.fo) r.fields[d.fo].options = L(t.value);
  };
  editor({ title: c ? esc(c.name) : 'Neue Kategorie', body: body(), input: onInput,
    change: e => {
      const t = e.target, d = t.dataset;
      if (d.tog) (d.tog === 'active' ? x : r)[d.tog] = t.checked;
      else if (d.as !== undefined) r.assigneeId = Number(t.value);
      else if (d.fr) r.fields[d.fr].req = t.checked;
      else if (d.ft) { r.fields[d.ft].type = t.value; redraw(); }
    },
    click: async e => {
      const b = e.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.mode) { const [k, m] = d.mode.split('|'); r[k] = m; redraw(); }
      else if (d.fa !== undefined) { r.fields.push({ label: '', type: 'text', req: false, options: [] }); redraw(); const f = Sheet.el.querySelectorAll('[data-fl]'); f[f.length - 1].focus(); }
      else if (d.fd) { r.fields.splice(Number(d.fd), 1); redraw(); }
      else if (d.up !== undefined) { const l = [...meta.categories]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; await sv(l); Sheet.close(); draw(); }
    },
    onSave: () => { if (r.fields.some(f => !f.label.trim())) throw new Error('Jedes eigene Feld braucht eine Bezeichnung.'); return sv(put(meta.categories, i, x)); },
    onDelete: c && (() => sv(without(meta.categories, i))) });
}

/* ===== Sicherung einspielen ===== */
function importSheet() {
  const el = Sheet.open({
    title: 'Sicherung einspielen', body: `<p class="note">Legt alle Mitarbeiter aus der Datei neu an. Jeder bekommt ein neues Startpasswort.</p><label>Datei<input type="file" name="file" accept=".json,application/json,text/plain"></label><label>oder Text einfügen<textarea name="text" rows="5"></textarea></label>`,
    foot: saveFoot('Einspielen'),
    submit: async () => {
      const f = el.elements, raw = f.file.files[0] ? await f.file.files[0].text() : f.text.value;
      let d;
      try { d = JSON.parse(raw.trim()); } catch (e) { throw new Error('Das ist keine gültige Sicherung.'); }
      if (!d || !Array.isArray(d.employees) || !d.employees.length) throw new Error('In dieser Datei sind keine Mitarbeiter.');
      const r = await api('POST', '/api/import', { employees: d.employees });
      Sheet.close(); await Promise.all([loadEmployees(), loadShifts(), loadSettings()]);
      if (r.created.length) showCreds(r.created);
    }
  });
}
return { render };
})();
