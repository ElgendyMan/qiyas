/**
 * النتائج وخط القرار (المعلم الخامس — US-C11 إلى US-C14): جدول المقارنة بآخر محاولة مكتملة
 * (القاعدة 2)، وتقرير المتقدم سؤالًا بسؤال مع إشارات الجلسة، وطابور المراجعة المقالية،
 * وتصحيح المقال الذي يقلب الدرجة من مبدئية إلى نهائية (القاعدة 6 والبند 8)، وكتم إشعارات اختبار.
 */

import {
  type CandidateReport,
  type ComparisonRow,
  ERROR_CODES,
  type NotificationMuteResponse,
  type PipelineEventView,
  type ReportQuestion,
  type ReviewGradeResponse,
  type ReviewQueueItem,
} from "@qiyas/contracts";
import type { Pool } from "pg";
import { audit } from "../../shared/audit.js";
import { DomainError } from "../../shared/domain-error.js";
import { fieldError } from "../../shared/field-error.js";
import { inTransaction } from "../../shared/transaction.js";

const iso = (value: unknown): string | null => (value ? new Date(value as string).toISOString() : null);
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/** الدرجة المبدئية لمحاولة (باسم جدولها): 100 × مجموع المكتسب ÷ مجموع نقاط أسئلتها — بدرجتين. */
const autoScoreOf = (alias: string) =>
  `round(100.0 * COALESCE((SELECT SUM(x.points_earned) FROM attempt_answers x
        WHERE x.company_id = ${alias}.company_id AND x.attempt_id = ${alias}.id), 0)
    / NULLIF((SELECT SUM(q.points) FROM test_questions q
        WHERE q.company_id = ${alias}.company_id AND q.id = ANY(${alias}.question_order)), 0), 2)`;

/** سطر المقارنة: متقدم واحد، وآخر محاولة مكتملة له معتمدة (القاعدة 2)، ومحاولته الجارية إن وُجدت. */
function rowOf(row: Record<string, unknown>): ComparisonRow {
  const graded = row.attempt_id !== null && row.attempt_status === "graded";
  const running = row.running_id === null
    ? null
    : {
        id: String(row.running_id),
        attempt_no: Number(row.running_no),
        started_at: new Date(row.started_at as string).toISOString(),
        expires_at: new Date(row.expires_at as string).toISOString(),
      };
  return {
    candidate: { id: String(row.id), name: String(row.name), email: String(row.email) },
    stage: row.current_stage as ComparisonRow["stage"],
    attempt: row.attempt_id === null
      ? { id: null, attempt_no: null, status: null, score_pct: null, auto_score_pct: null, passed: null, final: false, submitted_at: null }
      : {
          id: String(row.attempt_id),
          attempt_no: Number(row.attempt_no),
          status: row.attempt_status as ComparisonRow["attempt"]["status"],
          // نهائية بعد اكتمال تصحيح المقالي (القاعدة 6)؛ وإلا المبدئية فقط
          score_pct: graded ? num(row.final_score_pct) : null,
          auto_score_pct: graded ? null : num(row.auto_score_pct),
          passed: graded ? row.is_passed === true : null,
          final: graded,
          submitted_at: iso(row.submitted_at),
        },
    in_progress: running,
    tab_switches: Number(running ? row.running_switches : row.closed_switches ?? 0),
  };
}

