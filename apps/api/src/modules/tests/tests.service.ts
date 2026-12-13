/**
 * الاختبارات (US-C5 إلى US-C8):
 * - من قالب: مسودة بنسخ مجمدة من قواعد القالب وأسئلته (تعديل البنك بعدها لا يمس الاختبار).
 * - يدوي: بنية حتى 100 سؤال ودرجات لكل سؤال.
 * - النشر (القاعدة 5): معاملة تملأ اللقطات الناقطة من المصدر في لحظتها ثم تجمّد البنية.
 * - القواعد بعد النشر: تعديلها حتى أول محاولة فقط. الأرشفة (البند 14): توقف الروابط والدعوات وتحفظ النتائج.
 */

import { BANK_BY_KEY, JOB_TEMPLATES, jobTemplateSummaries } from "@qiyas/bank";
import {
  type CreateTestRequest,
  type DeletedResponse,
  ERROR_CODES,
  type FieldIssue,
  type JobTemplateSummary,
  type QuestionShape,
  type QuestionSnapshot,
  type TestDetail,
  type TestListQuery,
  type TestListResponse,
  type TestQuestionView,
  type TestStatusName,
  type TestSummary,
  type UpdateTestRequest,
} from "@qiyas/contracts";
import {
  isUuid,
  MAX_TEST_QUESTIONS,
  roundPoints,
  sectionCounts,
  snapshotOf,
  TEST_REQUIRED_RULES,
  testPace,
  validatePoints,
  validateTestRules,
} from "@qiyas/core";
import type { Pool, PoolClient, QueryResultRow } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";

export interface Actor {
  companyId: string;
  actorId: string;
}

const TEST_COLUMNS = "id, company_id, title_ar, title_en, job_role, job_role_en, duration_min, pass_threshold_pct, attempts_allowed, shuffle, status, published_at, created_at, updated_at";
const SHAPE_COLUMNS = "speciality, section, type, title_ar, title_en, options, correct_answer, difficulty";

/** القواعد التي تُقفل بعد أول محاولة: المدة ونسبة النجاح وعدد المحاولات والخلط (تغيّرها يغيّر عدالة التقييم). */
const LOCKED_RULE_FIELDS = ["duration_min", "pass_threshold_pct", "attempts_allowed", "shuffle"] as const;
const RULE_FIELDS = ["title_ar", "title_en", "job_role", "job_role_en", ...LOCKED_RULE_FIELDS] as const;

