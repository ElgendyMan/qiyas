import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

/** إنشاء تجمع اتصالات من رابط واحد أو من متغيرات PG* المعتادة. */
export function createPool(connectionString?: string): Pool {
  return connectionString
    ? new Pool({ connectionString, max: 10 })
    : new Pool({ max: 10 });
}

export type Db = {
  query: <R extends QueryResultRow = QueryResultRow>(text: string, values?: unknown[]) => Promise<QueryResult<R>>;
};

/** تجمع مبني على عميل واحد داخل معاملة — للاستخدام في العامل الخلفي. */
export function dbFromClient(client: PoolClient): Db {
  return {
    async query(text, values) {
      return client.query(text, values);
    },
  };
}