/** جدول المقارنة (US-C14): كل متقدم للاختبار — بالدعوة أو بمحاولة — ولو لم يبدأ بعد. */
export async function listComparison(pool: Pool, companyId: string, testId: string): Promise<ComparisonRow[]> {
  const test = (await pool.query("SELECT 1 FROM tests WHERE company_id = $1 AND id = $2", [companyId, testId])).rows[0];
  if (!test) throw new DomainError(ERROR_CODES.NOT_FOUND);
  const result = await pool.query(
    `WITH test_candidates AS (
         SELECT cd.id, cd.name, cd.email, cd.current_stage FROM candidates cd
          WHERE cd.company_id = $1 AND (
                EXISTS (SELECT 1 FROM invitations i
                         WHERE i.company_id = cd.company_id AND i.candidate_id = cd.id AND i.test_id = $2)
             OR EXISTS (SELECT 1 FROM attempts ax
                         WHERE ax.company_id = cd.company_id AND ax.candidate_id = cd.id AND ax.test_id = $2))
     ), last_completed AS (
         SELECT DISTINCT ON (a.candidate_id) a.candidate_id, a.id AS attempt_id, a.attempt_no,
                a.status AS attempt_status, a.final_score_pct, a.is_passed, a.submitted_at,
                a.tab_switch_count AS closed_switches, ${autoScoreOf("a")} AS auto_score_pct
           FROM attempts a
          WHERE a.company_id = $1 AND a.test_id = $2 AND a.status IN ('submitted', 'expired', 'graded')
          ORDER BY a.candidate_id, a.attempt_no DESC
     ), running AS (
         SELECT DISTINCT ON (a.candidate_id) a.candidate_id, a.id AS running_id, a.attempt_no AS running_no,
                a.started_at, a.expires_at, a.tab_switch_count AS running_switches
           FROM attempts a
          WHERE a.company_id = $1 AND a.test_id = $2 AND a.status = 'in_progress'
          ORDER BY a.candidate_id, a.attempt_no DESC
     )
     SELECT tc.id, tc.name, tc.email, tc.current_stage,
            lc.attempt_id, lc.attempt_no, lc.attempt_status, lc.final_score_pct, lc.is_passed, lc.submitted_at,
            lc.closed_switches, lc.auto_score_pct,
            r.running_id, r.running_no, r.started_at, r.expires_at, r.running_switches
       FROM test_candidates tc
       LEFT JOIN last_completed lc ON lc.candidate_id = tc.id
       LEFT JOIN running r ON r.candidate_id = tc.id
      ORDER BY lc.final_score_pct DESC NULLS LAST, tc.name`,
    [companyId, testId],
  );
  return result.rows.map(rowOf);
}

/** نص الخيار بمعرّفه من لقطة السؤال، بلغة العرض، وإلا صياغته الأخرى ثم معرّفه. */
function optionText(snapshot: { options?: { id: string; text_ar: string | null; text_en: string | null }[] | null }, optionId: string, locale: "ar" | "en"): string {
  const option = (snapshot.options ?? []).find((item) => item.id === optionId);
  if (!option) return optionId;
  return (locale === "ar" ? option.text_ar : option.text_en) ?? option.text_ar ?? option.text_en ?? optionId;
}

/** إجابة المتقدم والإجابة الصحيحة بصياغة عرض لكل نوع سؤال (US-C12). */
function displayAnswer(
  snapshot: { type: string; options?: { id: string; text_ar: string | null; text_en: string | null }[] | null },
  answer: unknown,
  locale: "ar" | "en",
): string {
  const none = locale === "ar" ? "بلا إجابة" : "No answer";
  if (answer === null || answer === undefined || answer === "") return none;
  if (snapshot.type === "true_false") return locale === "ar" ? (answer === true ? "صواب" : "خطأ") : answer === true ? "True" : "False";
  if (snapshot.type === "short_essay") return String(answer);
  return optionText(snapshot, String(answer), locale);
}

