/** مهام العامل الخلفي: إغلاق ما انتهى ومعالجة طابور البريد.
 * الاستعلامات هي نفسها التي في وثيقة الخطة (3.5 و7.1): القفل يتخطى ما قفله عامل آخر، والتسليم «مرة واحدة على الأقل». */
import type { Pool } from "pg";
import { closeExpiredAttempt } from "../modules/attempts/attempts.service.js";

export const MAX_EMAIL_ATTEMPTS = 5;
/** مهلة استرجاع صف حُجز بـsending ثم انقطع العامل قبله (دقيقتان): أقصى زمن إرسال SMTP هو 10 ثوانٍ لكل
 * خطوة من خطوات الحوار الست تقريبًا، فالدقيقة الواحدة قد تسترجع صفًا لا يزال يُرسل فيُكرر البريد. */
export const SENDING_STUCK_MINUTES = 2;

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

/** الصفوف التي حُجزت بـsending ثم انقطع العامل قبل إثباتها: يعيدها للطابور بعد المهلة. */
export async function reclaimStuckSending(pool: Pool, stuckMinutes = SENDING_STUCK_MINUTES): Promise<number> {
  const result = await pool.query(
    "UPDATE email_log SET status = 'queued', next_attempt_at = now(), updated_at = now() WHERE status = 'sending' AND updated_at < now() - make_interval(mins => $1::int)",
    [stuckMinutes],
  );
  return result.rowCount ?? 0;
}

/** (P1-06 من تدقيق الإنتاج) محو المتقدمين غير المكتملين: من كتب بريدًا لتسليم كود التأكيد
 * ثم لم يبدأ محاولة ولم يُدعَ ولم تُرفع له سيرة — صفه بيانات شخصية بلا غرض قائم،
 * يُمحى بعد ٢٤ ساعة فلا تتراكم سجلات لمن لم يوافق ولم يبدأ. */
export async function purgeUnconfirmedCandidates(pool: Pool, hours = 24): Promise<number> {
  const result = await pool.query(
    `DELETE FROM candidates c
      WHERE c.created_at < now() - make_interval(hours => $1::int)
        AND c.cv_file_id IS NULL
        AND c.confirm_ticket IS NULL
        AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.company_id = c.company_id AND a.candidate_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM invitations i WHERE i.company_id = c.company_id AND i.candidate_id = c.id)`,
    [hours],
  );
  return result.rowCount ?? 0;
}

/** (P1-07) أحداث إرسال أكواد التأكيد خارج نافذة الساعة لم تعد داخلة في أي حد — تُمحى دوريًا. */
export async function purgeOldConfirmEvents(pool: Pool, hours = 2): Promise<number> {
  const result = await pool.query("DELETE FROM confirm_code_events WHERE sent_at < now() - make_interval(hours => $1::int)", [hours]);
  return result.rowCount ?? 0;
}

/** بعد الحالة النهائية تمسح الروابط والرموز وكود تأكيد البريد من الحمولة: لا يبقى سر صالح (أو كود مكشوف) في سجل البريد. */
export async function scrubSentPayloads(pool: Pool): Promise<number> {
  const result = await pool.query(
    `UPDATE email_log SET payload = payload - 'link' - 'token' - 'reset_token' - 'invite_token' - 'code', updated_at = now()
      WHERE status IN ('sent', 'failed') AND (payload ? 'link' OR payload ? 'token' OR payload ? 'reset_token' OR payload ? 'invite_token' OR payload ? 'code')`,
  );
  return result.rowCount ?? 0;
}

/** طابور البريد — دفعة بقفل تخطّي، إرسال معزول لكل صف، والتسليم «مرة واحدة على الأقل»:
 * 1) معاملة قصيرة تحجز الصفوف بـsending (لن يلمسها عامل آخر)،
 * 2) الإرسال خارج المعاملة (لا يُبقي اتصال قاعدة مفتوحًا أثناء شبكة البريد)،
 * 3) معاملة قصيرة لكل صف تثبت sent/failed أو تعيده للطابور بتراجع.
 * فشل صف واحد لا يوقف بقية الدفعة: لكل صف try مستقل وسجل للصف المعطوب. */
export async function processEmailQueue(
  pool: Pool,
  send: SendEmail,
  onRowError?: (row: EmailQueueRow, error: unknown, fatal: boolean) => void,
): Promise<{ processed: number; sent: number; failed: number }> {
  // 1) الحجز: sending خارج إرسال البريد، فلا تُفتح معاملة أثناء اتصالات SMTP
  const reserved = await pool.query<import("pg").QueryResultRow & EmailQueueRow>(
    `UPDATE email_log SET status = 'sending', updated_at = now()
      WHERE id IN (
        SELECT id FROM email_log
         WHERE status = 'queued' AND next_attempt_at <= now()
         ORDER BY next_attempt_at
         FOR UPDATE SKIP LOCKED
         LIMIT 10
      )
      RETURNING id, to_email, template, payload, attempt_count`,
  );
  let sent = 0;
  let failed = 0;
  for (const row of reserved.rows) {
    const attempts = Number(row.attempt_count) + 1;
    // 2) الإرسال خارج المعاملة — معزول: فشل صف لا يرمي الدفعة
    let sendError: unknown = null;
    try {
      await send(row);
    } catch (error) {
      sendError = error;
    }
    // 3) الإثبات في معاملته القصيرة
    try {
      if (!sendError) {
        await pool.query("UPDATE email_log SET status = 'sent', sent_at = now(), attempt_count = attempt_count + 1, updated_at = now() WHERE id = $1", [row.id]);
        sent += 1;
      } else if (attempts >= MAX_EMAIL_ATTEMPTS) {
        const lastError = String((sendError as Error).message).slice(0, 500);
        await pool.query("UPDATE email_log SET status = 'failed', attempt_count = attempt_count + 1, last_error = $2, updated_at = now() WHERE id = $1", [row.id, lastError]);
        failed += 1;
        onRowError?.(row, sendError, true);
      } else {
        const lastError = String((sendError as Error).message).slice(0, 500);
        await pool.query("UPDATE email_log SET status = 'queued', attempt_count = attempt_count + 1, last_error = $2, next_attempt_at = now() + make_interval(mins => $3::int), updated_at = now() WHERE id = $1", [row.id, lastError, attempts]);
        onRowError?.(row, sendError, false);
      }
    } catch (dbError) {
      // فشل إثبات الصف نفسه: سجل نبّه عليه؛ الصف سيُسترجع من sending بعد المهلة
      onRowError?.(row, dbError, true);
    }
  }
  return { processed: reserved.rows.length, sent, failed };
}
