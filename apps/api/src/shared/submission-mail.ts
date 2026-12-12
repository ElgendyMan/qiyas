/**
 * إشعار التسليم (US-C11): عند إغلاق محاولة — بتسليم متقدمها أو بانتهاء وقتها — يُصفّ بريد
 * في الطابور لكل عضو نشط في الشركة لم يكتم إشعارات هذا الاختبار، فيهلك العامل الخلفي بإرساله
 * في دورته التالية (أقل من دقيقة). يُستدعى داخل معاملة الإغلاق نفسها فلا يُرسل إشعار عن إغلاق لم يثبت.
 */
import type { PoolClient } from "pg";

export interface SubmissionNoticeInput {
  companyId: string;
  attemptId: string;
  webBaseUrl: string;
}

/** يصفّ صفوف البريد؛ يعيد عددها (صفر إن كُتم الجميع أو لم يبقَ عضو نشط). */
export async function enqueueSubmissionEmails(client: PoolClient, input: SubmissionNoticeInput): Promise<number> {
  const result = await client.query(
    `INSERT INTO email_log (company_id, to_email, template, payload)
     SELECT u.company_id, u.email, 'attempt-submitted',
            jsonb_build_object(
              'locale', c.default_locale, 'company_name', c.name,
              'candidate_name', cd.name, 'test_title', COALESCE(NULLIF(t.title_ar, ''), NULLIF(t.title_en, ''), t.job_role),
              'attempt_no', a.attempt_no, 'final', (a.final_score_pct IS NOT NULL),
              'score_pct', a.final_score_pct, 'closed_via', a.closed_via,
              'link', $3 || '/#/tests/' || a.test_id || '/results')
       FROM staff_users u
       JOIN companies c ON c.id = u.company_id
       JOIN attempts a ON a.company_id = u.company_id AND a.id = $2
       JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
       JOIN candidates cd ON cd.company_id = a.company_id AND cd.id = a.candidate_id
      WHERE u.company_id = $1 AND u.status = 'active' AND c.status = 'active'
        AND NOT EXISTS (SELECT 1 FROM test_notification_mutes m
                         WHERE m.company_id = $1 AND m.test_id = a.test_id AND m.user_id = u.id)`,
    [input.companyId, input.attemptId, input.webBaseUrl],
  );
  return result.rowCount ?? 0;
}