/** تقرير المتقدم التفصيلي (US-C12): سؤالًا بسؤال، مع الإشارات والسيرة وملاحظات الفريق في صفحة واحدة. */
export async function attemptReport(pool: Pool, companyId: string, attemptId: string): Promise<CandidateReport> {
  const head = (
    await pool.query(
      `SELECT a.id, a.attempt_no, a.status, a.closed_via, a.started_at, a.submitted_at, a.final_score_pct, a.is_passed,
              a.tab_switch_count, a.tab_switch_times, a.other_signals, a.question_order, ${autoScoreOf("a")} AS auto_score_pct,
              t.id AS test_id, t.title_ar, t.title_en, t.pass_threshold_pct,
              cd.id AS candidate_id, cd.name AS candidate_name, cd.email AS candidate_email, cd.current_stage,
              f.id AS cv_id, f.original_filename, f.byte_size, f.mime
         FROM attempts a
         JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
         JOIN candidates cd ON cd.company_id = a.company_id AND cd.id = a.candidate_id
         LEFT JOIN files f ON f.company_id = cd.company_id AND f.id = cd.cv_file_id AND f.deleted_at IS NULL
        WHERE a.company_id = $1 AND a.id = $2`,
      [companyId, attemptId],
    )
  ).rows[0];
  if (!head) throw new DomainError(ERROR_CODES.NOT_FOUND);

  const questions = (await pool.query("SELECT id, position, points, snapshot FROM test_questions WHERE company_id = $1 AND id = ANY($2::uuid[])", [
    companyId,
    head.question_order,
  ])).rows;
  const byId = new Map(questions.map((question) => [question.id, question]));
  const answers = new Map(
    (await pool.query(
      `SELECT aa.test_question_id, aa.answer, aa.is_correct, aa.points_earned, aa.needs_manual_review, aa.reviewed_at,
              su.name AS reviewed_by_name
         FROM attempt_answers aa
         LEFT JOIN staff_users su ON su.company_id = aa.company_id AND su.id = aa.reviewed_by
        WHERE aa.company_id = $1 AND aa.attempt_id = $2`,
      [companyId, attemptId],
    )).rows.map((answer) => [answer.test_question_id, answer]),
  );
  const timeline = (await pipelineTimeline(pool, companyId, head.candidate_id)) ?? [];

  const graded = head.status === "graded";
  const reportQuestions: ReportQuestion[] = (head.question_order as string[])
    .flatMap((questionId) => (byId.has(questionId) ? [questionId] : []))
    .map((questionId, index) => {
      const question = byId.get(questionId)!;
      const snapshot = question.snapshot as { type: string; options?: { id: string; text_ar: string | null; text_en: string | null }[] | null; correct_answer?: unknown };
      const answer = answers.get(questionId);
      // الإجابة الصحيحة للموضوعي بلغتيه؛ لا صحيحة للمقالي (تصححه عين بشرية — القاعدة 6)
      const correctDisplay = (locale: "ar" | "en"): string | null => {
        if (snapshot.type === "short_essay") return null;
        if (snapshot.type === "true_false") {
          return snapshot.correct_answer === true
            ? locale === "ar" ? "صواب" : "True"
            : locale === "ar" ? "خطأ" : "False";
        }
        return optionText(snapshot, String(snapshot.correct_answer), locale);
      };
      return {
        id: questionId,
        position: index + 1,
        type: snapshot.type as ReportQuestion["type"],
        title_ar: (snapshot as { title_ar?: string | null }).title_ar ?? null,
        title_en: (snapshot as { title_en?: string | null }).title_en ?? null,
        points: Number(question.points),
        answer_ar: displayAnswer(snapshot, answer?.answer, "ar"),
        answer_en: displayAnswer(snapshot, answer?.answer, "en"),
        correct_ar: correctDisplay("ar"),
        correct_en: correctDisplay("en"),
        is_correct: answer ? (answer.is_correct === null ? null : answer.is_correct === true) : null,
        needs_manual_review: answer?.needs_manual_review === true,
        points_earned: Number(answer?.points_earned ?? 0),
        reviewed_by_name: answer?.reviewed_by_name ?? null,
        reviewed_at: iso(answer?.reviewed_at),
      };
    });

  return {
    test: { id: head.test_id, title_ar: head.title_ar, title_en: head.title_en, pass_threshold_pct: Number(head.pass_threshold_pct) },
    candidate: {
      id: head.candidate_id,
      name: head.candidate_name,
      email: head.candidate_email,
      stage: head.current_stage,
      cv: head.cv_id
        ? { id: String(head.cv_id), filename: head.original_filename ?? "cv", byte_size: Number(head.byte_size), mime: head.mime }
        : null,
    },
    attempt: {
      id: head.id,
      attempt_no: head.attempt_no,
      status: head.status,
      closed_via: head.closed_via ?? null,
      started_at: new Date(head.started_at).toISOString(),
      submitted_at: iso(head.submitted_at),
      score_pct: graded ? num(head.final_score_pct) : null,
      auto_score_pct: Number(head.auto_score_pct ?? 0),
      passed: graded ? head.is_passed === true : null,
      final: graded,
      tab_switch_count: head.tab_switch_count ?? 0,
      tab_switch_times: (head.tab_switch_times ?? []).map((at: unknown) => new Date(at as string).toISOString()),
      other_signals: head.other_signals ?? [],
    },
    questions: reportQuestions,
    timeline,
  };
}

