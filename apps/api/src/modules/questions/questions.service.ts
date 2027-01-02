/**
 * بنك الأسئلة (المشترك، للقراءة) والأسئلة الخاصة (US-C3 وUS-C4).
 * القاعدة 4: السؤال الذي دخل اختبارًا منشورًا لا يُحذف — وسم «مستخدم» ورفض برسالة واضحة.
 */

import {
  ERROR_CODES,
  type QuestionListQuery,
  type QuestionListResponse,
  type QuestionView,
} from "@qiyas/contracts";
import { isUuid, normalizeQuestion, questionView, validateQuestionShape } from "@qiyas/core";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";

export type QuestionSource = "bank" | "company";

interface ListArgs {
  source: QuestionSource;
  /** null لبنك الأسئلة (مشترك)، ومعرف الشركة للأسئلة الخاصة. */
  companyId: string | null;
  query: QuestionListQuery;
}

/** نص البحث حرفي: الرموز الخاصة بـ LIKE تُهرّب حتى يبقى البحث نصيًا لا نمطيًا. */
function searchPattern(text: string | undefined): string | null {
  if (!text || text.trim() === "") return null;
  return `%${text.trim().replace(/[\\%_]/g, "\\$&")}%`;
}

const USED_IN_PUBLISHED = `EXISTS (
  SELECT 1 FROM test_questions tq
  JOIN tests t ON t.id = tq.test_id AND t.company_id = q.company_id
  WHERE tq.company_question_id = q.id AND t.status <> 'draft'
) AS is_used_in_published`;

