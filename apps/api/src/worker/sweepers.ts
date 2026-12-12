/** مهام العامل الخلفي: إغلاق ما انتهى ومعالجة طابور البريد.
 * الاستعلامات هي نفسها التي في وثيقة الخطة (3.5 و7.1): القفل يتخطى ما قفله عامل آخر، والتسليم «مرة واحدة على الأقل». */
import type { Pool } from "pg";
import { closeExpiredAttempt } from "../modules/attempts/attempts.service.js";

export const MAX_EMAIL_ATTEMPTS = 5;

export interface EmailQueueRow {
  id: string;
  to_email: string;
  template: string;
  payload: unknown;
  attempt_count: number;
}

export type SendEmail = (row: EmailQueueRow) => Promise<void>;

/** الدعوات المرسلة/المفتوحة التي فات وقت انتهائها تُغلق دفعة واحدة.
 * (لا يوجد updated_at في invitations — المخطط 3.4.) */
export async function closeExpiredInvitations(pool: Pool): Promise<number> {
  const result = await pool.query(
    "UPDATE invitations SET status = 'expired' WHERE status IN ('sent', 'opened') AND expires_at <= now()",
  );
  return result.rowCount ?? 0;
}

/**
 * المحاولات الجارية التي فات وقتها تُغلق بسبب النظام (closed_via = 'system') بما أُجيب وتُصحح (القاعدة 1 والقاعدة 6).
 * كل محاولة تُغلق بمعاملتها لتصحيحها — أقدمها الفائتة أولًا؛ وما جاوز دفعة الدورة يُغلق في التالية.
 * webBaseUrl يصل رابط لوحة النتائج إلى بريد إشعار التسليم (US-C11).
 */
export async function closeExpiredAttempts(pool: Pool, webBaseUrl = ""): Promise<number> {
  const ids = (await pool.query("SELECT id FROM attempts WHERE status = 'in_progress' AND expires_at <= now() ORDER BY expires_at LIMIT 200")).rows.map(
    (row) => row.id as string,
  );
  let closed = 0;
  for (const id of ids) if (await closeExpiredAttempt(pool, id, webBaseUrl)) closed += 1;
  return closed;
}

/** طابور البريد: دفعة بقفل تخطّي، ثم إرسال كل صف وتحديثه، والفاشل يعود للطابور بتراجع متزايد حتى حد المحاولات. */
export async function processEmailQueue(pool: Pool, send: SendEmail): Promise<{ processed: number; sent: number; failed: number }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const batch = await client.query<import("pg").QueryResultRow & EmailQueueRow>(
      `SELECT id, to_email, template, payload, attempt_count
         FROM email_log
        WHERE status = 'queued' AND next_attempt_at <= now()
        ORDER BY next_attempt_at
        FOR UPDATE SKIP LOCKED
        LIMIT 10`,
    );
    let sent = 0;
    let failed = 0;
    for (const row of batch.rows) {
      const attempts = Number(row.attempt_count) + 1;
      try {
        await send(row);
        await client.query("UPDATE email_log SET status = 'sent', sent_at = now(), attempt_count = attempt_count + 1, updated_at = now() WHERE id = $1", [row.id]);
        sent += 1;
      } catch (error) {
        const lastError = String((error as Error).message).slice(0, 500);
        if (attempts >= MAX_EMAIL_ATTEMPTS) {
          await client.query("UPDATE email_log SET status = 'failed', attempt_count = attempt_count + 1, last_error = $2, updated_at = now() WHERE id = $1", [row.id, lastError]);
          failed += 1;
        } else {
          await client.query("UPDATE email_log SET attempt_count = attempt_count + 1, last_error = $2, next_attempt_at = now() + make_interval(mins => $3::int), updated_at = now() WHERE id = $1", [row.id, lastError, attempts]);
        }
      }
    }
    await client.query("COMMIT");
    return { processed: batch.rows.length, sent, failed };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
