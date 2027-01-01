import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BANK_QUESTIONS } from "@qiyas/bank";
import type { ApiErrorBody, CandidateProfile, CandidateReport, ComparisonRow, CvUrlResponse, DeletedResponse, FieldErrorsDetails, PipelineStage, ReviewGradeResponse, ReviewQueueItem, StageChangeResponse } from "@qiyas/contracts";
import { signFileLink } from "@qiyas/core";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deriveSignedLinkSecret } from "../../app/config.js";
import { createApp } from "../../app/createApp.js";
import { renderEmail } from "../../shared/email-templates.js";
import { setupCompany, type TestCompany } from "../../testing/company.js";
import { createTest, patchTest, publishTest, saveQuestions } from "../../testing/m2.js";
import { expectError, mailCount } from "../../testing/m3.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * النتائج وخط القرار على قاعدة حقيقية (المعلم الخامس — US-C11 إلى US-C16، والقواعد 2 و6 و7):
 * «المقالي يظهر في الطابور وتتحول الدرجة بعد التصحيح»، «ملف CSV …»، «رابط السيرة المنتهي لا يعمل»،
 * «إشعار التسليم يصل خلال دقيقة لكل عضو غير مكتوم»، وقرارات المرحلة بملاحظاتها وسجلها الزمني.
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();
const storageDir = `${tmpdir()}/qiyas-results-storage-${stamp}`;

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;

/** بنية السؤال كما يحتاجها التصحيح: خياره الصحيح أو صواب/خطأ أو مقال. */
interface Answerable {
  id: string;
  type: string;
  correct: unknown;
  options: { id: string }[];
}

