// Cloudflare Worker: liefert die Seiten aus und beantwortet /api/* mit Daten aus Supabase.
import postgres from 'postgres';
import { handle } from './app.js';

export default {
  async fetch(request, env) {
    if (!env.DATABASE_URL && !env.HYPERDRIVE) return new Response('DATABASE_URL fehlt (siehe README).', { status: 500 });
    let sql;
    // Verbindung erst öffnen, wenn wirklich eine Abfrage kommt (statische Dateien brauchen keine)
    const conn = () => sql ||= postgres(env.HYPERDRIVE?.connectionString || env.DATABASE_URL, { max: 1, prepare: false, fetch_types: false, ...(env.HYPERDRIVE ? {} : { ssl: 'require' }) });
    const wrap = c => async (text, params) => { const rows = await c.unsafe(text, params); return { rows, count: rows.count }; };
    const database = {
      exec: (text, params) => wrap(conn())(text, params),
      begin: fn => conn().begin(t => fn(wrap(t))),
      close: () => sql?.end({ timeout: 2 })
    };
    return handle(request, env, database);
  }
};