/** السجل الزمني لنقلات متقدم — أحدثها أولًا (US-C15). */
export async function pipelineTimeline(pool: Pool, companyId: string, candidateId: string): Promise<PipelineEventView[]> {
  return (
    await pool.query(
      `SELECT pe.id, pe.from_stage, pe.to_stage, pe.note, su.name AS by_name, pe.created_at AS at
         FROM pipeline_events pe
         JOIN staff_users su ON su.company_id = pe.company_id AND su.id = pe.created_by
        WHERE pe.company_id = $1 AND pe.candidate_id = $2
        ORDER BY pe.created_at DESC, pe.id`,
      [companyId, candidateId],
    )
  ).rows.map((row) => ({
    id: String(row.id),
    from_stage: row.from_stage ?? null,
    to_stage: row.to_stage,
    note: row.note ?? null,
    by_name: row.by_name,
    at: new Date(row.at).toISOString(),
  }));
}

/** طابور المراجعة المقالية (US-C13): المعلَّق أقدمه أولًا من المحاولات المغلقة. */
export async function reviewQueue(pool: Pool, companyId: string): Promise<ReviewQueueItem[]> {
  return (
    await pool.query(
      `SELECT aa.id AS answer_id, aa.attempt_id, t.id AS test_id, t.title_ar, t.title_en,
              cd.id AS candidate_id, cd.name AS candidate_name,
              tq.id AS question_id, tq.snapshot->>'title_ar' AS question_title_ar, tq.snapshot->>'title_en' AS question_title_en,
              aa.answer #>> '{}' AS essay_text, tq.points, a.submitted_at
         FROM attempt_answers aa
         JOIN attempts a ON a.company_id = aa.company_id AND a.id = aa.attempt_id
         JOIN test_questions tq ON tq.company_id = aa.company_id AND tq.id = aa.test_question_id
         JOIN tests t ON t.company_id = a.company_id AND t.id = a.test_id
         JOIN candidates cd ON cd.company_id = a.company_id AND cd.id = a.candidate_id
        WHERE aa.company_id = $1 AND aa.needs_manual_review AND aa.reviewed_at IS NULL
          AND a.status <> 'in_progress'
        ORDER BY a.submitted_at ASC NULLS LAST, aa.created_at ASC`,
      [companyId],
    )
  ).rows.map((row) => ({
    answer_id: String(row.answer_id),
    attempt_id: String(row.attempt_id),
    test_id: String(row.test_id),
    test_title_ar: row.title_ar ?? null,
    test_title_en: row.title_en ?? null,
    candidate_id: String(row.candidate_id),
    candidate_name: row.candidate_name,
    question_id: String(row.question_id),
    question_title_ar: row.question_title_ar ?? null,
    question_title_en: row.question_title_en ?? null,
    essay_text: String(row.essay_text ?? ""),
    points: Number(row.points),
    submitted_at: iso(row.submitted_at),
  }));
}

/**
 * تصحيح إجابة مقالية (US-C13 والقاعدة 6): الدرجة كاملة أو جزءًا من درجة السؤال؛ وبعد آخر مقالي
 * معلَّق تتحول درجة المحاولة إلى نهائية ويُحدَّث قرار النجاح عند عتبة الاختبار، ويسجل المصحح في التدقيق.
 */
