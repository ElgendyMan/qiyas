import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { tmpdir } from "node:os";
import type { AttemptState, CreateTestRequest, CreatedLink, SaveAnswerResponse, StartAttemptResponse, SubmitAttemptResponse, TestDetail } from "@qiyas/contracts";
import { BANK_QUESTIONS } from "@qiyas/bank";
import { hashToken } from "@qiyas/core";
import { createApp } from "../../app/createApp.js";
import { setupCompany, type TestCompany } from "../../testing/company.js";
import { createTest, publishTest, saveQuestions } from "../../testing/m2.js";
import { expectError, invitationMailTo, tokenOfLink } from "../../testing/m3.js";
import { closeExpiredAttempts } from "../../worker/sweepers.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * أداء المحاولة والتصحيح (US-R4 إلى US-R8 والقواعد 1 و6):
 * «محاولة كاملة من السؤال الأول إلى صفحة التأكيد، مصححة موضوعيًا»،
 * «محاولة منتهية تُغلق بما أُجيب وتُصحح»، و«استجابة graded للموضوعي، وpending_review مع وجود مقالي».
 * كل درجة متوقعة هنا تُحسب في الاختبار من نقاط الأسئلة — لا رقم مكتوب يدويًا.
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Payload = { answer?: number | boolean; answer_text?: string };
interface Shape {
  type: string;
  options: { id: string }[] | null;
  correct_answer: unknown;
}
interface AnswerRow {
  test_question_id: string;
  answer: unknown;
  is_correct: boolean | null;
  points_earned: string;
  needs_manual_review: boolean;
}
const DAY_MS = 86_400_000;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const iso = (value: Date | string) => new Date(value).toISOString();
const round2 = (value: number) => Math.round(value * 100) / 100;

