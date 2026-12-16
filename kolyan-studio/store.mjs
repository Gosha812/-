import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const schema = `CREATE TABLE IF NOT EXISTS briefs (
  id TEXT PRIMARY KEY,
  receipt_hash TEXT NOT NULL,
  request_key TEXT NOT NULL UNIQUE,
  payload_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  services TEXT NOT NULL,
  idea TEXT NOT NULL,
  deadline TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS briefs_created_at ON briefs(created_at);`;

export async function createStore(env = process.env) {
  if (env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 4,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      statement_timeout: 10000
    });
    pool.on('error', () => console.error('Database connection interrupted.'));
    try { await pool.query(schema); } catch (error) { await pool.end(); throw error; }
    return { kind: 'postgres', query: (sql, params = []) => pool.query(sql, params), close: () => pool.end() };
  }
  if (env.RENDER || env.NODE_ENV === 'production') {
    throw new Error('Production requires DATABASE_URL; local storage is not persistent on Render.');
  }
  const { DatabaseSync } = await import('node:sqlite');
  const path = env.SQLITE_PATH || './data/studio.sqlite';
  if (path !== ':memory:') await mkdir(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  db.exec(schema);
  return {
    kind: 'sqlite',
    async query(sql, params = []) {
      // Reorder numbered parameters into SQLite positional bindings.
      const bindings = [];
      const statement = db.prepare(sql.replace(/\$(\d+)/g, (_, n) => { bindings.push(params[Number(n) - 1]); return '?'; }));
      if (/^\s*SELECT\b/i.test(sql)) return { rows: statement.all(...bindings) };
      const result = statement.run(...bindings);
      return { rows: [], rowCount: Number(result.changes) };
    },
    async close() { db.close(); }
  };
}