describe.skipIf(!url)("النتائج وخط القرار: المقارنة والتقرير والطابور والتصحيح والمراحل والسيرة (US-C11 إلى C16)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;
  let mixedTestId = "";
  let linkToken = "";

  const pool = () => app.pgPool!;
  const owner = () => company.ownerJar.header();
  const hr = () => company.hrJar.header();
  const otherHeaders = () => other.ownerJar.header();

  const start = async (email: string, name = "", token = linkToken) => {
    const req = await app.inject({ method: "POST", url: `/api/apply/${token}/confirm-code`, payload: { candidate_email: email } });
    const row = (await app.pgPool!.query("SELECT payload->>'code' AS code FROM email_log WHERE to_email = $1 AND template = 'confirm-code' ORDER BY created_at DESC LIMIT 1", [email])).rows[0];
    const ver = await app.inject({ method: "POST", url: `/api/apply/${token}/verify-code`, payload: { candidate_email: email, code: row?.code } });
    const ticket = (ver.json() as { ticket: string }).ticket;
    return app.inject({ method: "POST", url: "/api/attempts/start", payload: { public_link_token: token, candidate_email: email, candidate_name: name || null, consent: true, locale: "ar", confirm_ticket: ticket } });
  };
  const stateOf = async (token: string) => (await app.inject({ method: "GET", url: `/api/attempts/${token}` })).json();
  const save = (token: string, questionId: string, body: Record<string, unknown>) =>
    app.inject({ method: "PUT", url: `/api/attempts/${token}/answers/${questionId}`, payload: body });
  const submit = (token: string) => app.inject({ method: "POST", url: `/api/attempts/${token}/submit`, payload: {} });
  const event = (token: string, type: string) => app.inject({ method: "POST", url: `/api/attempts/${token}/events`, payload: { type } });
  const comparison = (testId: string, headers = owner()) => app.inject({ method: "GET", url: `/api/tests/${testId}/attempts`, headers });
  const report = (attemptId: string, headers = owner()) => app.inject({ method: "GET", url: `/api/attempts/${attemptId}/report`, headers });
  const queue = (headers = owner()) => app.inject({ method: "GET", url: "/api/reviews/queue", headers });
  const grade = (answerId: string, points: number, headers = owner()) =>
    app.inject({ method: "PATCH", url: `/api/answers/${answerId}/review`, headers, payload: { points_earned: points } });
  const stage = (candidateId: string, toStage: PipelineStage, note: string | null, headers = owner()) =>
    app.inject({ method: "PATCH", url: `/api/candidates/${candidateId}/stage`, headers, payload: { to_stage: toStage, note } });
  const profile = (candidateId: string, headers = owner()) => app.inject({ method: "GET", url: `/api/candidates/${candidateId}`, headers });

  const answerablesOf = async (testId: string): Promise<Answerable[]> =>
    (
      await pool().query("SELECT id, snapshot FROM test_questions WHERE company_id = $1 AND test_id = $2 ORDER BY position", [company.companyId, testId])
    ).rows.map((row) => ({ id: row.id, type: row.snapshot.type, correct: row.snapshot.correct_answer, options: row.snapshot.options ?? [] }));

  /** يحفظ إجابات الأسئلة الموضوعية (الصحيحة منها أو الخاطئة عمدًا) والمقال بنصه. */
  const answerObjective = async (token: string, items: Answerable[], wrongIds: Set<string> = new Set(), essayText = "خطوات الحل ثم مثال عملي من عملي السابق.") => {
    for (const item of items) {
      if (item.type === "short_essay") {
        const res = await save(token, item.id, { answer_text: essayText });
        expect(res.statusCode, res.body).toBe(200);
        continue;
      }
      const body = item.type === "true_false" ? { answer: wrongIds.has(item.id) ? item.correct !== true : item.correct === true } : { answer: wrongIds.has(item.id) ? (item.options.findIndex((option) => option.id === item.correct) + 2 - 1) % item.options.length + 1 : item.options.findIndex((option) => option.id === item.correct) + 1 };
      const res = await save(token, item.id, body);
      expect(res.statusCode, res.body).toBe(200);
    }
  };
  const candidateIdOf = async (email: string) =>
    (await pool().query("SELECT id FROM candidates WHERE company_id = $1 AND lower(email) = $2", [company.companyId, email])).rows[0]?.id as string;
  const attemptIdOf = async (email: string, testId: string, attemptNo: number) =>
    (
      await pool().query(
        `SELECT a.id FROM attempts a JOIN candidates c ON c.company_id = a.company_id AND c.id = a.candidate_id
          WHERE a.company_id = $1 AND a.test_id = $2 AND lower(c.email) = $3 AND a.attempt_no = $4`,
        [company.companyId, testId, email, attemptNo],
      )
    ).rows[0]?.id as string;
  const essayAnswerIdOf = async (attemptId: string) =>
    (
      await pool().query(
        `SELECT aa.id FROM attempt_answers aa JOIN test_questions tq ON tq.company_id = aa.company_id AND tq.id = aa.test_question_id
          WHERE aa.company_id = $1 AND aa.attempt_id = $2 AND tq.snapshot->>'type' = 'short_essay'`,
        [company.companyId, attemptId],
      )
    ).rows[0]?.id as string;
  const notifications = () => mailCount(pool(), company.companyId, "attempt-submitted");
  const auditActions = async (entity: string, entityId: string) =>
    (await pool().query("SELECT action FROM audit_log WHERE company_id = $1 AND entity = $2 AND entity_id = $3 ORDER BY created_at", [company.companyId, entity, entityId])).rows.map(
      (row) => row.action as string,
    );

  /** متقدم يبدأ (محاولة جديدة أو استكمال جارية) ويجيب ويسلّم — والخطأ عمدًا في wrongIds. */
  const fullJourney = async (email: string, wrongIds: Set<string> = new Set()) => {
    const started = await start(email);
    expect([200, 201], started.body).toContain(started.statusCode);
    const token = started.json().attempt_token as string;
    await answerObjective(token, await answerablesOf(mixedTestId), wrongIds);
    return { token, reply: await submit(token) };
  };

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "res");
    other = await setupCompany(app, stamp, "res-other");

    // اختبار مختلط: سؤالان موضوعيان ومقال، وسقف محاولتين — لاختبار «آخر محاولة مكتملة» (القاعدة 2)
    const draft = await createTest(app, owner(), { job_role: "مهندس واجهات", job_role_en: "Frontend Engineer", title_ar: "اختبار مختلط للنتائج", title_en: "Mixed assessment" });
    const objective = BANK_QUESTIONS.filter((question) => question.shape.type === "multiple_choice" || question.shape.type === "true_false").slice(0, 2);
    const essay = BANK_QUESTIONS.find((question) => question.shape.type === "short_essay")!;
    await saveQuestions(app, owner(), draft.id, [...objective, essay].map((question) => ({ bank_question_id: question.id })));
    await patchTest(app, owner(), draft.id, { attempts_allowed: 2, pass_threshold_pct: 60, duration_min: 20 });
    const published = await publishTest(app, owner(), draft.id);
    mixedTestId = published.id;
    const link = await app.inject({ method: "POST", url: `/api/tests/${mixedTestId}/links`, headers: owner(), payload: { max_uses: 50, expires_at: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(link.statusCode, link.body).toBe(201);
    linkToken = String(link.json().url).split("/").pop() as string;
  });

  afterAll(async () => {
    await app?.close();
  });

  it("جدول المقارنة أثناء الرحلة (US-C11 وUS-C14): المدعو الذي لم يبدأ صف بلا محاولة، والجارية بمحاولتها ووقتها، ووقت الخادم في الترويسة", async () => {
    // دعوة بلا بدء: صف «لم يبدأ»
    const invited = await app.inject({ method: "POST", url: `/api/tests/${mixedTestId}/invitations`, headers: owner(), payload: { emails: ["a-quiet@example.com"], locale: "ar" } });
    expect(invited.statusCode, invited.body).toBe(201);
    // سيّد: يجيب صحيحًا ويسلّم (المعلق مقاله)؛ وباسمر: محاولة أولى ناقصة ثم ثانية جارية
    const c = await fullJourney("c-result@example.com");
    expect(c.reply.statusCode, c.reply.body).toBe(200);
    expect((c.reply.json() as Record<string, unknown>).status).toBe("pending_review");
    const b1 = await fullJourney("b-result@example.com", new Set([(await answerablesOf(mixedTestId))[0].id]));
    expect((b1.reply.json() as Record<string, unknown>).status).toBe("pending_review");
    const b2Start = await start("b-result@example.com");
    expect(b2Start.statusCode, b2Start.body).toBe(201);
    const b2Token = b2Start.json().attempt_token as string;
    await event(b2Token, "fullscreen_exit");
    await event(b2Token, "tab_switch");

    const res = await comparison(mixedTestId);
    expect(res.statusCode, res.body).toBe(200);
    expect(Date.parse(String(res.headers["x-server-time"]))).toBeGreaterThan(Date.now() - 60_000);
    const rows = res.json() as ComparisonRow[];
    expect(rows).toHaveLength(3);
    const rowOf = (email: string) => rows.find((row) => row.candidate.email === email)!;
    // المدعو الذي لم يبدأ
    expect(rowOf("a-quiet@example.com").attempt.id).toBeNull();
    expect(rowOf("a-quiet@example.com").in_progress).toBeNull();
    expect(rowOf("a-quiet@example.com").stage).toBe("new");
    // سيّد: مبدئية 2 من 3 (البند 8)، لا نهائية بعد
    expect(rowOf("c-result@example.com").attempt.final).toBe(false);
    expect(rowOf("c-result@example.com").attempt.score_pct).toBeNull();
    expect(rowOf("c-result@example.com").attempt.auto_score_pct).toBeCloseTo(66.67, 1);
    // باسمر: محاولته الجارية ظاهرة بوقت انتهائها (لوحة المتابعة)
    const running = rowOf("b-result@example.com").in_progress!;
    expect(running.attempt_no).toBe(2);
    expect(Date.parse(running.expires_at)).toBeGreaterThan(Date.now());
    expect(rowOf("b-result@example.com").attempt.auto_score_pct).toBeCloseTo(33.33, 1);
  });

  it("إشعار التسليم (US-C11): بريد في الطابور لكل عضو نشط، والكتم يحجب صاحبه وحده، والرسالة تحمل الرابط", async () => {
    expect(await notifications()).toBe(4); // تسليم سيّد ومحاولة باسمر الأولى × عضوين
    const muted = await app.inject({ method: "PATCH", url: `/api/tests/${mixedTestId}/notification-mute`, headers: hr(), payload: { muted: true } });
    expect(muted.statusCode, muted.body).toBe(200);
    expect(muted.json()).toEqual({ test_id: mixedTestId, muted: true });

    // محاولة باسمر الثانية كاملة: التصحيح سيصحها لاحقًا، والإشعار للمالك وحده (مسؤول الموارد مكتوم)
    const b2 = await fullJourney("b-result@example.com");
    expect(b2.reply.statusCode, b2.reply.body).toBe(200);
    expect(await notifications()).toBe(5);

    const mail = (
      await pool().query("SELECT to_email, payload FROM email_log WHERE company_id = $1 AND template = 'attempt-submitted' ORDER BY created_at DESC LIMIT 1", [company.companyId])
    ).rows[0];
    expect(mail.to_email).toBe(company.ownerEmail);
    const rendered = renderEmail("attempt-submitted", mail.payload);
    expect(rendered.subject).toContain("اختبار مختلط للنتائج");
    expect(rendered.body).toContain("الدرجة مبدئية حتى تكتمل مراجعة الإجابات المقالية.");
    expect(String(mail.payload.link)).toContain("http://test.local/#/tests/");

    const unmuted = await app.inject({ method: "PATCH", url: `/api/tests/${mixedTestId}/notification-mute`, headers: hr(), payload: { muted: false } });
    expect(unmuted.statusCode, unmuted.body).toBe(200);
    // إشعار من شركة أخرى لا يظهر في طابور هذه الشركة (العزل)
    expect(await mailCount(pool(), other.companyId, "attempt-submitted")).toBe(0);
  });

  it("طابور المراجعة والدرجة من مبدئية إلى نهائية (US-C13 والقاعدة 6 والبند 8): الأقدم أولًا، والجزئية تبقيها مبدئية، وبعد آخر مقالي نهائية وقرار", async () => {
    const q1 = await queue();
    expect(q1.statusCode, q1.body).toBe(200);
    const items = q1.json() as ReviewQueueItem[];
    expect(items).toHaveLength(3);
    // الأقدم تسليمًا أولًا: سيّد ثم محاولتا باسمر (البند 8)
    expect(items.map((item) => item.candidate_name)).toEqual(["c-result", "b-result", "b-result"]);
    expect(items[0].essay_text.length).toBeGreaterThan(0);
    expect(items[0].points).toBe(1);

    const b2Attempt = await attemptIdOf("b-result@example.com", mixedTestId, 2);
    const cAttempt = await attemptIdOf("c-result@example.com", mixedTestId, 1);
    const b1Attempt = await attemptIdOf("b-result@example.com", mixedTestId, 1);

    // خارج المدى: درجة أعلى من درجة السؤال 400 برسالة الحقل
    const tooHigh = await grade(await essayAnswerIdOf(b2Attempt), 2);
    expectError(tooHigh, 400, "VALIDATION");
    expect(((JSON.parse(tooHigh.body) as ApiErrorBody).error.details as FieldErrorsDetails).field_errors[0].field).toBe("points_earned");

    // تصحيح كامل لمحاولة باسمر الثانية: النهائية 100% والنجاح عند عتبة 60
    const graded = await grade(await essayAnswerIdOf(b2Attempt), 1);
    expect(graded.statusCode, graded.body).toBe(200);
    const gradedBody = graded.json() as ReviewGradeResponse;
    expect(gradedBody).toMatchObject({ final: true, score_pct: 100, passed: true, attempt_id: b2Attempt });

    // سيّد كذلك: 100% (سؤالان صحيحان + مقال كامل)
    const cGraded = await grade(await essayAnswerIdOf(cAttempt), 1);
    expect((cGraded.json() as ReviewGradeResponse).score_pct).toBe(100);

    // محاولة باسمر الأولى: تصحيح جزئي نصف درجة المقال → النهائية 50% وراسب
    const b1Graded = await grade(await essayAnswerIdOf(b1Attempt), 0.5);
    const b1Body = b1Graded.json() as ReviewGradeResponse;
    expect(b1Body.final).toBe(true);
    expect(b1Body.score_pct).toBeCloseTo(50, 1);
    expect(b1Body.passed).toBe(false);

    // القاعدة كاملة في القاعدة: الحالة graded والدرجة والقرار محفوظان على المحاولة
    const row = (await pool().query("SELECT status, final_score_pct, is_passed FROM attempts WHERE id = $1", [b1Attempt])).rows[0];
    expect(row.status).toBe("graded");
    expect(Number(row.final_score_pct)).toBeCloseTo(50, 1);
    expect(row.is_passed).toBe(false);

    // الطابور فرغ، وإعادة التصحيح مرفوضة، والمجهول 404
    expect(((await queue()).json() as ReviewQueueItem[]).length).toBe(0);
    expectError(await grade(await essayAnswerIdOf(b2Attempt), 1), 409, "ALREADY_REVIEWED");
    expectError(await grade("6f0a2f1e-1111-4222-8333-444455556666", 1), 404, "NOT_FOUND");
  });

  it("(المرحلة 4-د) تعديل درجة مقالي بعد حفظها: للمالك فقط، بسطر تدقيق مستقل، وبإعادة حساب الدرجة والنجاح", async () => {
    // باسمر الأولى رُوجعت بنصف درجة (50%) — التعديل يرفع المقال إلى كامل
    const b1Attempt = await attemptIdOf("b-result@example.com", mixedTestId, 1);
    const answerId = await essayAnswerIdOf(b1Attempt);
    // hr ممنوع من التعديل (مالك فقط)
    expectError(await app.inject({ method: "PATCH", url: `/api/answers/${answerId}/review-edit`, headers: hr(), payload: { points_earned: 1 } }), 403, "FORBIDDEN");
    // التعديل من نصف إلى كامل: موضوعي 1 + مقال 1 = 2/3 ≈ 66.67 (كان 50) والنجاح ينعكس (عتبة 60)
    const edited = await app.inject({ method: "PATCH", url: `/api/answers/${answerId}/review-edit`, headers: owner(), payload: { points_earned: 1 } });
    expect(edited.statusCode, edited.body).toBe(200);
    const editedBody = edited.json() as ReviewGradeResponse;
    expect(editedBody.final).toBe(true);
    expect(editedBody.score_pct).toBeCloseTo(66.67, 1);
    expect(editedBody.passed).toBe(true);
    // القاعدة تعكس الإعادة الحسابية
    const row = (await pool().query("SELECT status, final_score_pct, is_passed FROM attempts WHERE id = $1", [b1Attempt])).rows[0];
    expect(row.status).toBe("graded");
    expect(Number(row.final_score_pct)).toBeCloseTo(66.67, 1);
    expect(row.is_passed).toBe(true);
    // سطر تدقيق مستقل يحمل القديمة والجديدة
    const auditRow = (await pool().query(
      "SELECT meta FROM audit_log WHERE action = 'answer.review-edit' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1",
      [answerId],
    )).rows[0];
    expect(auditRow.meta.points_earned).toBe(1);
    expect(auditRow.meta.previous_points_earned).toBe(0.5);
    // خارج المدى: 400 كالمراجعة الأصلية
    expectError(await app.inject({ method: "PATCH", url: `/api/answers/${answerId}/review-edit`, headers: owner(), payload: { points_earned: 2 } }), 400, "VALIDATION");
    // مجهول: 404
    expectError(await app.inject({ method: "PATCH", url: `/api/answers/6f0a2f1e-1111-4222-8333-444455556666/review-edit`, headers: owner(), payload: { points_earned: 1 } }), 404, "NOT_FOUND");
  });


  it("جدول المقارنة بعد التصحيح (US-C14 والقاعدة 2): آخر محاولة مكتملة هي المعروضة بدرجتها النهائية", async () => {
    const rows = (await (await comparison(mixedTestId)).json()) as ComparisonRow[];
    const b = rows.find((row) => row.candidate.email === "b-result@example.com")!;
    // محاولة باسمر الثانية (100%) لا الأولى (50%)
    expect(b.attempt.score_pct).toBe(100);
    expect(b.attempt.final).toBe(true);
    expect(b.attempt.attempt_no).toBe(2);
    expect(b.attempt.passed).toBe(true);
    const c = rows.find((row) => row.candidate.email === "c-result@example.com")!;
    expect(c.attempt.score_pct).toBe(100);
  });

  it("تقرير المتقدم (US-C12): سؤالًا بسؤال مع الصحيحة وإشارات الجلسة بأوقاتها والمصحح باسمه", async () => {
    const attemptId = await attemptIdOf("b-result@example.com", mixedTestId, 2);
    const res = await report(attemptId);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as CandidateReport;
    expect(body.test.pass_threshold_pct).toBe(60);
    expect(body.attempt).toMatchObject({ attempt_no: 2, status: "graded", closed_via: "candidate", score_pct: 100, passed: true, final: true, tab_switch_count: 1 });
    expect(body.attempt.tab_switch_times).toHaveLength(1);
    expect(new Date(body.attempt.tab_switch_times[0]).getTime()).toBeGreaterThan(Date.now() - 600_000);
    expect(body.attempt.other_signals).toEqual([expect.objectContaining({ type: "fullscreen_exit" })]);
    expect(body.timeline).toEqual([]); // لم تُنقله مرحلة بعد
    expect(body.candidate.cv).toBeNull();

    const objective = body.questions.filter((question) => question.type !== "short_essay");
    expect(objective).toHaveLength(2);
    for (const question of objective) {
      expect(question.is_correct).toBe(true);
      expect(question.correct_ar!.length).toBeGreaterThan(0);
      expect(question.correct_en!.length).toBeGreaterThan(0);
      expect(question.answer_ar).toBe(question.correct_ar);
      expect(question.answer_en).toBe(question.correct_en);
    }
    const essay = body.questions.find((question) => question.type === "short_essay")!;
    expect(essay.correct_ar).toBeNull();
    expect(essay.answer_ar).toContain("خطوات الحل");
    expect(essay.needs_manual_review).toBe(true);
    expect(essay.points_earned).toBe(1);
    expect(essay.reviewed_by_name!.length).toBeGreaterThan(0);
    expect(essay.reviewed_at).not.toBeNull();
  });

  it("خط القرار (US-C15): النقل بالملاحظة والسجل الزمني، والقبول بلا ملاحظة مرفوض، والمرحلة نفسها ليست نقلًا", async () => {
    const candidateId = await candidateIdOf("c-result@example.com");
    const toInterview = await stage(candidateId, "interview", null);
    expect(toInterview.statusCode, toInterview.body).toBe(200);
    expect((toInterview.json() as StageChangeResponse).event.note).toBeNull();

    expectError(await stage(candidateId, "accepted", null), 400, "VALIDATION");
    const noNote = JSON.parse((await stage(candidateId, "accepted", null)).body) as ApiErrorBody;
    expect((noNote.error.details as FieldErrorsDetails).field_errors[0].field).toBe("note");

    const accepted = await stage(candidateId, "accepted", "عرض مقبول بعد المقابلة");
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect((accepted.json() as StageChangeResponse).stage).toBe("accepted");
    expectError(await stage(candidateId, "accepted", "مرة أخرى"), 400, "VALIDATION");
    const rejected = await stage(candidateId, "rejected", "قُبل مرشح آخر");
    expect(rejected.statusCode, rejected.body).toBe(200);

    // السجل الزمني: الأحدث أولًا، والملاحظة عند القبول والرفض، وصاحب النقلة ظاهر
    const profileBody = (await (await profile(candidateId)).json()) as CandidateProfile;
    expect(profileBody.timeline.map((item) => item.to_stage)).toEqual(["rejected", "accepted", "interview"]);
    expect(profileBody.timeline[1].note).toBe("عرض مقبول بعد المقابلة");
    expect(profileBody.timeline[2].note).toBeNull();
    expect(profileBody.timeline[0].by_name.length).toBeGreaterThan(0);

    // المرحلة ظاهرة في جدول المقارنة (US-C15)
    const rows = (await (await comparison(mixedTestId)).json()) as ComparisonRow[];
    expect(rows.find((row) => row.candidate.email === "c-result@example.com")!.stage).toBe("rejected");
  });

  it("السيرة الذاتية (US-C16): رفع واستبدال، ونوع خاطئ مرفوض، ورابط موقّع يعمل حتى ينتهي بعد 15 دقيقة", async () => {
    const candidateId = await candidateIdOf("c-result@example.com");
    const pdf = Buffer.from("%PDF-1.4 سيرة المتقدم");
    const docx = Buffer.from("PK\x03\x04 سيرة المتقدم بصيغة DOCX");

    const wrongType = await app.inject({ method: "POST", url: `/api/candidates/${candidateId}/cv?filename=logo.png`, headers: { ...owner(), "content-type": "image/png" }, payload: pdf });
    expectError(wrongType, 400, "VALIDATION");

    // محتوى لا يطابق الترويسة يُرفض وإن صحّت الصيغة المعلنة: التزوير بالبايتات لا يمر (توقيع الملف الحقيقي)
    const spoofedPdf = await app.inject({ method: "POST", url: `/api/candidates/${candidateId}/cv?filename=evil.pdf`, headers: { ...owner(), "content-type": "application/pdf" }, payload: Buffer.from("<html>ليس PDF</html>") });
    expectError(spoofedPdf, 400, "VALIDATION");
    const spoofedDocx = await app.inject({ method: "POST", url: `/api/candidates/${candidateId}/cv?filename=evil.docx`, headers: { ...owner(), "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, payload: Buffer.from("نص عادي بلا توقيع ZIP") });
    expectError(spoofedDocx, 400, "VALIDATION");

    const first = await app.inject({ method: "POST", url: `/api/candidates/${candidateId}/cv?filename=سيرة-سيّد.pdf`, headers: { ...owner(), "content-type": "application/pdf" }, payload: pdf });
    expect(first.statusCode, first.body).toBe(201);
    const firstCv = (first.json() as { cv: { id: string; filename: string } }).cv;
    expect(firstCv.filename).toBe("سيرة-سيّد.pdf");

    const second = await app.inject({ method: "POST", url: `/api/candidates/${candidateId}/cv?filename=cv.docx`, headers: { ...owner(), "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, payload: docx });
    expect(second.statusCode, second.body).toBe(201);
    // الملف القديم استُبدل: سجله محذوف ناعمًا وبايتاته مُحيت من التخزين
    expect((await pool().query("SELECT deleted_at FROM files WHERE id = $1", [firstCv.id])).rows[0].deleted_at).not.toBeNull();
    expect(existsSync(join(storageDir, "cv", company.companyId, firstCv.id))).toBe(false);

    // رابط موقّع: التحميل بلا جلسة يعمل، والعبث به أو انتهاؤه 410 موحد
    const link = await app.inject({ method: "GET", url: `/api/candidates/${candidateId}/cv-url`, headers: owner() });
    expect(link.statusCode, link.body).toBe(200);
    const { url: downloadUrl, expires_at } = link.json() as CvUrlResponse;
    expect(Date.parse(expires_at)).toBeGreaterThan(Date.now() + 14 * 60_000);
    const downloaded = await app.inject({ method: "GET", url: downloadUrl });
    expect(downloaded.statusCode, downloaded.body.slice(0, 80)).toBe(200);
    expect(downloaded.headers["content-type"]).toContain("wordprocessingml.document");
    expect(downloaded.body).toBe(docx.toString("utf8"));

    expectError(await app.inject({ method: "GET", url: `${downloadUrl}x` }), 410, "LINK_EXPIRED");
    const expired = signFileLink(deriveSignedLinkSecret("test-secret"), (second.json() as { cv: { id: string } }).cv.id, -60_000);
    expectError(await app.inject({ method: "GET", url: `/api/files/${(second.json() as { cv: { id: string } }).cv.id}?exp=${expired.exp}&sig=${expired.sig}` }), 410, "LINK_EXPIRED");
  });

  it("ملف المتقدم (US-C16): بياناته وسيرته وكل محاولاته في صفحة واحدة، ومتقدم آخر بمحاولتيه", async () => {
    const cProfile = (await (await profile(await candidateIdOf("c-result@example.com"))).json()) as CandidateProfile;
    expect(cProfile.candidate.stage).toBe("rejected");
    expect(cProfile.candidate.cv!.filename).toBe("cv.docx");
    expect(cProfile.attempts.map((attempt) => attempt.attempt_no)).toEqual([1]);
    expect(cProfile.attempts[0]).toMatchObject({ status: "graded", score_pct: 100, passed: true, final: true });

    const bProfile = (await (await profile(await candidateIdOf("b-result@example.com"))).json()) as CandidateProfile;
    expect(bProfile.attempts.map((attempt) => attempt.attempt_no)).toEqual([2, 1]);
    // (4-د عدّلت محاولة باسمر الأولى: المقال رُفع من نصف إلى كامل → 66.67)
    expect(bProfile.attempts[1].score_pct).toBeCloseTo(66.67, 1);
  });

  it("العزل: شركة أخرى لا ترى تقريرًا ولا متقدمًا ولا طابورًا ولا مقارنة (البند 2)", async () => {
    const attemptId = await attemptIdOf("b-result@example.com", mixedTestId, 2);
    const candidateId = await candidateIdOf("c-result@example.com");
    expectError(await report(attemptId, otherHeaders()), 404, "NOT_FOUND");
    expectError(await profile(candidateId, otherHeaders()), 404, "NOT_FOUND");
    expectError(await stage(candidateId, "interview", null, otherHeaders()), 404, "NOT_FOUND");
    expectError(await comparison(mixedTestId, otherHeaders()), 404, "NOT_FOUND");
    expect(((await queue(otherHeaders())).json() as ReviewQueueItem[]).length).toBe(0);
  });

  it("اختبار موضوعي (القاعدة 6): تسليمه نهائي فورًا، والإشعار بعد إلغاء الكتم يعود للجميع", async () => {
    const draft = await createTest(app, owner(), { job_role: "محاسب", job_role_en: "Accountant", title_ar: "اختبار موضوعي", title_en: "Objective" });
    const questions = BANK_QUESTIONS.filter((question) => question.shape.type === "multiple_choice").slice(0, 2);
    await saveQuestions(app, owner(), draft.id, questions.map((question) => ({ bank_question_id: question.id })));
    const objectiveTest = await publishTest(app, owner(), draft.id);
    const link = await app.inject({ method: "POST", url: `/api/tests/${objectiveTest.id}/links`, headers: owner(), payload: { max_uses: 5, expires_at: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(link.statusCode, link.body).toBe(201);
    const objectiveLinkToken = String(link.json().url).split("/").pop() as string;

    const before = await notifications();
    const dStart = await start("d-result@example.com", "", objectiveLinkToken);
    expect(dStart.statusCode, dStart.body).toBe(201);
    const dToken = dStart.json().attempt_token as string;
    await answerObjective(dToken, await answerablesOf(objectiveTest.id));
    const reply = await submit(dToken);
    expect(reply.statusCode, reply.body).toBe(200);
    expect((reply.json() as Record<string, unknown>).status).toBe("graded");
    // كتم مسؤول الموارد أُلغي: الإشعار عاد لكل عضوَي الشركة
    expect(await notifications()).toBe(before + 2);

    const rows = (await (await comparison(objectiveTest.id)).json()) as ComparisonRow[];
    const d = rows.find((row) => row.candidate.email === "d-result@example.com")!;
    expect(d.attempt).toMatchObject({ final: true, score_pct: 100, passed: true });
  });

  it("الحذف النهائي لاختبار مؤرشف (مصفوفة الصلاحيات): للمالك وحده، وعلى المؤرشف فقط، ويسجَّل في التدقيق", async () => {
    // الاختبار الموضوعي من المحاولة السابقة: د-سلّمت فيه
    const tests = (await pool().query("SELECT id FROM tests WHERE company_id = $1 AND title_ar = 'اختبار موضوعي'", [company.companyId])).rows;
    const objectiveTestId = tests[0].id as string;
    const dCandidate = await candidateIdOf("d-result@example.com");

    expectError(await app.inject({ method: "DELETE", url: `/api/tests/${objectiveTestId}`, headers: hr() }), 403, "FORBIDDEN");
    expectError(await app.inject({ method: "DELETE", url: `/api/tests/${objectiveTestId}`, headers: owner() }), 409, "TEST_STATE_INVALID");

    const archived = await app.inject({ method: "POST", url: `/api/tests/${objectiveTestId}/archive`, headers: owner(), payload: {} });
    expect(archived.statusCode, archived.body).toBe(200);
    const deleted = await app.inject({ method: "DELETE", url: `/api/tests/${objectiveTestId}`, headers: owner() });
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(deleted.json()).toEqual({ id: objectiveTestId, deleted: true });

    expect((await pool().query("SELECT 1 FROM tests WHERE id = $1", [objectiveTestId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM attempts WHERE company_id = $1 AND test_id = $2", [company.companyId, objectiveTestId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM test_questions WHERE test_id = $1", [objectiveTestId])).rows).toHaveLength(0);
    // المتقدم باقٍ بلا محاولات على الاختبار المحذوف، والقرار سُجِّل في التدقيق
    expect(((await (await profile(dCandidate)).json()) as CandidateProfile).attempts).toHaveLength(0);
    expect(await auditActions("test", objectiveTestId)).toContain("test.delete");
  });

  it("حذف المتقدم النهائي (9.4): محاولاته وسيرته ومحاولة سيرته تُمحى، ويبقى أثره في التدقيق", async () => {
    const candidateId = await candidateIdOf("c-result@example.com");
    const cvRow = (await pool().query("SELECT cv_file_id FROM candidates WHERE id = $1", [candidateId])).rows[0];
    const cvId = cvRow.cv_file_id as string;
    expect(existsSync(join(storageDir, "cv", company.companyId, cvId))).toBe(true);

    expectError(await app.inject({ method: "DELETE", url: `/api/candidates/${candidateId}`, headers: hr() }), 403, "FORBIDDEN");
    // (المرحلة 4-أ) قبل الحذف: لهذا المتقدم رسائل في سجل بريد شركته (دعوة/تأكيد…)
    const mailBefore = Number(
      (await pool().query("SELECT count(*)::int AS n FROM email_log WHERE company_id = $1 AND lower(to_email) = 'c-result@example.com'", [company.companyId])).rows[0].n,
    );
    expect(mailBefore).toBeGreaterThan(0);
    // (P1-05 من مراجعة الإنتاج) أحداث تأكيد البريد تحمل بريد المتقدم وعنوان IP: تُمحى مع حذفه، وأحداث بريد آخر في الشركة نفسها تبقى
    await pool().query("INSERT INTO confirm_code_events (company_id, email, ip) VALUES ($1, 'c-result@example.com', '203.0.113.9'), ($1, 'other-person@example.com', '203.0.113.9')", [company.companyId]);
    const deleted = await app.inject({ method: "DELETE", url: `/api/candidates/${candidateId}`, headers: owner() });
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(deleted.json() as DeletedResponse).toEqual({ id: candidateId, deleted: true });

    expect((await pool().query("SELECT 1 FROM candidates WHERE id = $1", [candidateId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM attempts WHERE candidate_id = $1", [candidateId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM pipeline_events WHERE candidate_id = $1", [candidateId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM confirm_code_events WHERE company_id = $1 AND email = 'c-result@example.com'", [company.companyId])).rows).toHaveLength(0);
    expect((await pool().query("SELECT 1 FROM confirm_code_events WHERE company_id = $1 AND email = 'other-person@example.com'", [company.companyId])).rows).toHaveLength(1);
    expect((await pool().query("SELECT 1 FROM files WHERE id = $1", [cvId])).rows).toHaveLength(0);
    expect(existsSync(join(storageDir, "cv", company.companyId, cvId))).toBe(false);
    expect(await auditActions("candidate", candidateId)).toEqual(expect.arrayContaining(["candidate.stage", "candidate.cv", "candidate.delete"]));
    expectError(await profile(candidateId), 404, "NOT_FOUND");
    // وبعد الحذف: صفر رسائل لبريد هذا المتقدم في سجل الشركة (أثره الشخصي مُسح بما فيه رسائله)
    expect(
      Number((await pool().query("SELECT count(*)::int AS n FROM email_log WHERE company_id = $1 AND lower(to_email) = 'c-result@example.com'", [company.companyId])).rows[0].n),
      "email_log للشركة نفسها بعد الحذف",
    ).toBe(0);
  });

  it("حدود الحذف: متقدم شركة أخرى مجهول للمالك الآخر", async () => {
    expectError(await app.inject({ method: "DELETE", url: `/api/candidates/${await candidateIdOf("b-result@example.com")}`, headers: otherHeaders() }), 404, "NOT_FOUND");
  });
});