function toSummary(row: QueryResultRow): TestSummary {
  return {
    id: row.id,
    title_ar: row.title_ar ?? null,
    title_en: row.title_en ?? null,
    job_role: row.job_role ?? null,
    job_role_en: row.job_role_en ?? null,
    duration_min: Number(row.duration_min),
    pass_threshold_pct: Number(row.pass_threshold_pct),
    attempts_allowed: Number(row.attempts_allowed),
    shuffle: Boolean(row.shuffle),
    status: row.status as TestStatusName,
    question_count: Number(row.question_count ?? 0),
    total_points: Number(row.total_points ?? 0),
    published_at: row.published_at ? new Date(row.published_at).toISOString() : null,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

const SUMMARY_SELECT = `
  SELECT t.${TEST_COLUMNS.replaceAll(", ", ", t.")},
         (SELECT COUNT(*)::int FROM test_questions tq WHERE tq.test_id = t.id) AS question_count,
         (SELECT COALESCE(SUM(tq.points), 0) FROM test_questions tq WHERE tq.test_id = t.id) AS total_points
    FROM tests t`;

async function lockTest(client: PoolClient, companyId: string, testId: string): Promise<QueryResultRow> {
  if (!isUuid(testId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const found = await client.query(
    `SELECT t.${TEST_COLUMNS.replaceAll(", ", ", t.")} FROM tests t WHERE t.company_id = $1 AND t.id = $2 FOR UPDATE`,
    [companyId, testId],
  );
  // اختبار شركة أخرى = غير موجود (عزل المستأجرين)
  if (!found.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
  return found.rows[0];
}

/** التفاصيل كما تُعرض: اللقطة المجمدة إن وُجدت وإلا السؤال الحي (مسودة). */
async function loadTestDetail(db: Pool | PoolClient, companyId: string, testId: string): Promise<TestDetail> {
  if (!isUuid(testId)) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const found = await db.query(`${SUMMARY_SELECT} WHERE t.company_id = $1 AND t.id = $2`, [companyId, testId]);
  if (!found.rowCount) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const rows = await db.query(
    `SELECT tq.id, tq.position, tq.points, tq.bank_question_id, tq.company_question_id, tq.snapshot,
            bq.type AS b_type, bq.speciality AS b_speciality, bq.section AS b_section,
            bq.title_ar AS b_title_ar, bq.title_en AS b_title_en, bq.options AS b_options,
            bq.correct_answer AS b_correct_answer, bq.difficulty AS b_difficulty,
            cq.type AS c_type, cq.speciality AS c_speciality, cq.section AS c_section,
            cq.title_ar AS c_title_ar, cq.title_en AS c_title_en, cq.options AS c_options,
            cq.correct_answer AS c_correct_answer, cq.difficulty AS c_difficulty
       FROM test_questions tq
       LEFT JOIN bank_questions bq ON bq.id = tq.bank_question_id
       LEFT JOIN company_questions cq ON cq.id = tq.company_question_id
      WHERE tq.test_id = $1
      ORDER BY tq.position`,
    [testId],
  );
  const shapeOf = (row: QueryResultRow, prefix: "b" | "c"): QuestionShape | null =>
    row[`${prefix}_type`]
      ? ({
          speciality: row[`${prefix}_speciality`],
          section: row[`${prefix}_section`],
          type: row[`${prefix}_type`],
          title_ar: row[`${prefix}_title_ar`],
          title_en: row[`${prefix}_title_en`],
          options: row[`${prefix}_options`],
          correct_answer: row[`${prefix}_correct_answer`],
          difficulty: Number(row[`${prefix}_difficulty`]),
        } as unknown as QuestionShape)
      : null;

  const questions: TestQuestionView[] = rows.rows.map((row) => {
    const source = row.bank_question_id ? "bank" : "company";
    const frozen = row.snapshot !== null && row.snapshot !== undefined;
    const question: QuestionSnapshot | null = frozen ? (row.snapshot as QuestionSnapshot) : null;
    const live = frozen ? null : shapeOf(row, source === "bank" ? "b" : "c");
    const snapshot = question ?? (live ? snapshotOf(live) : null);
    if (!snapshot) throw new Error(`سؤال اختبار بلا لقطة وبلا مصدر: ${row.id}`);
    return {
      id: row.id,
      position: Number(row.position),
      points: Number(row.points),
      source,
      question_id: row.bank_question_id ?? row.company_question_id,
      frozen,
      question: snapshot,
    };
  });

  const attempts = await db.query("SELECT 1 FROM attempts WHERE company_id = $1 AND test_id = $2 LIMIT 1", [companyId, testId]);
  const hasAttempts = Boolean(attempts.rowCount);
  const status = found.rows[0].status as TestStatusName;
  return {
    ...toSummary(found.rows[0]),
    questions,
    sections: sectionCounts(questions.map((item) => item.question.section)).filter((item) => item.count > 0),
    pace: testPace(Number(found.rows[0].duration_min), questions.length),
    has_attempts: hasAttempts,
    can: {
      edit_structure: status === "draft",
      edit_rules: status !== "archived" && (status === "draft" || !hasAttempts),
      publish: status === "draft",
      archive: status === "published",
    },
  };
}

export async function listTemplates(): Promise<JobTemplateSummary[]> {
  return jobTemplateSummaries();
}

export async function listTests(pool: Pool, companyId: string, query: TestListQuery): Promise<TestListResponse> {
  const page = query.page ?? 1;
  const pageSize = query.page_size ?? 20;
  const where = "WHERE t.company_id = $1 AND ($2::test_status IS NULL OR t.status = $2::test_status)";
  const params: unknown[] = [companyId, query.status ?? null];
  const count = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM tests t ${where}`,
    params,
  );
  const total = count.rows[0]?.total ?? 0;
  const rows = await pool.query(
    `${SUMMARY_SELECT} ${where} ORDER BY t.created_at DESC, t.id LIMIT $3 OFFSET $4`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows.rows.map(toSummary), page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) };
}

export async function getTest(pool: Pool, companyId: string, testId: string): Promise<TestDetail> {
  return loadTestDetail(pool, companyId, testId);
}

export async function createTest(pool: Pool, actor: Actor, body: CreateTestRequest): Promise<TestDetail> {
  const template = body.template_id ? JOB_TEMPLATES.find((item) => item.id === body.template_id) : undefined;
  if (body.template_id && !template) throw new DomainError(ERROR_CODES.NOT_FOUND, { fields: ["template_id"] });
  const source = body as Record<string, unknown>;
  // صرّح الطلب بقيمة فهي الأولى، وإلا فقاعدة القالب، وإلا فالقيمة الافتراضية
  const pick = (field: string, fallback: unknown) =>
    source[field] !== undefined ? source[field] : template ? (template as unknown as Record<string, unknown>)[field] ?? fallback : fallback;
  // المسمى الوظيفي في القالب بحرفتيه: job_role_ar/job_role_en، وفي الاختبار job_role/job_role_en
  const jobRole = (field: "job_role" | "job_role_en") => {
    if (source[field] !== undefined) return source[field];
    const fromTemplate = template ? (field === "job_role" ? template.job_role_ar : template.job_role_en) : undefined;
    return fromTemplate ?? null;
  };
  const rules: Record<string, unknown> = {
    title_ar: pick("title_ar", null),
    title_en: pick("title_en", null),
    job_role: jobRole("job_role"),
    job_role_en: jobRole("job_role_en"),
    duration_min: pick("duration_min", 30),
    pass_threshold_pct: pick("pass_threshold_pct", 60),
    attempts_allowed: pick("attempts_allowed", 1),
    shuffle: pick("shuffle", false),
  };
  const issues = validateTestRules(rules, TEST_REQUIRED_RULES);
  if (issues.length > 0) throw fieldError(issues);

  return inTransaction(pool, async (client) => {
    const inserted = await client.query(
      `INSERT INTO tests (company_id, title_ar, title_en, job_role, job_role_en, duration_min, pass_threshold_pct, attempts_allowed, shuffle, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        actor.companyId,
        rules.title_ar ?? null,
        rules.title_en ?? null,
        rules.job_role ?? null,
        rules.job_role_en ?? null,
        rules.duration_min,
        rules.pass_threshold_pct,
        rules.attempts_allowed,
        Boolean(rules.shuffle),
        actor.actorId,
      ],
    );
    const testId = inserted.rows[0].id;
    // US-C5: نسخ مجمدة من أسئلة القالب في لحظة الإنشاء — تعديل البنك بعدها لا يغيّر ما سيراه المتقدم
    if (template) {
      for (const [index, item] of template.questions.entries()) {
        const bankQuestion = BANK_BY_KEY.get(item.key);
        if (!bankQuestion) throw new Error(`القالب ${template.id} يشير إلى سؤال غير موجود: ${item.key}`);
        await client.query(
          `INSERT INTO test_questions (company_id, test_id, bank_question_id, position, points, snapshot)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [actor.companyId, testId, bankQuestion.id, index + 1, item.points, JSON.stringify(snapshotOf(bankQuestion.shape))],
        );
      }
    }
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.create",
      entity: "test",
      entityId: testId,
      meta: { template_id: template?.id ?? null, question_count: template?.questions.length ?? 0 },
    });
    return loadTestDetail(client, actor.companyId, testId);
  });
}

export async function updateTest(pool: Pool, actor: Actor, testId: string, body: UpdateTestRequest): Promise<TestDetail> {
  const patch = body as Record<string, unknown>;
  return inTransaction(pool, async (client) => {
    const current = await lockTest(client, actor.companyId, testId);
    if (current.status === "archived") throw new DomainError(ERROR_CODES.TEST_STATE_INVALID, { reason: "archived" });
    // بعد النشر لا إضافة ولا حذف للأسئلة (البنية مجمّدة)
    if (patch.questions !== undefined && current.status !== "draft") {
      throw new DomainError(ERROR_CODES.TEST_FROZEN, { test_id: testId });
    }

    const rulesTouched = RULE_FIELDS.some((field) => patch[field] !== undefined);
    const rules: Record<string, unknown> = {};
    for (const field of RULE_FIELDS) rules[field] = patch[field] !== undefined ? patch[field] : current[field] ?? null;

    if (rulesTouched) {
      const issues = validateTestRules(rules, TEST_REQUIRED_RULES);
      if (issues.length > 0) throw fieldError(issues);
      // القواعد تُعدّل بعد النشر حتى أول محاولة فقط؛ وجود محاولة واحدة يطلب نسخة جديدة
      const lockedChanged = LOCKED_RULE_FIELDS.some((field) => patch[field] !== undefined && patch[field] !== current[field]);
      if (current.status !== "draft" && lockedChanged) {
        const attempts = await client.query("SELECT 1 FROM attempts WHERE company_id = $1 AND test_id = $2 LIMIT 1", [actor.companyId, testId]);
        if (attempts.rowCount) throw new DomainError(ERROR_CODES.TEST_LOCKED, { test_id: testId });
      }
    }

    if (patch.questions !== undefined) {
      const refs = patch.questions as Array<{ bank_question_id?: unknown; company_question_id?: unknown; points?: unknown }>;
      if (refs.length > MAX_TEST_QUESTIONS) {
        throw fieldError([
          {
            field: "questions",
            message_ar: `الحد الأقصى ${MAX_TEST_QUESTIONS} سؤال في الاختبار.`,
            message_en: `The maximum is ${MAX_TEST_QUESTIONS} questions per test.`,
          },
        ]);
      }
      const issues: FieldIssue[] = [];
      const bankIds = new Set<string>();
      const companyIds = new Set<string>();
      // السؤال نفسه لا يتكرر في الاختبار: تكراره يضاعف وزنه بلا معنى
      const seen = new Set<string>();
      refs.forEach((ref, index) => {
        issues.push(...validatePoints(ref.points ?? 1, `questions.${index}.points`));
        const bankId = ref.bank_question_id;
        const companyId = ref.company_question_id;
        if (typeof bankId === "string" && companyId === undefined) {
          if (isUuid(bankId)) bankIds.add(bankId);
          else issues.push({ field: `questions.${index}.bank_question_id`, message_ar: "سؤال بنك غير موجود.", message_en: "Bank question not found." });
          if (seen.has(`bank:${bankId}`)) issues.push({ field: `questions.${index}.bank_question_id`, message_ar: "هذا السؤال مضاف مسبقًا في الاختبار.", message_en: "This question is already in the test." });
          seen.add(`bank:${bankId}`);
        } else if (typeof companyId === "string" && bankId === undefined) {
          if (isUuid(companyId)) companyIds.add(companyId);
          else issues.push({ field: `questions.${index}.company_question_id`, message_ar: "سؤال خاص غير موجود.", message_en: "Company question not found." });
          if (seen.has(`company:${companyId}`)) issues.push({ field: `questions.${index}.company_question_id`, message_ar: "هذا السؤال مضاف مسبقًا في الاختبار.", message_en: "This question is already in the test." });
          seen.add(`company:${companyId}`);
        } else {
          issues.push({ field: `questions.${index}`, message_ar: "حدّد مصدرًا واحدًا فقط لكل سؤال.", message_en: "Give exactly one source for each question." });
        }
      });
      if (issues.length > 0) throw fieldError(issues);

      // اللقطات المحفوظة للأسئلة المُبقاة تبقى (نسخة القالب المجمدة لا تذوب بإعادة الحفظ)
      const existing = await client.query("SELECT bank_question_id, company_question_id, snapshot FROM test_questions WHERE test_id = $1", [testId]);
      const keptSnapshots = new Map<string, unknown>();
      for (const row of existing.rows) {
        if (row.snapshot) keptSnapshots.set(`${row.bank_question_id ? "bank" : "company"}:${row.bank_question_id ?? row.company_question_id}`, row.snapshot);
      }

      // سؤال بنك نشط، أو سؤال خاص لشركتي — أو مرجع يحمل لقطة محفوظة (ينفرد حتى لو تعطّل أصله)
      const bankRows =
        bankIds.size > 0
          ? (await client.query(`SELECT id FROM bank_questions WHERE id = ANY($1::uuid[]) AND is_active = TRUE`, [[...bankIds]])).rows
          : [];
      const companyRows =
        companyIds.size > 0
          ? (await client.query(`SELECT id FROM company_questions WHERE company_id = $1 AND id = ANY($2::uuid[])`, [actor.companyId, [...companyIds]])).rows
          : [];
      const known = new Set([...bankRows, ...companyRows].map((row) => row.id));
      const missing = [...bankIds, ...companyIds].filter((id) => !known.has(id) && !keptSnapshots.has(`${bankIds.has(id) ? "bank" : "company"}:${id}`));
      if (missing.length > 0) throw new DomainError(ERROR_CODES.NOT_FOUND, { fields: missing.map((id) => (bankIds.has(id) ? "bank_question_id" : "company_question_id")) });

      await client.query("DELETE FROM test_questions WHERE test_id = $1", [testId]);
      for (const [index, ref] of refs.entries()) {
        const source = typeof ref.bank_question_id === "string" ? "bank" : "company";
        const questionId = source === "bank" ? ref.bank_question_id : ref.company_question_id;
        const snapshot = keptSnapshots.get(`${source}:${questionId}`);
        await client.query(
          `INSERT INTO test_questions (company_id, test_id, bank_question_id, company_question_id, position, points, snapshot)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
          [actor.companyId, testId, source === "bank" ? questionId : null, source === "company" ? questionId : null, index + 1, roundPoints(Number(ref.points ?? 1)), snapshot ? JSON.stringify(snapshot) : null],
        );
      }
    }

    if (rulesTouched) {
      await client.query(
        `UPDATE tests SET title_ar = $3, title_en = $4, job_role = $5, job_role_en = $6,
                            duration_min = $7, pass_threshold_pct = $8, attempts_allowed = $9, shuffle = $10, updated_at = now()
          WHERE id = $1 AND company_id = $2`,
        [testId, actor.companyId, rules.title_ar ?? null, rules.title_en ?? null, rules.job_role ?? null, rules.job_role_en ?? null, rules.duration_min, rules.pass_threshold_pct, rules.attempts_allowed, Boolean(rules.shuffle)],
      );
    }

    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.update",
      entity: "test",
      entityId: testId,
      meta: { structure_changed: patch.questions !== undefined, fields: RULE_FIELDS.filter((field) => patch[field] !== undefined) },
    });
    return loadTestDetail(client, actor.companyId, testId);
  });
}

