/**
 * Scripted database for service tests: each SQL statement is answered by the first handler whose
 * regular expression matches it, and every call is recorded.
 *
 * Remember that TypeORM on PostgreSQL answers UPDATE and DELETE with `[rows, rowCount]`, even with
 * RETURNING; handlers for those statements should return that shape so `rowsOf()` runs as in production.
 */
export type SqlHandler = [RegExp, (params: unknown[]) => unknown];

export interface SqlCall {
  sql: string;
  params: unknown[];
}

export function scriptedDb(handlers: SqlHandler[], repos: Record<string, unknown> = {}) {
  const calls: SqlCall[] = [];
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const handler = handlers.find(([re]) => re.test(sql));
    return handler ? handler[1](params) : [];
  });
  const getRepository = (entity: { name: string }) => repos[entity.name];
  const em = { query, getRepository };
  const dataSource = {
    query,
    manager: em,
    transaction: jest.fn(async (cb: (e: typeof em) => unknown) => cb(em)),
    getRepository,
  };
  return {
    dataSource,
    em,
    calls,
    /** The calls whose SQL matches `re`, in order. */
    sql: (re: RegExp) => calls.filter((c) => re.test(c.sql)),
  };
}

/** Result of an UPDATE or DELETE as TypeORM returns it on PostgreSQL. */
export function updated<T>(rows: T[]): [T[], number] {
  return [rows, rows.length];
}
