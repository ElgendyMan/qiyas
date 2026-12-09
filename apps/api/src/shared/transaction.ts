import type { Pool, PoolClient } from "pg";

/** تنفيذ دالة داخل معاملة واحدة: تُثبَّت عند نجاحها وتُتراجع عند أي خطأ. القفل (FOR UPDATE) داخل الدالة يحمي التسلسل. */
export async function inTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