/** النشر (US-C8 والقاعدة 5): معاملة واحدة تقفل الاختبار، تملأ اللقطات الناقطة، ثم تثبت الحالة. */
export async function publishTest(pool: Pool, actor: Actor, testId: string): Promise<TestDetail> {
  return inTransaction(pool, async (client) => {
    const current = await lockTest(client, actor.companyId, testId);
    if (current.status !== "draft") {
      throw new DomainError(ERROR_CODES.TEST_STATE_INVALID, { reason: "not_draft", status: current.status });
    }
    const questions = await client.query(
      "SELECT id, bank_question_id, company_question_id, snapshot FROM test_questions WHERE test_id = $1 ORDER BY position",
      [testId],
    );
    if (!questions.rowCount) {
      throw fieldError([{ field: "questions", message_ar: "أضف سؤالًا واحدًا على الأقل قبل النشر.", message_en: "Add at least one question before publishing." }]);
    }
    let filled = 0;
    for (const row of questions.rows) {
      if (row.snapshot) continue;
      const source = row.bank_question_id
        ? (await client.query(`SELECT ${SHAPE_COLUMNS} FROM bank_questions WHERE id = $1`, [row.bank_question_id])).rows[0]
        : (await client.query(`SELECT ${SHAPE_COLUMNS} FROM company_questions WHERE company_id = $1 AND id = $2`, [actor.companyId, row.company_question_id])).rows[0];
      if (!source) throw new Error(`مصدر سؤال الاختبار مفقود: ${row.id}`);
      await client.query("UPDATE test_questions SET snapshot = $2::jsonb WHERE id = $1", [row.id, JSON.stringify(snapshotOf(source as unknown as QuestionShape))]);
      filled += 1;
    }
    await client.query("UPDATE tests SET status = 'published', published_at = now(), updated_at = now() WHERE id = $1", [testId]);
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.publish",
      entity: "test",
      entityId: testId,
      meta: { question_count: questions.rowCount, snapshots_filled: filled },
    });
    return loadTestDetail(client, actor.companyId, testId);
  });
}