export async function gradeReview(
  pool: Pool,
  input: { companyId: string; reviewerId: string; answerId: string; pointsEarned: number },
): Promise<ReviewGradeResponse> {
  return inTransaction(pool, async (client) => {
    const row = (
      await client.query(
        `SELECT aa.id AS answer_id, aa.attempt_id, tq.points
           FROM attempt_answers aa
           JOIN test_questions tq ON tq.company_id = aa.company_id AND tq.id = aa.test_question_id
           JOIN attempts a ON a.company_id = aa.company_id AND a.id = aa.attempt_id
          WHERE aa.company_id = $1 AND aa.id = $2 AND aa.needs_manual_review AND aa.reviewed_at IS NULL
            AND a.status <> 'in_progress'
          FOR UPDATE OF aa, a`,
        [input.companyId, input.answerId],
      )
    ).rows[0];
    if (!row) {
      const known = (
        await client.query(
          `SELECT 1 FROM attempt_answers aa JOIN attempts a ON a.company_id = aa.company_id AND a.id = aa.attempt_id
            WHERE aa.company_id = $1 AND aa.id = $2`,
          [input.companyId, input.answerId],
        )
      ).rows[0];
      throw new DomainError(known ? ERROR_CODES.ALREADY_REVIEWED : ERROR_CODES.NOT_FOUND);
    }
    const points = Number(row.points);
    const earned = input.pointsEarned;
    if (!Number.isFinite(earned) || earned < 0 || earned > points || Math.round(earned * 100) / 100 !== earned) {
      throw fieldError([
        {
          field: "points_earned",
          message_ar: `الدرجة بين 0 و${points} بمنزلتين عشريتين على الأكثر.`,
          message_en: `The grade is between 0 and ${points}, with at most two decimals.`,
        },
      ]);
    }
    await client.query(
      `UPDATE attempt_answers SET points_earned = $3, reviewed_at = now(), reviewed_by = $4, updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.answerId, earned, input.reviewerId],
    );
    const state = (
      await client.query(
        `SELECT (SELECT count(*)::int FROM attempt_answers x
                  WHERE x.company_id = a.company_id AND x.attempt_id = a.id AND x.needs_manual_review AND x.reviewed_at IS NULL) AS pending,
                ${autoScoreOf("a")} AS auto_score_pct,
                (SELECT t.pass_threshold_pct FROM tests t WHERE t.company_id = a.company_id AND t.id = a.test_id) AS threshold
           FROM attempts a WHERE a.company_id = $1 AND a.id = $2
           FOR UPDATE`,
        [input.companyId, row.attempt_id],
      )
    ).rows[0];
    const score = Number(state.auto_score_pct ?? 0);
    let final = false;
    let passed: boolean | null = null;
    if (state.pending === 0) {
      final = true;
      passed = score >= Number(state.threshold);
      await client.query(
        `UPDATE attempts SET status = 'graded', final_score_pct = $3, is_passed = $4, updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, row.attempt_id, score, passed],
      );
    }
    await audit(client, {
      companyId: input.companyId,
      actorType: "staff",
      actorId: input.reviewerId,
      action: "answer.review",
      entity: "attempt_answer",
      entityId: input.answerId,
      meta: { attempt_id: row.attempt_id, points_earned: earned },
    });
    return { answer_id: input.answerId, attempt_id: String(row.attempt_id), score_pct: final ? score : null, auto_score_pct: score, passed: final ? passed : null, final };
  });
}

/** كتم إشعارات اختبار بعينه للعضو الحالي (US-C11): المكتوم لا يصله بريد التسليم. */
/** (المرحلة 4-د) تعديل درجة مقالي بعد حفظها: بسطر تدقيق مستقل (answer.review-edit
 * يحمل القديمة والجديدة)، وبإعادة حساب درجة المحاولة ونجاحها كما في المراجعة
 * الأولى بالضبط — المراجعة الواحدة منزهة للمراجعين، والتعديل مسار مالك منفصل. */