describe.skipIf(!url)("أداء المحاولة: حفظ الإجابات والتسليم والتصحيح (US-R4 إلى R8)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;

  const pool = () => app.pgPool!;
  const headers = () => company.ownerJar.header();
  /** أسئلة بنك الواجهات (كتلة واحدة) بأنواعها — الاختبار الواحد من تخصص واحد. */
  const bankOf = (...types: string[]) => BANK_QUESTIONS.slice(0, 50).filter((question) => types.includes((question as unknown as { shape: Shape }).shape.type));
  const choices = bankOf("multiple_choice", "work_scenario");
  const bools = bankOf("true_false");
  const essays = bankOf("short_essay");
  const shapeOf = (id: string): Shape => (BANK_QUESTIONS.find((question) => question.id === id) as unknown as { shape: Shape }).shape;
  /** إجابة صحيحة لسؤال بنك برقم الخيار (أو صواب/خطأ) كما يرسلها المتقدم. */
  const rightOf = (shape: Shape): Payload => {
    if (shape.type === "true_false") return { answer: Boolean(shape.correct_answer) };
    return { answer: (shape.options ?? []).findIndex((option) => option.id === shape.correct_answer) + 1 };
  };
  /** إجابة خاطئة: الخيار الذي بعد الصحيح، أو عكس الصواب/الخطأ. */
  const wrongOf = (shape: Shape): Payload => {
    if (shape.type === "true_false") return { answer: !Boolean(shape.correct_answer) };
    const options = shape.options ?? [];
    return { answer: ((options.findIndex((option) => option.id === shape.correct_answer) + 1) % options.length) + 1 };
  };
  const isEssay = (bankId: string) => shapeOf(bankId).type === "short_essay";

  /** اختبار منشور بأسئلة بنك مختارة: نقطتها 2 للموضوعي و5 للمقال، وعتبة النجاح 60. */
  const testWith = async (bankIds: string[], options: Partial<CreateTestRequest> = {}): Promise<TestDetail> => {
    const draft = await createTest(app, headers(), {
      job_role: "مهندس واجهات",
      job_role_en: "Frontend Engineer",
      title_en: "Frontend assessment",
      duration_min: 20,
      title_ar: "اختبار الأداء",
      pass_threshold_pct: 60,
      ...options,
    });
    await saveQuestions(app, headers(), draft.id, bankIds.map((bankId) => ({ bank_question_id: bankId, points: isEssay(bankId) ? 5 : 2 })));
    return publishTest(app, headers(), draft.id);
  };
  /** معرّفات أسئلة الاختبار (لا البنك) بترتيبها. */
  const questionIds = (test: TestDetail) => test.questions.map((question) => question.id);
  /** الدرجة المتوقعة = 100 × نقاط الصحيح ÷ مجموع النقاط، بدرجتين. */
  const expectedScore = (test: TestDetail, correct: string[]) => {
    const total = test.questions.reduce((sum, question) => sum + question.points, 0);
    const earned = test.questions.filter((question) => correct.includes(question.id)).reduce((sum, question) => sum + question.points, 0);
    return round2((earned / total) * 100);
  };
  /** نقاط الأسئلة الصحيح من توزيع الاختبار. */
  const expectedPoints = (test: TestDetail, correct: string[]) =>
    test.questions.filter((question) => correct.includes(question.id)).reduce((sum, question) => sum + question.points, 0);

  const newLink = async (testId: string, maxUses = 50): Promise<string> => {
    const res = await app.inject({ method: "POST", url: `/api/tests/${testId}/links`, headers: headers(), payload: { max_uses: maxUses, expires_at: new Date(Date.now() + 7 * DAY_MS).toISOString() } });
    expect(res.statusCode, res.body).toBe(201);
    return tokenOfLink((res.json() as CreatedLink).url);
  };
  /** (المرحلة 2) تأكيد بريد الرابط العام: طلب كود → قراءته من الطابور → التحقق → تذكرة. */
  const confirmTicket = async (linkToken: string, email: string): Promise<string> => {
    const req = await app.inject({ method: "POST", url: `/api/apply/${linkToken}/confirm-code`, payload: { candidate_email: email } });
    expect(req.statusCode, req.body).toBe(200);
    const row = (await pool().query(
      "SELECT payload->>'code' AS code FROM email_log WHERE to_email = $1 AND template = 'confirm-code' ORDER BY created_at DESC LIMIT 1",
      [email],
    )).rows[0];
    expect(row, "الكود في طابور البريد").toBeTruthy();
    const ver = await app.inject({ method: "POST", url: `/api/apply/${linkToken}/verify-code`, payload: { candidate_email: email, code: row.code } });
    expect(ver.statusCode, ver.body).toBe(200);
    return (ver.json() as { ticket: string }).ticket;
  };
  const startByLink = async (linkToken: string, email: string): Promise<string> => {
    const ticket = await confirmTicket(linkToken, email);
    const res = await app.inject({ method: "POST", url: "/api/attempts/start", payload: { public_link_token: linkToken, candidate_email: email, consent: true, locale: "ar", confirm_ticket: ticket } });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as StartAttemptResponse).attempt_token;
  };
  /** بدء من دعوة مرسلة: رمزها من أحدث رسالة في الطابور. */
  const startByInvitation = async (testId: string, email: string): Promise<string> => {
    const sent = await app.inject({ method: "POST", url: `/api/tests/${testId}/invitations`, headers: headers(), payload: { emails: [email], locale: "ar" } });
    expect(sent.statusCode, sent.body).toBe(201);
    const token = tokenOfLink(String((await invitationMailTo(pool(), company.companyId, email))!.payload.link));
    const res = await app.inject({ method: "POST", url: "/api/attempts/start", payload: { invitation_token: token, consent: true, locale: "ar" } });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as StartAttemptResponse).attempt_token;
  };
  const save = (attemptToken: string, questionId: string, payload: Payload) =>
    app.inject({ method: "PUT", url: `/api/attempts/${attemptToken}/answers/${questionId}`, payload });
  const submit = (attemptToken: string) => app.inject({ method: "POST", url: `/api/attempts/${attemptToken}/submit`, payload: {} });
  /** (المرحلة 2) تفعيل إظهار الدرجة لشركة الاختبار. */
  const enableShowScore = async () => {
    await pool().query("UPDATE companies SET show_score_to_candidate = true WHERE id = $1", [company.companyId]);
  };
  const event = (attemptToken: string) => app.inject({ method: "POST", url: `/api/attempts/${attemptToken}/events`, payload: { type: "tab_switch" } });
  const stateOf = async (attemptToken: string): Promise<AttemptState> => {
    const res = await app.inject({ method: "GET", url: `/api/attempts/${attemptToken}` });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as AttemptState;
  };
  const attemptRow = async (attemptToken: string) => (await pool().query("SELECT * FROM attempts WHERE token_hash = $1", [hashToken(attemptToken)])).rows[0];
  /** كل صفوف إجابات المحاولة بلا ترتيب — تُقرأ بالسؤال. */
  const answerRows = async (attemptToken: string): Promise<AnswerRow[]> =>
    (
      await pool().query(
        `SELECT aa.test_question_id, aa.answer, aa.is_correct, aa.points_earned, aa.needs_manual_review
           FROM attempt_answers aa JOIN attempts a ON a.company_id = aa.company_id AND a.id = aa.attempt_id
          WHERE a.token_hash = $1`,
        [hashToken(attemptToken)],
      )
    ).rows;
  const answerOf = async (attemptToken: string, questionId: string) => (await answerRows(attemptToken)).find((row) => row.test_question_id === questionId);
  const runOutOfTime = async (attemptToken: string) => {
    await pool().query("UPDATE attempts SET expires_at = now() - interval '1 minute' WHERE token_hash = $1", [hashToken(attemptToken)]);
  };
  const dbNow = async () => (await pool().query("SELECT now() AS at")).rows[0].at as Date;
  const saved = (res: InjectResult): SaveAnswerResponse => {
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as SaveAnswerResponse;
  };

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url!,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-answers-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "ans");
    // (المرحلة 2) هذه المجموعة تقيس درجات المتقدم في الرد — تفعّل إظهار الدرجة للشركة (إعداد اختياري جديد)
    await app.pgPool!.query("UPDATE companies SET show_score_to_candidate = true WHERE id = $1", [company.companyId]);
    other = await setupCompany(app, stamp, "ans-other");
    // بنك الواجهات يجب أن يحوي الأنواع الأربعة حتى تُختبر كل أشكال الإجابة
    expect(choices.length).toBeGreaterThanOrEqual(3);
    expect(bools.length).toBeGreaterThanOrEqual(1);
    expect(essays.length).toBeGreaterThanOrEqual(4);
  });

  afterAll(async () => {
    await app?.close();
  });

  it("حفظ اختيار: 200 بتوقيت الخادم، ومعرّف الخيار في صف واحد بلا حكم قبل الإغلاق؛ والإعادة لا تكرر والتغيير يحدّث (US-R6)", async () => {
    const [first, second, third] = choices;
    const test = await testWith([first!.id, second!.id, third!.id]);
    const token = await startByLink(await newLink(test.id), "save-a@example.com");
    const [q1] = questionIds(test);

    const before = await dbNow();
    const body = saved(await save(token, q1!, rightOf(shapeOf(first!.id))));
    const after = await dbNow();
    expect(body).toEqual({ saved: true, saved_at: expect.any(String) });
    expect(body.saved_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(Date.parse(body.saved_at)).toBeGreaterThanOrEqual(before.getTime());
    expect(Date.parse(body.saved_at)).toBeLessThanOrEqual(after.getTime());
    // ما يُحفظ معرّف الخيار لا رقمه، وبلا صحيح/خطأ إلى أن تُغلق المحاولة
    expect(await answerOf(token, q1!)).toEqual({ test_question_id: q1, answer: shapeOf(first!.id).correct_answer, is_correct: null, points_earned: "0.00", needs_manual_review: false });
    expect((await stateOf(token)).answers).toEqual([{ question_id: q1, answer: shapeOf(first!.id).correct_answer, saved_at: body.saved_at }]);

    // متكرر الأثر: الإجابة نفسها مرة ثانية ومرة متزامنة — صف واحد كما كان
    saved(await save(token, q1!, rightOf(shapeOf(first!.id))));
    await Promise.all([save(token, q1!, rightOf(shapeOf(first!.id))), save(token, q1!, rightOf(shapeOf(first!.id)))]);
    expect(await answerRows(token)).toHaveLength(1);
    // تغيير الإجابة متاح قبل التسليم (US-R4): الصف نفسه يتحدث
    saved(await save(token, q1!, wrongOf(shapeOf(first!.id))));
    expect(await answerRows(token)).toHaveLength(1);
    expect((await answerOf(token, q1!))!.answer).not.toBe(shapeOf(first!.id).correct_answer);
    expect((await attemptRow(token)).status).toBe("in_progress");
  });

  it("صواب/خطأ قيمة منطقية، والمقال نصه، ونصه الفارغ يلغيه فلا يدخل مراجعة", async () => {
    const bool = bools[0]!;
    const essay = essays[0]!;
    const test = await testWith([bool.id, essay.id]);
    const token = await startByLink(await newLink(test.id), "save-b@example.com");
    const [qb, qe] = questionIds(test);

    saved(await save(token, qb!, rightOf(shapeOf(bool.id))));
    expect((await answerOf(token, qb!))!.answer).toBe(shapeOf(bool.id).correct_answer);
    expect((await answerOf(token, qb!))!.answer).toBeTypeOf("boolean");
    // المقال: النص كما هو؛ وبلا حكم ولا نقاط إلى أن تُغلق المحاولة (فحينها يُعلم منتظر المراجعة)؛ والفراغ (مسافات) يلغي الصف
    saved(await save(token, qe!, { answer_text: "خطة الإجابة باختصار" }));
    expect(await answerOf(token, qe!)).toEqual({ test_question_id: qe, answer: "خطة الإجابة باختصار", is_correct: null, points_earned: "0.00", needs_manual_review: false });
    saved(await save(token, qe!, { answer_text: "   " }));
    expect((await stateOf(token)).answers.map((answer) => answer.question_id)).toEqual([qb]);
  });

  it("ما لا يلائم نوع السؤال مرفوض 400 برمز VALIDATION — بلا أثر", async () => {
    const [first] = choices;
    const essay = essays[0]!;
    const test = await testWith([first!.id, essay.id]);
    const token = await startByLink(await newLink(test.id), "save-c@example.com");
    const [q1, qe] = questionIds(test);
    const count = shapeOf(first!.id).options!.length;

    for (const payload of [{ answer: 0 }, { answer: count + 1 }, { answer: 1.5 }, { answer: true }, { answer: "a" }] as Payload[]) {
      expectError(await save(token, q1!, payload), 400, "VALIDATION");
    }
    for (const payload of [{ answer_text: "نص لسؤال اختيار" }, { answer: 1, answer_text: "معًا" }, {}] as Payload[]) {
      expectError(await save(token, q1!, payload), 400, "VALIDATION");
    }
    expectError(await save(token, qe!, { answer: 1 }), 400, "VALIDATION");
    expectError(await save(token, qe!, { answer_text: "ن".repeat(501) }), 400, "VALIDATION");
    expect(await answerRows(token)).toHaveLength(0);
  });

  it("العزل: سؤال من اختبار آخر أو من شركة أخرى مجهول 404، وكذا معرّف غير صالح أو رمز محاولة مجهول", async () => {
    const [first, second] = choices;
    const mine = await testWith([first!.id]);
    const elsewhere = await testWith([second!.id]);
    const token = await startByLink(await newLink(mine.id), "save-d@example.com");
    const otherHeaders = other.ownerJar.header();
    const otherDraft = await createTest(app, otherHeaders, { job_role: "مهندس واجهات", job_role_en: "Frontend Engineer", title_en: "Frontend assessment", duration_min: 20, title_ar: "اختبار الشركة الأخرى" });
    await saveQuestions(app, otherHeaders, otherDraft.id, [{ bank_question_id: second!.id }]);
    const otherTest = await publishTest(app, otherHeaders, otherDraft.id);

    for (const questionId of [questionIds(elsewhere)[0]!, questionIds(otherTest)[0]!, "not-a-uuid", "00000000-0000-4000-8000-000000000000"]) {
      expectError(await save(token, questionId, { answer: 1 }), 404, "NOT_FOUND");
    }
    expectError(await save("Zm9vYmFyLWJhei1xdWl5YXMtbm90LWEtdG9rZW4", questionIds(mine)[0]!, { answer: 1 }), 404, "NOT_FOUND");
    expect(await answerRows(token)).toHaveLength(0);
  });

  it("تسليم اختبار موضوعي: graded بدرجة من نقاط الأسئلة وقرار النجاح عند العتبة؛ ثم لا تسليم ولا حفظ ولا إشارة (409)", async () => {
    const picked = [...choices.slice(0, 3), ...bools.slice(0, 1)];
    const test = await testWith(picked.map((question) => question.id));
    const token = await startByLink(await newLink(test.id), "grade-a@example.com");
    const [q1, q2, q3, q4] = questionIds(test);
    // صحيحان وخاطئان (الرابع صواب/خطأ إن وُجد في البنك)
    const answered: [string, Payload][] = [
      [q1!, rightOf(shapeOf(picked[0]!.id))],
      [q2!, wrongOf(shapeOf(picked[1]!.id))],
      [q3!, rightOf(shapeOf(picked[2]!.id))],
      [q4!, wrongOf(shapeOf(picked[3]!.id))],
    ];
    const correct = [q1!, q3!];
    for (const [questionId, payload] of answered) saved(await save(token, questionId, payload));
    const expected = expectedScore(test, correct);

    const before = await dbNow();
    const res = await submit(token);
    const after = await dbNow();
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as SubmitAttemptResponse;
    if (body.status !== "graded") throw new Error(`expected graded, got ${res.body}`);
    // (المرحلة 2) هذه المجموعة فعّلت إظهار الدرجة (إعداد الشركة) فتظهر للجميع
    expect(body.reply_promise_days).toBe(7);
    expect(body.reply_promise_days).toBe(7);
    expect(Date.parse(body.submitted_at)).toBeGreaterThanOrEqual(before.getTime());
    expect(Date.parse(body.submitted_at)).toBeLessThanOrEqual(after.getTime());

    const row = await attemptRow(token);
    expect(row).toMatchObject({ status: "graded", closed_via: "candidate" });
    expect(Number(row.final_score_pct)).toBe(expected);
    expect(row.is_passed).toBe(expected >= 60);
    expect(iso(row.submitted_at)).toBe(body.submitted_at);
    const graded = await answerRows(token);
    expect(graded).toHaveLength(answered.length);
    expect(graded.filter((answer) => answer.is_correct === true)).toHaveLength(2);
    expect(graded.filter((answer) => answer.is_correct === false)).toHaveLength(answered.length - 2);
    expect(graded.reduce((sum, answer) => sum + Number(answer.points_earned), 0)).toBe(expectedPoints(test, correct));

    // الحالة بعد التسليم: مغلقة بيد المتقدم ونتيجة نهائية — وبلا درجة تُعرض للمتقدم (US-R8)
    const state = await stateOf(token);
    expect(state).toMatchObject({ status: "graded", submitted_at: body.submitted_at, closure: { via: "candidate", outcome: "graded", submitted_at: body.submitted_at } });
    expect(JSON.stringify(state)).not.toMatch(/score|passed|correct/);
    expect(state.answers).toHaveLength(answered.length);
    // لا رجوع بعد التسليم
    const closed = expectError(await submit(token), 409, "ATTEMPT_CLOSED");
    expect(closed.message_ar).toMatch(/مغلقة/);
    expect(closed.message_en).toMatch(/closed/);
    expectError(await save(token, q2!, rightOf(shapeOf(picked[1]!.id))), 409, "ATTEMPT_CLOSED");
    expectError(await event(token), 409, "ATTEMPT_CLOSED");
    expect(Number((await attemptRow(token)).final_score_pct)).toBe(expected);
  });

  it("قرار النجاح يتبع عتبة الاختبار: الإجابات نفسها، وعتبة أعلى من الدرجة تعني رسوبًا", async () => {
    const picked = choices.slice(0, 2);
    const shapes = picked.map((question) => shapeOf(question!.id));
    const lenient = await testWith(picked.map((question) => question!.id), { pass_threshold_pct: 50 });
    // درجة واحدة صحيحة من سؤالين = 50
    const strict = await testWith(picked.map((question) => question!.id), { pass_threshold_pct: 51 });
    for (const [test, threshold] of [
      [lenient, 50],
      [strict, 51],
    ] as const) {
      const token = await startByLink(await newLink(test.id), `grade-b-${threshold}@example.com`);
      const [q1] = questionIds(test);
      saved(await save(token, q1!, rightOf(shapes[0]!)));
      const res = await submit(token);
      expect(res.statusCode, res.body).toBe(200);
      const score = expectedScore(test, [q1!]);
      expect(res.json()).toEqual({ submitted_at: expect.any(String), status: "graded", score_pct: score, passed: score >= threshold, reply_promise_days: 7 });
      expect((await attemptRow(token)).is_passed).toBe(score >= threshold);
    }
  });

  it("تسليم بلا أي إجابة: graded بصفر وراسب، والحالة مغلقة", async () => {
    const test = await testWith(choices.slice(0, 2).map((question) => question.id));
    const token = await startByLink(await newLink(test.id), "grade-c@example.com");
    const res = await submit(token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: "graded", score_pct: 0, passed: false });
    expect((await stateOf(token)).closure).toMatchObject({ via: "candidate", outcome: "graded" });
    expect(await answerRows(token)).toHaveLength(0);
  });

  it("مع إجابة مقالية: pending_review بدرجة مبدئية (المكتسب الموضوعي من أصل الدرجة كلها)، وتبقى submitted إلى المراجعة (القاعدة 6)", async () => {
    const picked = choices.slice(0, 2);
    const essay = essays[0]!;
    const test = await testWith([...picked.map((question) => question!.id), essay.id]);
    const token = await startByLink(await newLink(test.id), "review-a@example.com");
    const [q1, q2, qe] = questionIds(test);
    saved(await save(token, q1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(token, q2!, wrongOf(shapeOf(picked[1]!.id))));
    saved(await save(token, qe!, { answer_text: "خطة الإجابة باختصار" }));

    const res = await submit(token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as SubmitAttemptResponse;
    if (body.status !== "pending_review") throw new Error(`expected pending_review, got ${res.body}`);
    expect(body.auto_score_pct).toBe(expectedScore(test, [q1!]));
    expect(body.note_ar).toMatch(/مقالية/);
    expect(body.note_en).toMatch(/essay/i);
    expect(body.reply_promise_days).toBe(7);
    expect(body).not.toHaveProperty("score_pct");
    expect(body).not.toHaveProperty("passed");

    const row = await attemptRow(token);
    expect(row).toMatchObject({ status: "submitted", closed_via: "candidate" });
    expect(row.final_score_pct).toBeNull();
    expect(row.is_passed).toBeNull();
    expect(await answerOf(token, qe!)).toEqual({ test_question_id: qe, answer: "خطة الإجابة باختصار", is_correct: null, points_earned: "0.00", needs_manual_review: true });
    expect((await answerOf(token, q1!))!.is_correct).toBe(true);
    expect((await answerOf(token, q2!))!.is_correct).toBe(false);
    expect((await stateOf(token)).closure).toEqual({ via: "candidate", outcome: "pending_review", submitted_at: body.submitted_at });
  });

  it("مقال تُرك بلا إجابة لا ينتظر مراجعة: درجة نهائية ونقاطه في المقام", async () => {
    const picked = choices.slice(0, 2);
    const test = await testWith([...picked.map((question) => question!.id), essays[1]!.id]);
    const token = await startByLink(await newLink(test.id), "review-b@example.com");
    const [q1, q2] = questionIds(test);
    saved(await save(token, q1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(token, q2!, rightOf(shapeOf(picked[1]!.id))));
    const res = await submit(token);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ status: "graded", score_pct: expectedScore(test, [q1!, q2!]) });
    expect(await attemptRow(token)).toMatchObject({ status: "graded", closed_via: "candidate" });
  });

  it("بعد انتهاء المهلة (القاعدة 1): الحفظ يُرفض 410 وتُغلق المحاولة بما أُجيب وتُصحح بسبب النظام", async () => {
    const picked = choices.slice(0, 3);
    const test = await testWith(picked.map((question) => question!.id));
    const token = await startByLink(await newLink(test.id), "expire-a@example.com");
    const [q1, q2, q3] = questionIds(test);
    saved(await save(token, q1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(token, q2!, wrongOf(shapeOf(picked[1]!.id))));
    await runOutOfTime(token);

    const refused = expectError(await save(token, q3!, rightOf(shapeOf(picked[2]!.id))), 410, "ATTEMPT_EXPIRED");
    expect(refused.message_ar).toMatch(/انتهت مهلة/);
    // أُغلق بما أُجيب قبل الرفض: السؤال الثالث لم يُحفظ، والدرجة من السؤلين الأول والثاني
    const row = await attemptRow(token);
    expect(row).toMatchObject({ status: "graded", closed_via: "system" });
    expect(Number(row.final_score_pct)).toBe(expectedScore(test, [q1!]));
    expect(row.is_passed).toBe(false);
    expect(await answerRows(token)).toHaveLength(2);
    expect(await stateOf(token)).toMatchObject({ status: "graded", closure: { via: "system", outcome: "graded" } });
    expectError(await event(token), 409, "ATTEMPT_CLOSED");
  });

  it("انتهت المهلة وفيها مقالي: التسليم يُرفض 410 وتُغلق expired والمقال ينتظر المراجعة", async () => {
    const picked = choices.slice(0, 1);
    const test = await testWith([...picked.map((question) => question!.id), essays[2]!.id]);
    const token = await startByLink(await newLink(test.id), "expire-b@example.com");
    const [q1, qe] = questionIds(test);
    saved(await save(token, q1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(token, qe!, { answer_text: "إجابة مقالية" }));
    await runOutOfTime(token);

    expectError(await submit(token), 410, "ATTEMPT_EXPIRED");
    const row = await attemptRow(token);
    expect(row).toMatchObject({ status: "expired", closed_via: "system" });
    expect(row.final_score_pct).toBeNull();
    expect(await answerRows(token)).toHaveLength(2);
    expect((await stateOf(token)).closure).toMatchObject({ via: "system", outcome: "pending_review" });
  });

  it("العامل الخلفي يغلق الفائتة ويصححها، ودعوتها تصير «أنهى» (القاعدة 1 والقاعدة 6)", async () => {
    const picked = choices.slice(0, 2);
    const objective = await testWith(picked.map((question) => question!.id));
    const withEssay = await testWith([...picked.map((question) => question!.id), essays[3]!.id]);
    // الأولى من دعوة (تُختبر حالتها)، والثانية من رابط عام
    const invited = await startByInvitation(objective.id, "sweep-a@example.com");
    const linked = await startByLink(await newLink(withEssay.id), "sweep-b@example.com");
    const [oq1] = questionIds(objective);
    const [eq1, , eq3] = questionIds(withEssay);
    saved(await save(invited, oq1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(linked, eq1!, rightOf(shapeOf(picked[0]!.id))));
    saved(await save(linked, eq3!, { answer_text: "إجابة مقالية" }));
    await runOutOfTime(invited);
    await runOutOfTime(linked);

    expect(await closeExpiredAttempts(pool())).toBeGreaterThanOrEqual(2);
    const gradedRow = await attemptRow(invited);
    expect(gradedRow).toMatchObject({ status: "graded", closed_via: "system" });
    expect(Number(gradedRow.final_score_pct)).toBe(expectedScore(objective, [oq1!]));
    const essayRow = await attemptRow(linked);
    expect(essayRow).toMatchObject({ status: "expired", closed_via: "system" });
    expect(essayRow.final_score_pct).toBeNull();
    expect((await answerOf(linked, eq3!))!.needs_manual_review).toBe(true);
    // دورة ثانية لا تعيد الإغلاق ولا تغير شيئًا
    await closeExpiredAttempts(pool());
    expect(await attemptRow(invited)).toEqual(gradedRow);
    expect(await attemptRow(linked)).toEqual(essayRow);
    const invitation = (await pool().query("SELECT i.status FROM invitations i JOIN attempts a ON a.company_id = i.company_id AND a.invitation_id = i.id WHERE a.token_hash = $1", [hashToken(invited)])).rows[0];
    expect(invitation.status).toBe("completed");
    expectError(await submit(invited), 409, "ATTEMPT_CLOSED");
  });
});