/** الأرشفة (US-C8 والبند 14): توقف كل روابط الاختبار ودعواته وتُبقي نتائجه (المحاولات) كما هي. */
export async function archiveTest(pool: Pool, actor: Actor, testId: string): Promise<TestDetail> {
  return inTransaction(pool, async (client) => {
    const current = await lockTest(client, actor.companyId, testId);
    if (current.status !== "published") {
      throw new DomainError(ERROR_CODES.TEST_STATE_INVALID, { reason: "not_published", status: current.status });
    }
    await client.query("UPDATE tests SET status = 'archived', updated_at = now() WHERE id = $1", [testId]);
    const links = await client.query(
      "UPDATE test_links SET is_paused = TRUE WHERE company_id = $1 AND test_id = $2 AND is_paused = FALSE",
      [actor.companyId, testId],
    );
    const invitations = await client.query(
      "UPDATE invitations SET status = 'expired' WHERE company_id = $1 AND test_id = $2 AND status IN ('sent', 'opened')",
      [actor.companyId, testId],
    );
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.archive",
      entity: "test",
      entityId: testId,
      meta: { paused_links: links.rowCount ?? 0, expired_invitations: invitations.rowCount ?? 0 },
    });
    return loadTestDetail(client, actor.companyId, testId);
  });
}