/** قائمة صفحات: فلاتر + بحث في الصياغتين + ترقيم صفحات (20 افتراضيًا). */
export async function listQuestions(pool: Pool, args: ListArgs): Promise<QuestionListResponse> {
  const { query } = args;
  const page = query.page ?? 1;
  const pageSize = query.page_size ?? 20;
  const params: unknown[] = [
    query.speciality ?? null,
    query.section ?? null,
    query.type ?? null,
    query.difficulty ?? null,
    query.lang ?? null,
    searchPattern(query.q),
  ];
  const where = `
     ($1::speciality IS NULL OR q.speciality = $1::speciality)
     AND ($2::question_section IS NULL OR q.section = $2::question_section)
     AND ($3::question_type IS NULL OR q.type = $3::question_type)
     AND ($4::smallint IS NULL OR q.difficulty = $4::smallint)
     AND ($5::text IS NULL
          OR ($5::text = 'ar' AND q.title_ar IS NOT NULL)
          OR ($5::text = 'en' AND q.title_en IS NOT NULL)
          OR ($5::text = 'both' AND q.title_ar IS NOT NULL AND q.title_en IS NOT NULL))
     AND ($6::text IS NULL OR q.title_ar ILIKE $6::text OR q.title_en ILIKE $6::text)`;
  // البنك لا يعرض إلا النشط؛ أسئلة الشركة كلها لشركتها وحدها، أحدثها أولًا
  const isBank = args.source === "bank";
  const scope = isBank ? "q.is_active = TRUE" : "q.company_id = $7::uuid";
  const table = isBank ? "bank_questions" : "company_questions";
  const order = isBank ? "q.speciality, q.section, q.type, q.difficulty, q.id" : "q.created_at DESC, q.id";
  const extra = isBank ? "" : `, ${USED_IN_PUBLISHED}`;

  const filterParams = isBank ? params : [...params, args.companyId];
  const limitParam = `$${filterParams.length + 1}`;
  const offsetParam = `$${filterParams.length + 2}`;
  const count = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM ${table} q WHERE ${scope} AND ${where}`,
    filterParams,
  );
  const total = count.rows[0]?.total ?? 0;

  const rows = await pool.query<QueryResultRow>(
    `SELECT q.id, q.speciality, q.section, q.type, q.title_ar, q.title_en, q.options, q.correct_answer, q.difficulty, q.topic, q.rationale, q.model_answer, q.rubric, q.language${extra}
       FROM ${table} q
      WHERE ${scope} AND ${where}
      ORDER BY ${order}
      LIMIT ${limitParam} OFFSET ${offsetParam}`,
    [...filterParams, pageSize, (page - 1) * pageSize],
  );

  return {
    items: rows.rows.map((row) => questionView(row, args.source)),
    page,
    page_size: pageSize,
    total,
    total_pages: Math.ceil(total / pageSize),
  };
}

export interface Actor {
  companyId: string;
  actorId: string;
}

async function findCompanyQuestion(db: Pool | PoolClient, companyId: string, id: string, lock = false) {
  if (!isUuid(id)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const found = await db.query(
    `SELECT q.id, q.speciality, q.section, q.type, q.title_ar, q.title_en, q.options, q.correct_answer, q.difficulty, q.topic, q.rationale, q.model_answer, q.rubric, q.language, ${USED_IN_PUBLISHED}
       FROM company_questions q
      WHERE q.company_id = $1 AND q.id = $2${lock ? " FOR UPDATE" : ""}`,
    [companyId, id],
  );
  // معرف سؤال شركة أخرى أو معرف غير صالح = غير موجود (عزل المستأجرين)
  if (!found.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return found.rows[0];
}

export async function getCompanyQuestion(pool: Pool, actor: Actor, id: string): Promise<QuestionView> {
  return questionView(await findCompanyQuestion(pool, actor.companyId, id), "company");
}

export async function createCompanyQuestion(pool: Pool, actor: Actor, body: Record<string, unknown>): Promise<QuestionView> {
  const issues = validateQuestionShape(body);
  if (issues.length > 0) throw fieldError(issues);
  const shape = normalizeQuestion(body);
  const inserted = await pool.query(
    `INSERT INTO company_questions (company_id, speciality, section, type, title_ar, title_en, options, correct_answer, difficulty, created_by,
                                    topic, rationale, model_answer, rubric, language)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12::jsonb, $13, $14::jsonb, $15)
     RETURNING id, speciality, section, type, title_ar, title_en, options, correct_answer, difficulty, topic, rationale, model_answer, rubric, language`,
    [
      actor.companyId,
      shape.speciality,
      shape.section,
      shape.type,
      shape.title_ar,
      shape.title_en,
      shape.options ? JSON.stringify(shape.options) : null,
      shape.correct_answer === null ? null : JSON.stringify(shape.correct_answer),
      shape.difficulty,
      actor.actorId,
      shape.topic ?? null,
      shape.rationale ? JSON.stringify(shape.rationale) : null,
      shape.model_answer ?? null,
      shape.rubric ? JSON.stringify(shape.rubric) : null,
      shape.language ?? null,
    ],
  );
  await audit(pool, {
    companyId: actor.companyId,
    actorType: "staff",
    actorId: actor.actorId,
    action: "question.create",
    entity: "company_question",
    entityId: inserted.rows[0].id,
    meta: { type: shape.type, section: shape.section, speciality: shape.speciality, missing_field: !shape.title_ar ? "title_ar" : !shape.title_en ? "title_en" : null },
  });
  // القراءة بعد الإدراج تُكمل وسم «مستخدم» (false هنا) كما في كل عرض
  return questionView(await findCompanyQuestion(pool, actor.companyId, inserted.rows[0].id), "company");
}

/** تعديل سؤال خاص: النسخ في الاختبارات المنشورة مجمّدة فلا تتأثر (القاعدة 5)، والمسودات ترى النسخة الحيّة. */
export async function updateCompanyQuestion(pool: Pool, actor: Actor, id: string, body: Record<string, unknown>): Promise<QuestionView> {
  if (!isUuid(id)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const issues = validateQuestionShape(body);
  if (issues.length > 0) throw fieldError(issues);
  const shape = normalizeQuestion(body);
  const updated = await pool.query(
    `UPDATE company_questions
        SET speciality = $3, section = $4, type = $5, title_ar = $6, title_en = $7,
            options = $8::jsonb, correct_answer = $9::jsonb, difficulty = $10,
            topic = $11, rationale = $12::jsonb, model_answer = $13, rubric = $14::jsonb, language = $15, updated_at = now()
      WHERE company_id = $1 AND id = $2
      RETURNING id, speciality, section, type, title_ar, title_en, options, correct_answer, difficulty, topic, rationale, model_answer, rubric, language`,
    [
      actor.companyId,
      id,
      shape.speciality,
      shape.section,
      shape.type,
      shape.title_ar,
      shape.title_en,
      shape.options ? JSON.stringify(shape.options) : null,
      shape.correct_answer === null ? null : JSON.stringify(shape.correct_answer),
      shape.difficulty,
      shape.topic ?? null,
      shape.rationale ? JSON.stringify(shape.rationale) : null,
      shape.model_answer ?? null,
      shape.rubric ? JSON.stringify(shape.rubric) : null,
      shape.language ?? null,
    ],
  );
  if (!updated.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
  await audit(pool, {
    companyId: actor.companyId,
    actorType: "staff",
    actorId: actor.actorId,
    action: "question.update",
    entity: "company_question",
    entityId: id,
    meta: { type: shape.type },
  });
  return questionView(await findCompanyQuestion(pool, actor.companyId, id), "company");
}

/** إعادة ترقيم أسئلة اختبار بعد إزالة أحدها: 1..n بلا فجوات. */
export async function renumberTestQuestions(db: Pool | PoolClient, testId: string): Promise<void> {
  await db.query(
    `UPDATE test_questions tq SET position = numbered.position
       FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY position) AS position FROM test_questions WHERE test_id = $1) numbered
      WHERE tq.id = numbered.id AND tq.position <> numbered.position`,
    [testId],
  );
}

/**
 * حذف سؤال خاص (القاعدة 4): دخل اختبارًا منشورًا أو مؤرشفًا → رفض برسالة وسم «مستخدم».
 * غير مستخدم: يُحذف ويُزال من المسودات التي تستخدمه مع إعادة ترقيمها.
 */
export async function deleteCompanyQuestion(pool: Pool, actor: Actor, id: string): Promise<void> {
  await inTransaction(pool, async (client) => {
    await findCompanyQuestion(client, actor.companyId, id, true);
    const used = await client.query(
      `SELECT t.id FROM tests t JOIN test_questions tq ON tq.test_id = t.id
        WHERE tq.company_question_id = $1 AND t.company_id = $2 AND t.status <> 'draft'
        LIMIT 1`,
      [id, actor.companyId],
    );
    if (used.rowCount) throw new DomainError(ERROR_CODES.QUESTION_IN_USE, { question_id: id, test_id: used.rows[0].id });

    const drafts = await client.query(
      `SELECT DISTINCT tq.test_id FROM test_questions tq JOIN tests t ON t.id = tq.test_id
        WHERE tq.company_question_id = $1 AND t.company_id = $2 AND t.status = 'draft'`,
      [id, actor.companyId],
    );
    await client.query("DELETE FROM test_questions WHERE company_question_id = $1", [id]);
    for (const row of drafts.rows) await renumberTestQuestions(client, row.test_id);
    await client.query("DELETE FROM company_questions WHERE company_id = $1 AND id = $2", [actor.companyId, id]);
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "question.delete",
      entity: "company_question",
      entityId: id,
      meta: { removed_from_drafts: drafts.rows.length },
    });
  });
}
