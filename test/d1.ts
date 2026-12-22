// An in-memory D1 database for tests, over node:sqlite: prepare/bind/first/all/run and batch (in a transaction).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type V = string | number | null;
class Stmt {
  db: DatabaseSync;
  sql: string;
  vals: V[];
  constructor(db: DatabaseSync, sql: string, vals: V[] = []) {
    this.db = db;
    this.sql = sql;
    this.vals = vals;
  }
  bind(...v: unknown[]): Stmt {
    return new Stmt(
      this.db,
      this.sql,
      v.map(x => (x === undefined ? null : typeof x === 'boolean' ? Number(x) : (x as V))),
    );
  }
  exec(): { results: Record<string, V>[]; changes: number } {
    const s = this.db.prepare(this.sql);
    if (/^\s*(SELECT|WITH)/i.test(this.sql) || /\bRETURNING\b/i.test(this.sql))
      return { results: s.all(...this.vals).map(r => ({ ...r })) as Record<string, V>[], changes: 0 };
    return { results: [], changes: Number(s.run(...this.vals).changes) };
  }
  async first<T>(col?: string): Promise<T | null> {
    const r = this.exec().results[0];
    return (r ? (col ? r[col] : r) : null) as T | null;
  }
  async all<T>(): Promise<{ results: T[]; success: true; meta: object }> {
    return { results: this.exec().results as T[], success: true, meta: {} };
  }
  async run(): Promise<{ success: true; meta: { changes: number } }> {
    return { success: true, meta: { changes: this.exec().changes } };
  }
}
export function memoryD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(fileURLToPath(import.meta.url).replace(/test\/d1\.ts$/, 'schema.sql'), 'utf8'));
  const d1 = {
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => {
      db.exec('BEGIN');
      try {
        const r = stmts.map(s => ({ results: s.exec().results, success: true, meta: {} }));
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    exec: async (sql: string) => {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
    raw: db,
  };
  return d1 as unknown as D1Database;
}
export const sql = (d1: D1Database, q: string): void => (d1 as unknown as { raw: DatabaseSync }).raw.exec(q);
export const rows = <T = Record<string, unknown>>(d1: D1Database, q: string, ...v: V[]): T[] =>
  (d1 as unknown as { raw: DatabaseSync }).raw
    .prepare(q)
    .all(...v)
    .map(r => ({ ...r })) as T[];