/**
 * الحذف النهائي لاختبار مؤرشف (المالك وحده — مصفوفة الصلاحيات): يسجَّل في التدقيق قبل الحذف،
 * ثم تُمحى محاولاته وإجاباته ودعواته وروابطه وكتم إشعاراته وأسئلته؛ والمتقدمون أنفسهم باقون
 * لاختباراتهم الأخرى وملفاتهم. الحذف على غير المؤرشف مرفوض (TEST_STATE_INVALID).
 */
export async function deleteTest(pool: Pool, actor: Actor, testId: string): Promise<DeletedResponse> {
  return inTransaction(pool, async (client) => {
    const current = await lockTest(client, actor.companyId, testId);
    if (current.status !== "archived") {
      throw new DomainError(ERROR_CODES.TEST_STATE_INVALID, { reason: "not_archived", status: current.status });
    }
    const counts = (
      await client.query(
        `SELECT (SELECT count(*)::int FROM attempts a WHERE a.company_id = $1 AND a.test_id = $2) AS attempts,
                (SELECT count(*)::int FROM invitations i WHERE i.company_id = $1 AND i.test_id = $2) AS invitations`,
        [actor.companyId, testId],
      )
    ).rows[0];
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.delete",
      entity: "test",
      entityId: testId,
      meta: { attempt_count: counts.attempts, invitation_count: counts.invitations },
    });
    await client.query(
      `DELETE FROM attempt_answers WHERE company_id = $1 AND attempt_id IN
         (SELECT id FROM attempts WHERE company_id = $1 AND test_id = $2)`,
      [actor.companyId, testId],
    );
    await client.query("DELETE FROM attempts WHERE company_id = $1 AND test_id = $2", [actor.companyId, testId]);
    await client.query("DELETE FROM invitations WHERE company_id = $1 AND test_id = $2", [actor.companyId, testId]);
    await client.query("DELETE FROM test_links WHERE company_id = $1 AND test_id = $2", [actor.companyId, testId]);
    await client.query("DELETE FROM test_notification_mutes WHERE company_id = $1 AND test_id = $2", [actor.companyId, testId]);
    await client.query("DELETE FROM test_questions WHERE company_id = $1 AND test_id = $2", [actor.companyId, testId]);
    await client.query("DELETE FROM tests WHERE company_id = $1 AND id = $2", [actor.companyId, testId]);
    return { id: testId, deleted: true as const };
  });
}

