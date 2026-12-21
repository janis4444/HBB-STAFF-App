/* Monats- oder Jahresübersicht zum Drucken bzw. als PDF */
(async () => {
  const q = new URLSearchParams(location.search);
  const y = Number(q.get('y')) || new Date().getFullYear(), mo = Number(q.get('m')) || 0;
  const from = mo ? `${y}-${pad(mo)}-01` : `${y}-01-01`, to = mo ? key(y, mo - 1, new Date(y, mo, 0).getDate()) : `${y}-12-31`;
  const label = mo ? `${MONTHS[mo - 1]} ${y}` : `Jahr ${y}`;
  let me, list;
  try {
    [me, list] = await Promise.all([api('GET', '/api/me'), api('GET', `/api/me/shifts?from=${from}&to=${to}`)]);
  } catch (e) { document.body.textContent = e.message; return; }
  const set = me.profile.settings, areaOf = id => me.profile.areas.find(a => a.id === id);
  document.title = `Schichten ${label} – ${me.name}`;
  $('title').textContent = `Schichtübersicht ${label}`;
  $('who').textContent = `${me.name}${me.profile.location ? ', ' + me.profile.location : ''} · ${me.profile.kind === 'minijob' ? 'Minijob' : 'Teilzeit'} · ${eur.format(set.wage)} pro Stunde`;
  $('meta').innerHTML = `Erstellt am ${new Date().toLocaleDateString('de-DE')}<br>Stand: freigegebener Dienstplan`;

  const rows = list.map(s => ({ s, c: calc(s, set), plan: isPlanned(s), ab: absOf(s) }));
  const done = rows.filter(r => !r.plan), plan = rows.filter(r => r.plan);
  const sum = (a, f) => a.reduce((x, r) => x + f(r), 0);
  const worked = done.filter(r => !r.ab).length;
  $('totals').innerHTML = [
    [eur.format(sum(done, r => r.c.sum)), 'verdient (brutto)'],
    [hm(sum(done, r => r.c.paid)), 'bezahlte Zeit'],
    [eur.format(sum(done, r => r.c.bonus)), 'davon Zuschläge'],
    [String(worked), worked === 1 ? 'Schicht gearbeitet' : 'Schichten gearbeitet'],
    ...(plan.length ? [[eur.format(sum(plan, r => r.c.sum)), `noch geplant (${plan.length})`]] : []),
    ...(done.some(r => r.ab) ? [[String(done.filter(r => r.ab).length), 'Abwesenheiten']] : [])
  ].map(([v, t]) => `<div><b>${v}</b><span>${t}</span></div>`).join('');

  if (!mo) {
    let t = 0, tp = 0;
    $('months').innerHTML = `<h2>Monate</h2><table><thead><tr><th>Monat</th><th class="r">Schichten</th><th class="r">Bezahlte Zeit</th><th class="r">Zuschläge</th><th class="r">Verdient</th><th class="r">Geplant</th></tr></thead><tbody>` +
      MONTHS.map((n, i) => {
        const pre = `${y}-${pad(i + 1)}-`, d = done.filter(r => r.s.date.startsWith(pre)), p = plan.filter(r => r.s.date.startsWith(pre));
        const v = sum(d, r => r.c.sum), pv = sum(p, r => r.c.sum); t += v; tp += pv;
        return `<tr><td>${n}</td><td class="r">${d.filter(r => !r.ab).length || '–'}</td><td class="r">${d.length ? hm(sum(d, r => r.c.paid)) : '–'}</td><td class="r">${d.length ? eur.format(sum(d, r => r.c.bonus)) : '–'}</td><td class="r">${v ? eur.format(v) : '–'}</td><td class="r">${pv ? eur.format(pv) : '–'}</td></tr>`;
      }).join('') + `</tbody><tfoot><tr><td>Summe</td><td class="r">${worked}</td><td class="r">${hm(sum(done, r => r.c.paid))}</td><td class="r">${eur.format(sum(done, r => r.c.bonus))}</td><td class="r">${eur.format(t)}</td><td class="r">${tp ? eur.format(tp) : '–'}</td></tr></tfoot></table>`;
  }

  $('shifts').innerHTML = `<h2>Alle Einträge</h2>` + (rows.length ? `<table><thead><tr><th>Datum</th><th>Zeit</th><th class="hide-s">Pause</th><th>Art</th><th class="r">Bezahlt</th><th class="r hide-s">Zuschlag</th><th class="r">Betrag</th></tr></thead><tbody>` +
    rows.map(({ s, c, plan: p, ab }) => {
      const a = areaOf(s.area);
      return `<tr class="${p ? 'plan' : ''}"><td>${WD[new Date(s.date + 'T00:00').getDay()]} ${deDate(s.date)}</td><td>${s.start}–${s.end}</td><td class="hide-s">${c.brk ? `${s.brkStart}–${s.brkEnd}` : '–'}</td><td>${ab ? esc(ab.name) : esc(a ? a.name : 'Schicht')}${p ? ' (geplant)' : ''}</td><td class="r">${hm(c.paid)}</td><td class="r hide-s">${eur.format(c.bonus)}</td><td class="r">${eur.format(c.sum)}</td></tr>`;
    }).join('') + '</tbody></table>' : '<p>In diesem Zeitraum sind keine Schichten eingetragen.</p>');

  $('foot').textContent = 'Alle Beträge brutto, ohne Steuern und Sozialabgaben und ohne Gewähr. Geplante Schichten sind noch nicht verdient. Maßgeblich ist die Lohnabrechnung.';
  $('print').onclick = () => window.print();
  $('close').onclick = () => { window.close(); setTimeout(() => { location.href = '/mitarbeiter'; }, 200); };
  setTimeout(() => window.print(), 400);
})();
