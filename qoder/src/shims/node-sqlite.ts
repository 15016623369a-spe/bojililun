import type { Database, SqlValue } from 'sql.js';

export type SQLInputValue = null | number | bigint | string | Uint8Array;
export type SQLOutputValue = null | number | string | Uint8Array;

function normParam(v: unknown): SqlValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'number' || typeof v === 'string' || v instanceof Uint8Array) return v;
  return String(v);
}

function isWriteSql(sql: string): boolean {
  return /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|COMMIT|END)\b/i.test(sql);
}

export class DatabaseSync {
  private txDepth = 0;
  private dirtyInTx = false;

  constructor(
    private readonly raw: Database,
    private readonly onMutate?: () => void,
    private readonly dbLocation = 'memory://fitcheck.db',
  ) {}

  location(): string {
    return this.dbLocation;
  }

  exportBytes(): Uint8Array {
    return this.raw.export();
  }

  close(): void {
    this.raw.close();
  }

  exec(sql: string): void {
    const trimmed = sql.trim();
    if (!trimmed) return;
    if (/^PRAGMA\s+(?:journal_mode|synchronous|busy_timeout|wal_checkpoint)/i.test(trimmed)) return;
    const normalized = trimmed.replace(/\bBEGIN\s+IMMEDIATE\b/gi, 'BEGIN');
    if (/^BEGIN\b/i.test(normalized)) this.txDepth++;
    this.raw.run(normalized);
    if (/^(?:COMMIT|END)\b/i.test(normalized)) {
      this.txDepth = Math.max(0, this.txDepth - 1);
      if (this.txDepth === 0 && this.dirtyInTx) {
        this.dirtyInTx = false;
        this.onMutate?.();
      }
    } else if (/^ROLLBACK\b/i.test(normalized)) {
      this.txDepth = Math.max(0, this.txDepth - 1);
      if (this.txDepth === 0) this.dirtyInTx = false;
    } else if (isWriteSql(normalized)) {
      if (this.txDepth > 0) this.dirtyInTx = true;
      else this.onMutate?.();
    }
  }

  prepare(sql: string) {
    const raw = this.raw;
    const markDirty = () => {
      if (!isWriteSql(sql)) return;
      if (this.txDepth > 0) this.dirtyInTx = true;
      else this.onMutate?.();
    };
    return {
      get: (...params: unknown[]): Record<string, SQLOutputValue> | undefined => {
        const stmt = raw.prepare(sql);
        try {
          if (params.length) stmt.bind(params.map(normParam));
          if (!stmt.step()) return undefined;
          return stmt.getAsObject() as Record<string, SQLOutputValue>;
        } finally {
          stmt.free();
        }
      },
      all: (...params: unknown[]): Record<string, SQLOutputValue>[] => {
        const stmt = raw.prepare(sql);
        const rows: Record<string, SQLOutputValue>[] = [];
        try {
          if (params.length) stmt.bind(params.map(normParam));
          while (stmt.step()) rows.push(stmt.getAsObject() as Record<string, SQLOutputValue>);
          return rows;
        } finally {
          stmt.free();
        }
      },
      run: (...params: unknown[]): { changes: number; lastInsertRowid: number } => {
        raw.run(sql, params.map(normParam));
        const changes = raw.getRowsModified();
        const res = raw.exec('SELECT last_insert_rowid()');
        const lastInsertRowid = Number(res[0]?.values?.[0]?.[0] ?? 0);
        markDirty();
        return { changes, lastInsertRowid };
      },
    };
  }
}