/** نسخة جديدة من اختبار (بديل تعديل المنشور بعد أول محاولة): مسودة بقواعده وبنيته ولقطاته كما هي. */
export async function copyTest(pool: Pool, actor: Actor, testId: string): Promise<TestDetail> {
  return inTransaction(pool, async (client) => {
    const source = await lockTest(client, actor.companyId, testId);
    const inserted = await client.query(
      `INSERT INTO tests (company_id, title_ar, title_en, job_role, job_role_en, duration_min, pass_threshold_pct, attempts_allowed, shuffle, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        actor.companyId,
        source.title_ar ?? null,
        source.title_en ?? null,
        source.job_role ?? null,
        source.job_role_en ?? null,
        source.duration_min,
        source.pass_threshold_pct,
        source.attempts_allowed,
        source.shuffle,
        actor.actorId,
      ],
    );
    const copyId = inserted.rows[0].id;
    await client.query(
      `INSERT INTO test_questions (company_id, test_id, bank_question_id, company_question_id, position, points, snapshot)
       SELECT company_id, $2, bank_question_id, company_question_id, position, points, snapshot FROM test_questions WHERE test_id = $1`,
      [testId, copyId],
    );
    await audit(client, {
      companyId: actor.companyId,
      actorType: "staff",
      actorId: actor.actorId,
      action: "test.copy",
      entity: "test",
      entityId: copyId,
      meta: { source_id: testId },
    });
    return loadTestDetail(client, actor.companyId, copyId);
  });
}

