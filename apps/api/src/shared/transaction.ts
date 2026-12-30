import type { Pool, PoolClient } from "pg";

/** أدوات تُسلَّم لدالة المعاملة: أعمال تُنفَّذ بعد الاعتماد فقط.
 * (P1-05 من تدقيق الإنتاج) محو بايتات ملف داخل المعاملة يجعل فشل COMMIT يفقد الملف
 * والقاعدة تتراجع — فالقاعدة الآن: كل أثر جانبي على القرص يُنفَّذ بعد COMMIT حصرًا. */
export interface TxHooks {
  /** يسجّل عملًا يُنفَّذ بعد نجاح COMMIT فقط. فشله يُبتلع (الحالة الصحيحة مثبتة،
   * وبقية بايتات معزولة تُنظَّف بمصالحة لاحقة) — لا يُفشل طلبًا نجح أصلًا. */
  afterCommit(action: () => void | Promise<void>): void;
}

/** تنفيذ دالة داخل معاملة واحدة: تُثبَّت عند نجاحها وتُتراجع عند أي خطأ. القفل (FOR UPDATE) داخل الدالة يحمي التسلسل.
 * أعمال afterCommit تُنفَّذ بعد الاعتماد؛ أي خطأ قبل الاعتماد يُلغيها كلها فلا يُنفَّذ أثر جانبي على معاملة لم تثبت. */
export async function inTransaction<T>(pool: Pool, fn: (client: PoolClient, hooks: TxHooks) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  const actions: Array<() => void | Promise<void>> = [];
  try {
    await client.query("BEGIN");
    const result = await fn(client, { afterCommit: (action) => { actions.push(action); } });
    await client.query("COMMIT");
    for (const action of actions) await Promise.resolve(action()).catch(() => {});
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
