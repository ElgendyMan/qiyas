/** قراءة مشتركة بين الدعوات والروابط ودخول المتقدم (المعلم الثالث): قفل اختبار الشركة، وشرط النشر، واسم الوظيفة. */

import { ERROR_CODES } from "@qiyas/contracts";
import { isUuid } from "@qiyas/core";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { DomainError } from "../../shared/domain-error.js";

const TEST_COLUMNS = "id, title_ar, title_en, job_role, job_role_en, duration_min, attempts_allowed, shuffle, status";

/** يقرأ اختبار الشركة مع قفله — اختبار شركة أخرى = غير موجود (عزل المستأجرين). القفل يبقى حتى نهاية المعاملة. */
export async function lockOwnedTest(db: Pool | PoolClient, companyId: string, testId: string): Promise<QueryResultRow> {
  if (!isUuid(testId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const found = await db.query(`SELECT t.${TEST_COLUMNS.replaceAll(", ", ", t.")} FROM tests t WHERE t.company_id = $1 AND t.id = $2 FOR UPDATE`, [companyId, testId]);
  if (!found.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return found.rows[0];
}

/** الدعوات والروابط للاختبار المنشور فقط؛ المسودة لم تُراجع والمؤرشف أُوقف (القاعدة 5 والبند 14). */
export function requirePublished(status: string): void {
  if (status !== "published") {
    throw new DomainError(ERROR_CODES.TEST_STATE_INVALID, { reason: status === "draft" ? "not_published" : "archived", status });
  }
}

/** اسم الوظيفة كما يُذكر في الدعوة وصفحة التعريف: المسمى الوظيفي وإلا عنوان الاختبار. */
export function jobTitleOf(test: QueryResultRow): { ar: string; en: string | null } {
  return { ar: test.job_role ?? test.title_ar ?? test.title_en ?? "", en: test.job_role_en ?? test.title_en ?? test.job_role ?? null };
}
