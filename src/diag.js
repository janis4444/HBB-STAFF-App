// Vorübergehende Diagnose für die Einrichtung. Gibt nie das Passwort oder die URL aus.
export function diagnose(env, e) {
  const raw = String(env.DATABASE_URL || '');
  let u;
  try { u = new URL(raw); } catch { return { url: 'DATABASE_URL ist keine gültige URL (Anführungszeichen, Leerzeichen oder Sonderzeichen im Passwort?)' }; }
  const problems = [];
  if (!/^postgres(ql)?:$/.test(u.protocol)) problems.push('beginnt nicht mit postgresql://');
  if (raw !== raw.trim()) problems.push('Leerzeichen oder Zeilenumbruch am Anfang oder Ende');
  if (!u.hostname.endsWith('.pooler.supabase.com')) problems.push('Host ist nicht der Pooler (…pooler.supabase.com)');
  if (u.port !== '6543') problems.push('Port ist nicht 6543');
  if (!/^postgres\.[a-z]{20}$/.test(u.username)) problems.push('Benutzer muss postgres.<Projekt-ID> sein');
  if (!u.password) problems.push('Passwort fehlt');
  if (/YOUR-PASSWORD|%5B|%5D|\[|\]/i.test(u.password)) problems.push('Passwort enthält noch Klammern oder den Platzhalter');
  if (problems.length) return { url: problems.join('; ') };
  // Aufbau stimmt: Fehlermeldung anzeigen, Passwort und URLs vorsichtshalber entfernen
  let msg = String(e?.message || '');
  for (const secret of [raw, u.password, decodeURIComponent(u.password)]) msg = msg.split(secret).join('***');
  return { url: 'Aufbau ok', detail: msg.replace(/postgres(ql)?:\/\/\S+/g, '***').slice(0, 200) };
}