export async function editReviewGrade(
  pool: Pool,
  input: { companyId: string; reviewerId: string; answerId: string; pointsEarned: number },
): Promise<ReviewGradeResponse> {
  return inTransaction(pool, async (client) => {
    const row = (
      await client.query(
        `SELECT aa.id AS answer_id, aa.attempt_id, aa.points_earned AS old_points, tq.points
           FROM attempt_answers aa
           JOIN test_questions tq ON tq.company_id = aa.company_id AND tq.id = aa.test_question_id
           JOIN attempts a ON a.company_id = aa.company_id AND a.id = aa.attempt_id
          WHERE aa.company_id = $1 AND aa.id = $2 AND aa.reviewed_at IS NOT NULL
          FOR UPDATE OF aa, a`,
        [input.companyId, input.answerId],
      )
    ).rows[0];
    if (!row) throw new DomainError(ERROR_CODES.NOT_FOUND);
    const points = Number(row.points);
    const earned = input.pointsEarned;
    if (!Number.isFinite(earned) || earned < 0 || earned > points || Math.round(earned * 100) / 100 !== earned) {
      throw fieldError([
        {
          field: "points_earned",
          message_ar: `الدرجة بين 0 و${points} بمنزلتين عشريتين على الأكثر.`,
          message_en: `The grade is between 0 and ${points}, with at most two decimals.`,
        },
      ]);
    }
    await client.query(
      `UPDATE attempt_answers SET points_earned = $3, reviewed_at = now(), reviewed_by = $4, updated_at = now()
        WHERE company_id = $1 AND id = $2`,
      [input.companyId, input.answerId, earned, input.reviewerId],
    );
    const state = (
      await client.query(
        `SELECT (SELECT count(*)::int FROM attempt_answers x
                  WHERE x.company_id = a.company_id AND x.attempt_id = a.id AND x.needs_manual_review AND x.reviewed_at IS NULL) AS pending,
                ${autoScoreOf("a")} AS auto_score_pct,
                (SELECT t.pass_threshold_pct FROM tests t WHERE t.company_id = a.company_id AND t.id = a.test_id) AS threshold
           FROM attempts a WHERE a.company_id = $1 AND a.id = $2
           FOR UPDATE`,
        [input.companyId, row.attempt_id],
      )
    ).rows[0];
    const score = Number(state.auto_score_pct ?? 0);
    let final = false;
    let passed: boolean | null = null;
    if (state.pending === 0) {
      final = true;
      passed = score >= Number(state.threshold);
      await client.query(
        `UPDATE attempts SET status = 'graded', final_score_pct = $3, is_passed = $4, updated_at = now()
          WHERE company_id = $1 AND id = $2`,
        [input.companyId, row.attempt_id, score, passed],
      );
    }
    await audit(client, {
      companyId: input.companyId,
      actorType: "staff",
      actorId: input.reviewerId,
      action: "answer.review-edit",
      entity: "attempt_answer",
      entityId: input.answerId,
      meta: { attempt_id: row.attempt_id, points_earned: earned, previous_points_earned: Number(row.old_points) },
    });
    return { answer_id: input.answerId, attempt_id: String(row.attempt_id), score_pct: final ? score : null, auto_score_pct: score, passed, final };
  });
}

export async function setNotificationMute(
  pool: Pool,
  input: { companyId: string; userId: string; testId: string; muted: boolean },
): Promise<NotificationMuteResponse> {
  const test = (await pool.query("SELECT 1 FROM tests WHERE company_id = $1 AND id = $2", [input.companyId, input.testId])).rows[0];
  if (!test) throw new DomainError(ERROR_CODES.NOT_FOUND);
  if (input.muted) {
    await pool.query(
      `INSERT INTO test_notification_mutes (company_id, test_id, user_id) VALUES ($1, $2, $3)
        ON CONFLICT (test_id, user_id) DO NOTHING`,
      [input.companyId, input.testId, input.userId],
    );
  } else {
    await pool.query("DELETE FROM test_notification_mutes WHERE company_id = $1 AND test_id = $2 AND user_id = $3", [
      input.companyId,
      input.testId,
      input.userId,
    ]);
  }
  return { test_id: input.testId, muted: input.muted };
}
