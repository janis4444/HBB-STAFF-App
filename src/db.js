// Datenbankzugriff. Gleiche Form wie vorher (prepare().get/all/run), nur asynchron.
import { AsyncLocalStorage } from 'node:async_hooks';

export const ctx = new AsyncLocalStorage();
const WITH_ID = /^\s*INSERT INTO staff\.(users|shifts|swaps|notices|leave_requests|open_shifts|tickets|ticket_messages|ticket_tags|ticket_categories)\b/i;

/* ?  -> $1, $2, …   und  ?3 -> $3 */
const numbered = sql => { let i = 0; return sql.replace(/\?(\d*)/g, (_, n) => '$' + (n || ++i)); };

export const query = (sql, params = []) => ctx.getStore().exec(numbered(sql), params);

export const db = {
  prepare(sql) {
    return {
      get: async (...p) => (await query(sql, p)).rows[0],
      all: async (...p) => (await query(sql, p)).rows,
      run: async (...p) => {
        const r = await query(WITH_ID.test(sql) ? sql + ' RETURNING id' : sql, p);
        return { changes: r.count, lastInsertRowid: r.rows[0]?.id };
      }
    };
  }
};

export async function tx(fn) {
  const store = ctx.getStore();
  return store.begin(exec => ctx.run({ ...store, exec }, async () => {
    const r = await fn();
    await Promise.all(ctx.getStore().pending.splice(0));
    return r;
  }));
}
