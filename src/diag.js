// Vorübergehende Diagnose für die Einrichtung. Gibt nie das Passwort oder die URL aus.
export function diagnose(env, e) {
  const conn = String(env.HYPERDRIVE?.connectionString || '');
  let msg = String(e?.message || '');
  try {
    const u = new URL(conn);
    for (const secret of [conn, u.password, decodeURIComponent(u.password)]) if (secret) msg = msg.split(secret).join('***');
  } catch { /* keine gültige URL: unten werden URLs trotzdem entfernt */ }
  return { detail: msg.replace(/postgres(ql)?:\/\/\S+/g, '***').slice(0, 200) };
}
