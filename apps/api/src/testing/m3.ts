/** نداءات قصيرة لاختبارات المعلم الثالث: اختبار منشور بأسئلة جاهزة، ورمز الدخول من رابط الرسالة، والطابور. */

import { BANK_QUESTIONS } from "@qiyas/bank";
import type { ApiErrorBody, CreateTestRequest, TestDetail } from "@qiyas/contracts";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { expect } from "vitest";
import type { InvitationEmailPayload } from "../shared/email-templates.js";
import { processEmailQueue } from "../worker/sweepers.js";
import { createTest, publishTest, saveQuestions } from "./m2.js";

type Headers = Record<string, string>;

/** اختبار منشور باسم وظيفة (عربي وإنجليزي) وعدد أسئلة محدد — يتطلب بنكًا مزروعًا. */
export async function publishedTest(
  app: FastifyInstance,
  headers: Headers,
  body: Pick<CreateTestRequest, "title_ar"> & Partial<CreateTestRequest>,
  questionCount = 3,
): Promise<TestDetail> {
  const draft = await createTest(app, headers, {
    job_role: "مهندس واجهات",
    job_role_en: "Frontend Engineer",
    title_en: "Frontend assessment",
    duration_min: 20,
    ...body,
  });
  await saveQuestions(app, headers, draft.id, BANK_QUESTIONS.slice(0, questionCount).map((question) => ({ bank_question_id: question.id })));
  return publishTest(app, headers, draft.id);
}

/** رمز الدخول من رابط رسالة الدعوة: …/#/apply/<رمز> → <رمز>. */
export const tokenOfLink = (link: string): string => link.slice(link.lastIndexOf("/") + 1);

export interface QueuedMail {
  id: string;
  to_email: string;
  payload: InvitationEmailPayload & Record<string, unknown>;
  status: string;
  created_at: Date;
}

/** أحدث رسالة دعوة في الطابور لبريد محدد في شركة — الدفعة الواحدة لا تكرر البريد نفسه. */
export async function invitationMailTo(pool: Pool, companyId: string, email: string): Promise<QueuedMail | undefined> {
  const result = await pool.query<QueuedMail>(
    "SELECT id, to_email, payload, status, created_at FROM email_log WHERE company_id = $1 AND template = 'invitation' AND lower(to_email) = lower($2) ORDER BY created_at DESC LIMIT 1",
    [companyId, email],
  );
  return result.rows[0];
}

/** عدد الرسائل في الطابور لشركة (كل القوالب أو قالب محدد). */
export async function mailCount(pool: Pool, companyId: string, template?: string): Promise<number> {
  return Number(
    (
      await pool.query(
        `SELECT count(*)::int AS n FROM email_log WHERE company_id = $1${template ? " AND template = $2" : ""}`,
        template ? [companyId, template] : [companyId],
      )
    ).rows[0].n,
  );
}

/** يعالج الطابور كله بمرسل اختبار حتى يفرغ، ويعيد بريد كل رسالة سُلمت — كل رسالة مرة واحدة. */
export async function drainMailQueue(pool: Pool): Promise<string[]> {
  const delivered: string[] = [];
  for (let round = 0; round < 50; round += 1) {
    const result = await processEmailQueue(pool, async (row) => {
      delivered.push(row.to_email);
    });
    if (result.processed === 0) return delivered;
  }
  throw new Error("طابور البريد لا يفرغ");
}

/** الجسد الموحد للخطأ: الحالة والرمز ورسالة عربية وإنجليزية غير فارغتين. */
export function expectError(res: { statusCode: number; body: string }, status: number, code: string): ApiErrorBody["error"] & { details?: unknown } {
  expect(res.statusCode, res.body).toBe(status);
  const body = JSON.parse(res.body) as ApiErrorBody;
  expect(body.error.code, res.body).toBe(code);
  expect(body.error.message_ar.trim().length, res.body).toBeGreaterThan(0);
  expect(body.error.message_en.trim().length, res.body).toBeGreaterThan(0);
  return body.error;
}
