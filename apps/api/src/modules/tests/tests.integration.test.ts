import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { BANK_BY_KEY, BANK_QUESTIONS, JOB_TEMPLATES, jobTemplateSummaries } from "@qiyas/bank";
import type { FieldErrorsDetails, JobTemplateSummary, QuestionSnapshot, QuestionView, TestDetail, TestListResponse, TestQuestionRef } from "@qiyas/contracts";
import { JOB_TEMPLATE_IDS } from "@qiyas/contracts";
import { sectionCounts, snapshotOf } from "@qiyas/core";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app/createApp.js";
import { setupCompany, setupPendingCompany, type TestCompany } from "../../testing/company.js";
import { createTest, getJson, newCompanyQuestion, patchTest, publishTest, saveQuestions } from "../../testing/m2.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * قوالب الوظائف والاختبارات على قاعدة حقيقية (US-C5 إلى US-C8 والقاعدة 5 والبند 14)،
 * ومعايير خروج المعلم الثاني (أ) و(ب) و(ج) و(هـ) تُختبر هنا، و(د) في اختبار البنك.
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Headers = Record<string, string>;
type InvitationStatus = "sent" | "opened" | "completed" | "expired";
type BankQuestion = (typeof BANK_QUESTIONS)[number];
type View = TestDetail["questions"][number];
type Loose = Record<string, unknown>;

const DRAFT_CAN = { edit_structure: true, edit_rules: true, publish: true, archive: false };
const PUBLISHED_CAN = { edit_structure: false, edit_rules: true, publish: false, archive: true };
const ARCHIVED_CAN = { edit_structure: false, edit_rules: false, publish: false, archive: false };

/** مرجع السؤال كما يُرسل إلى PATCH: من مصدره فقط، ودرجته. */
const refOf = (item: View): TestQuestionRef =>
  item.source === "bank"
    ? { bank_question_id: item.question_id, points: item.points }
    : { company_question_id: item.question_id, points: item.points };
/** ما يجب ألا يتغير في البنية: المصدر والترتيب والدرجة واللقطة. */
const shape = (item: View) => [item.question_id, item.position, item.points, item.frozen, item.question];

describe.skipIf(!url)("الاختبارات: من قالب ويدويًا، القواعد، النشر والأرشفة (US-C5 إلى US-C8)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;
  let pending: Awaited<ReturnType<typeof setupPendingCompany>>;
  // أسئلة بنك جاهزة للبناء اليدوي (أسئلات المنطق في تخصص الواجهات)
  let bankA: BankQuestion;
  let bankB: BankQuestion;
  let bankC: BankQuestion;
  let bankD: BankQuestion;

  const headers = () => company.ownerJar.header();
  const pool = () => app.pgPool!;

  const getTest = async (id: string, h: Headers = headers()): Promise<TestDetail> => {
    const res = await app.inject({ method: "GET", url: `/api/tests/${id}`, headers: h });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as TestDetail;
  };
  const postTest = (body: Loose, h?: Headers) => app.inject({ method: "POST", url: "/api/tests", headers: h ?? headers(), payload: body });
  const patch = (id: string, body: Loose, h?: Headers) =>
    app.inject({ method: "PATCH", url: `/api/tests/${id}`, headers: h ?? headers(), payload: body });
  const action = (id: string, name: "publish" | "archive" | "copy", h?: Headers) =>
    app.inject({ method: "POST", url: `/api/tests/${id}/${name}`, headers: h ?? headers() });

  /** خطأ 400 بأخطاء حقول دلالية: أسماء الحقول ورسالة عربية وإنجليزية لكل حقل. */
  const fieldErrors = (res: InjectResult): FieldErrorsDetails => {
    expect(res.statusCode, res.body).toBe(400);
    const body = res.json();
    expect(body.error.code, res.body).toBe("VALIDATION");
    const details = body.error.details as FieldErrorsDetails;
    expect(Array.isArray(details?.field_errors), res.body).toBe(true);
    for (const issue of details.field_errors) {
      expect(issue.message_ar.trim().length).toBeGreaterThan(0);
      expect(issue.message_en.trim().length).toBeGreaterThan(0);
    }
    return details;
  };
  /** خطأ 400 من المخطط (نوع أو شكل): أسماء الحقول فقط. */
  const schemaErrors = (res: InjectResult): string[] => {
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().error.code, res.body).toBe("VALIDATION");
    const fields = res.json().error.details.fields as string[];
    expect(Array.isArray(fields), res.body).toBe(true);
    return fields;
  };
  const expectError = (res: InjectResult, status: number, code: string) => {
    expect(res.statusCode, res.body).toBe(status);
    expect(res.json().error.code, res.body).toBe(code);
    return res.json().error as { code: string; message_ar: string; message_en: string; details?: unknown };
  };
  const auditRows = (id: string) =>
    pool().query("SELECT action, actor_id, meta FROM audit_log WHERE entity = 'test' AND entity_id = $1 ORDER BY created_at", [id]);
  const snapshotOfCompany = async (id: string): Promise<QuestionSnapshot> =>
    snapshotOf(await getJson<QuestionView>(app, `/api/company-questions/${id}`, headers()));

  const essayBody = {
    speciality: "sales",
    section: "behavioral",
    type: "short_essay",
    difficulty: 1,
    title_ar: "صف موقفًا أقنعت فيه عميلًا مترددًا.",
    title_en: "Describe a situation where you convinced a hesitant customer.",
    options: null,
    correct_answer: null,
  };
  const boolBody = {
    section: "logical",
    type: "true_false",
    difficulty: 1,
    title_ar: "مجموع عددين فردين فردي.",
    title_en: "The sum of two odd numbers is odd.",
    options: null,
    correct_answer: false,
  };

  let seeded = 0;
  const tokenHash = (label: string) => createHash("sha256").update(`${stamp}:${label}:${seeded}`).digest("hex");
  /** مرشح جديد للشركة — مسار المرشحين من معلم لاحق، وهنا تُزرع صفوفه مباشرة لإثبات القفل والأرشفة. */
  async function seedCandidate(label: string): Promise<{ id: string; email: string }> {
    seeded += 1;
    const email = `${label}-${seeded}-${stamp}@qiyas.test`;
    const row = await pool().query("INSERT INTO candidates (company_id, email, name) VALUES ($1, $2, $3) RETURNING id", [
      company.companyId,
      email,
      "مترشح للإثبات",
    ]);
    return { id: row.rows[0].id as string, email };
  }
  async function seedInvitation(testId: string, status: InvitationStatus): Promise<string> {
    const candidate = await seedCandidate(status);
    const row = await pool().query(
      `INSERT INTO invitations (company_id, test_id, candidate_id, candidate_email, token_hash, status, locale, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'ar', now() + interval '7 days') RETURNING id`,
      [company.companyId, testId, candidate.id, candidate.email, tokenHash("invitation"), status],
    );
    return row.rows[0].id as string;
  }
  /** نتيجة ظاهرة: محاولة مصحّحة بدرجة — بعد أول محاولة تُقفل قواعد التقييم (US-C8). */
  async function seedGradedAttempt(test: TestDetail, score: number, passed: boolean): Promise<string> {
    const invitationId = await seedInvitation(test.id, "completed");
    const candidateId = (await pool().query("SELECT candidate_id FROM invitations WHERE id = $1", [invitationId])).rows[0].candidate_id as string;
    const row = await pool().query(
      `INSERT INTO attempts (company_id, test_id, candidate_id, invitation_id, token_hash, status, closed_via, attempt_no,
                            locale, question_order, expires_at, submitted_at, consent_text, consent_accepted_at, final_score_pct, is_passed)
       VALUES ($1, $2, $3, $4, $5, 'graded', 'candidate', 1, 'ar', $6::uuid[], now() + interval '1 day', now(),
               'وافقت على شروط الاختبار', now(), $7, $8) RETURNING id`,
      [company.companyId, test.id, candidateId, invitationId, tokenHash("attempt"), test.questions.map((item) => item.id), score, passed],
    );
    return row.rows[0].id as string;
  }

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url!,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-m2-tests-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    const seeding = await seedBank(pool());
    expect(seeding.counts.reduce((sum, row) => sum + row.total, 0)).toBe(BANK_QUESTIONS.length);
    company = await setupCompany(app, stamp, "tests");
    other = await setupCompany(app, stamp, "tests-other");
    pending = await setupPendingCompany(app, stamp, "tests");
    [bankA, bankB, bankC, bankD] = BANK_QUESTIONS;
  });

  afterAll(async () => {
    await app?.close();
  });

  describe("قوالب الوظائف والاختبار من قالب (US-C5)", () => {
    it("قائمة القوالب: الوصف والمدة وعدد الأسئلة وتوزيعها على الأقسام", async () => {
      const res = await app.inject({ method: "GET", url: "/api/job-templates", headers: headers() });
      expect(res.statusCode, res.body).toBe(200);
      const templates = res.json() as JobTemplateSummary[];
      expect(templates.map((template) => template.id)).toEqual([...JOB_TEMPLATE_IDS]);
      expect(templates).toEqual(jobTemplateSummaries());
      for (const template of templates) {
        expect(template).toMatchObject({ duration_min: 35, attempts_allowed: 1, pass_threshold_pct: 60, shuffle: true, question_count: 20, total_points: 30 });
        // التوزيع نفسه في القوالب الثلاثة الأصلية: منطق 4، لغة 3، تقني 8، سلوكي 5؛ وقوالب حزم المرحلة 0: 2 لكل قسم و14 تقنيًا
        const pack = (["it_support", "network", "soc"] as const).includes(template.speciality as never);
        expect(template.sections).toEqual(
          pack
            ? [{ section: "logical", count: 2 }, { section: "language", count: 2 }, { section: "technical", count: 14 }, { section: "behavioral", count: 2 }]
            : [{ section: "logical", count: 4 }, { section: "language", count: 3 }, { section: "technical", count: 8 }, { section: "behavioral", count: 5 }],
        );
        for (const field of ["title_ar", "title_en", "job_role_ar", "job_role_en", "description_ar", "description_en"] as const) {
          expect(template[field].trim().length, `${template.id}.${field}`).toBeGreaterThan(0);
        }
        expect(template.description_ar.length).toBeGreaterThan(40);
        expect(template.description_en.length).toBeGreaterThan(40);
        // الملخص لا يكشف مفاتيح الأسئلة الداخلية
        expect(template).not.toHaveProperty("questions");
      }
      expect(templates[0].job_role_ar).toBe("مطوّر واجهات أمامية");
      expect(templates[2].job_role_en).toBe("Sales Representative");
    });

    it("اختبار من قالب: مسودة بقواعد القالب وأسئلته نسخًا مجمدة من لحظة الإنشاء", async () => {
      const [frontend] = JOB_TEMPLATES;
      const res = await postTest({ template_id: "frontend" });
      expect(res.statusCode, res.body).toBe(201);
      const test = res.json() as TestDetail;
      expect(test).toMatchObject({
        status: "draft",
        published_at: null,
        title_ar: frontend.title_ar,
        title_en: frontend.title_en,
        job_role: frontend.job_role_ar,
        job_role_en: frontend.job_role_en,
        duration_min: 35,
        pass_threshold_pct: 60,
        attempts_allowed: 1,
        shuffle: true,
        question_count: 20,
        total_points: 30,
        has_attempts: false,
      });
      expect(test.can).toEqual(DRAFT_CAN);
      expect(test.questions.map((item) => item.position)).toEqual(Array.from({ length: 20 }, (_value, index) => index + 1));
      test.questions.forEach((view, index) => {
        const item = frontend.questions[index]!;
        const source = BANK_BY_KEY.get(item.key)!;
        expect(view.source).toBe("bank");
        expect(view.question_id).toBe(source.id);
        expect(view.points).toBe(item.points);
        expect(view.frozen, item.key).toBe(true);
        expect(view.question, item.key).toEqual(snapshotOf(source.shape));
      });
      expect(test.sections).toEqual(jobTemplateSummaries()[0].sections);
      // 35 دقيقة لـ20 سؤالًا = 105 ثوان للسؤال: لا تحذير
      expect(test.pace).toEqual({ seconds_per_question: 105, too_fast: false });
      // اللقطات مخزَّنة في القاعدة فعلًا (لا تُشتق من البنك عند القراءة)
      const stored = await pool().query("SELECT count(*)::int AS n, count(snapshot)::int AS frozen FROM test_questions WHERE test_id = $1", [test.id]);
      expect(stored.rows[0]).toEqual({ n: 20, frozen: 20 });
      expect((await auditRows(test.id)).rows).toEqual([
        { action: "test.create", actor_id: company.ownerId, meta: { template_id: "frontend", question_count: 20 } },
      ]);
    });

    it("قيمة صريحة في الطلب تسبق القالب، وإنشاء الاختبار لا يمس القالب الأصلي", async () => {
      const before = jobTemplateSummaries();
      const res = await postTest({ template_id: "sales", title_ar: "تحدي مبيعات — نسخة الشركة", duration_min: 50 });
      expect(res.statusCode, res.body).toBe(201);
      const test = res.json() as TestDetail;
      // الصريح أولًا، ثم قاعدة القالب (العنوان الإنجليزي والنجاح والمحاولات)
      expect(test).toMatchObject({
        title_ar: "تحدي مبيعات — نسخة الشركة",
        title_en: "Sales Representative Test",
        duration_min: 50,
        pass_threshold_pct: 60,
        attempts_allowed: 1,
      });
      expect(test.questions).toHaveLength(20);
      expect(test.questions.every((item) => item.frozen && item.question.speciality === "sales" && item.source === "bank")).toBe(true);
      // القالب بيانات إصدارية: لم تتغير قواعده ولا ملخصه
      expect(jobTemplateSummaries()).toEqual(before);
      const listed = await app.inject({ method: "GET", url: "/api/job-templates", headers: headers() });
      expect(listed.json()).toEqual(before);
    });

    it("قالب مجهول وإنشاء بلا عنوان وقواعد خارج المدى: رفض عند الحقل بلا أثر", async () => {
      const countOf = async () => (await pool().query("SELECT count(*)::int AS n FROM tests WHERE company_id = $1", [company.companyId])).rows[0].n as number;
      const before = await countOf();
      // القوالب ثلاثة فقط: مجهول يرفضه المخطط عند الحقل
      expect(schemaErrors(await postTest({ template_id: "design" }))).toEqual(["template_id"]);
      const noTitle = fieldErrors(await postTest({}));
      expect(noTitle.fields).toEqual(["title_ar", "title_en"]);
      const short = fieldErrors(await postTest({ template_id: "frontend", duration_min: 4 }));
      expect(short.fields).toEqual(["duration_min"]);
      expect(short.field_errors[0].message_ar).toMatch(/5 إلى 180/);
      const many = fieldErrors(await postTest({ title_ar: "سريع", duration_min: 5, attempts_allowed: 4 }));
      expect(many.fields).toEqual(["attempts_allowed"]);
      expect(await countOf()).toBe(before);
    });

    it("(أ) تعديل سؤال في البنك بعد نشر اختبار من قالب لا يغيّر ما سيراه المتقدم", async () => {
      const source = BANK_BY_KEY.get("support:tech-01")!;
      const original = snapshotOf(source.shape);
      const test = await publishTest(app, headers(), (await createTest(app, headers(), { template_id: "support" })).id);
      expect(test.status).toBe("published");
      expect(test.questions.find((item) => item.question_id === source.id)?.frozen).toBe(true);

      // شاهد يبين أن التعديل مرئي فعلًا: مسودة يدوية تشير إلى السؤال نفسه حيًّا (بلا لقطة)
      const control = await createTest(app, headers(), { title_ar: "شاهد البنك الحي", duration_min: 20 });
      await saveQuestions(app, headers(), control.id, [{ bank_question_id: source.id }]);
      const liveBefore = (await getTest(control.id)).questions[0]!;
      expect(liveBefore.frozen).toBe(false);
      expect(liveBefore.question).toEqual(original);

      try {
        // تعديل محتوى البنك مباشرة (المصدر) وتعطيل السؤال — كما لو صدر تحديث للبنك بعد النشر
        await pool().query(
          `UPDATE bank_questions
              SET title_ar = $2, title_en = $3,
                  options = '[{"id":"a","text_ar":"خيار معدَّل","text_en":"Edited option"},{"id":"b","text_ar":"خيار آخر","text_en":"Another option"}]'::jsonb,
                  correct_answer = '"b"'::jsonb, is_active = FALSE
            WHERE id = $1`,
          [source.id, "صياغة معدَّلة في البنك بعد النشر", "Wording edited in the bank after publishing"],
        );
        const editedRow = await pool().query("SELECT title_ar, is_active FROM bank_questions WHERE id = $1", [source.id]);
        expect(editedRow.rows[0]).toEqual({ title_ar: "صياغة معدَّلة في البنك بعد النشر", is_active: false });

        // الشاهد (مرجع حي) يرى التعديل — فالتحقق التالي ليس فارغًا
        const liveAfter = (await getTest(control.id)).questions[0]!;
        expect(liveAfter.frozen).toBe(false);
        expect(liveAfter.question).toMatchObject({ title_ar: "صياغة معدَّلة في البنك بعد النشر", correct_answer: "b" });

        // المنشور كما نُشر: لقطته المجمدة كما كانت، وبقيته كذلك
        const after = await getTest(test.id);
        expect(after.status).toBe("published");
        expect(after.question_count).toBe(20);
        expect(after.questions.map(shape)).toEqual(test.questions.map(shape));
        expect(after.questions.find((item) => item.question_id === source.id)!.question).toEqual(original);

        // والبنية مجمّدة: تعديلها بعد النشر مرفوض
        expectError(await patch(test.id, { questions: [{ bank_question_id: bankA.id }] }), 409, "TEST_FROZEN");
      } finally {
        // استعادة البنك من المصدر الإصداري
        await seedBank(pool());
        await pool().query("UPDATE bank_questions SET is_active = TRUE WHERE id = $1", [source.id]);
      }
      const restored = await pool().query("SELECT title_ar, title_en, options, correct_answer, is_active FROM bank_questions WHERE id = $1", [source.id]);
      expect(restored.rows[0]).toEqual({
        title_ar: source.shape.title_ar,
        title_en: source.shape.title_en,
        options: source.shape.options,
        correct_answer: source.shape.correct_answer,
        is_active: true,
      });
      expect((await getTest(test.id)).questions.find((item) => item.question_id === source.id)!.question).toEqual(original);
      expect((await getTest(control.id)).questions[0]!.question).toEqual(original);
    });
  });

  describe("البناء اليدوي (US-C6)", () => {
    it("(ب) بناء يدوي بأسئلة من البنك ومن الأسئلة الخاصة، مع ترتيبها وتوزيع درجاتها", async () => {
      const choice = await newCompanyQuestion(app, headers());
      const essay = await newCompanyQuestion(app, headers(), essayBody);
      await newCompanyQuestion(app, headers(), boolBody);

      const empty = await createTest(app, headers(), { title_ar: "اختبار يدوي", title_en: "Manual test", job_role: "مهندس واجهات", duration_min: 20, attempts_allowed: 2 });
      expect(empty).toMatchObject({
        status: "draft",
        published_at: null,
        title_ar: "اختبار يدوي",
        title_en: "Manual test",
        job_role: "مهندس واجهات",
        job_role_en: null,
        duration_min: 20,
        pass_threshold_pct: 60,
        attempts_allowed: 2,
        shuffle: false,
        question_count: 0,
        total_points: 0,
        questions: [],
        sections: [],
        pace: { seconds_per_question: null, too_fast: false },
      });
      expect(empty.can).toEqual(DRAFT_CAN);

      const built = await saveQuestions(app, headers(), empty.id, [
        { company_question_id: choice.id, points: 3 },
        { bank_question_id: bankA.id, points: 2 },
        { company_question_id: essay.id, points: 5 },
        { bank_question_id: bankB.id },
        { bank_question_id: bankC.id, points: 1.5 },
      ]);
      // بلا درجة = الدرجة الافتراضية 1
      expect(built.questions.map((item) => [item.position, item.source, item.question_id, item.points, item.frozen])).toEqual([
        [1, "company", choice.id, 3, false],
        [2, "bank", bankA.id, 2, false],
        [3, "company", essay.id, 5, false],
        [4, "bank", bankB.id, 1, false],
        [5, "bank", bankC.id, 1.5, false],
      ]);
      const assigned = [3, 2, 5, 1, 1.5];
      expect(built.total_points).toBe(assigned.reduce((sum, value) => sum + value, 0));
      expect(built.question_count).toBe(5);
      expect(built.sections).toEqual(sectionCounts(built.questions.map((item) => item.question.section)).filter((item) => item.count > 0));
      expect(built.sections.reduce((sum, item) => sum + item.count, 0)).toBe(5);
      // معاينة كل سؤال كما يراها المتقدم: الصياغتان ونوعه والاختيارات، وحد 500 حرف للمقال
      expect(built.questions[0]!.question).toEqual(await snapshotOfCompany(choice.id));
      expect(built.questions[1]!.question).toEqual(snapshotOf(bankA.shape));
      expect(built.questions[2]!.question).toMatchObject({ type: "short_essay", max_answer_chars: 500, correct_answer: null });
      // 20 دقيقة لـ5 أسئلة = 240 ثانية للسؤال
      expect(built.pace).toEqual({ seconds_per_question: 240, too_fast: false });

      // إعادة الترتيب: الدرجات تتبع سؤالها، والمجموع كما هو
      const reordered = await saveQuestions(app, headers(), empty.id, [
        { bank_question_id: bankC.id, points: 1.5 },
        { company_question_id: essay.id, points: 5 },
        { company_question_id: choice.id, points: 3 },
        { bank_question_id: bankB.id },
        { bank_question_id: bankA.id, points: 2 },
      ]);
      expect(reordered.questions.map((item) => [item.position, item.question_id, item.points])).toEqual([
        [1, bankC.id, 1.5],
        [2, essay.id, 5],
        [3, choice.id, 3],
        [4, bankB.id, 1],
        [5, bankA.id, 2],
      ]);
      expect(reordered.total_points).toBe(built.total_points);
      // المجموع يتحدث مع كل درجة
      const reweighted = await saveQuestions(
        app,
        headers(),
        empty.id,
        reordered.questions.map((item) => ({ ...refOf(item), points: 2 })),
      );
      expect(reweighted.questions.map((item) => item.points)).toEqual([2, 2, 2, 2, 2]);
      expect(reweighted.total_points).toBe(10);
      // الحفظ التلقائي: كل حفظ مكتمل، والقراءة تعيد ما حُفظ، والمواضع متلاصقة بلا تكرار
      expect((await getTest(empty.id)).questions).toEqual(reweighted.questions);
      const positions = await pool().query("SELECT position FROM test_questions WHERE test_id = $1 ORDER BY position", [empty.id]);
      expect(positions.rows.map((row) => row.position)).toEqual([1, 2, 3, 4, 5]);
      const updates = (await auditRows(empty.id)).rows.filter((row) => row.action === "test.update").map((row) => row.meta);
      expect(updates).toEqual([
        { structure_changed: true, fields: [] },
        { structure_changed: true, fields: [] },
        { structure_changed: true, fields: [] },
      ]);
    });

    it("بنية غير صالحة تُرفض بلا أثر: تكرار، درجة غير صالحة، مرجع مجهول أو أجنبي أو غير نشط", async () => {
      const test = await createTest(app, headers(), { title_ar: "تحقق البنية", duration_min: 20 });
      await saveQuestions(app, headers(), test.id, [{ bank_question_id: bankA.id }, { bank_question_id: bankB.id }]);
      const before = (await getTest(test.id)).questions;
      const expectUnchanged = async () => expect((await getTest(test.id)).questions).toEqual(before);

      // السؤال نفسه لا يتكرر في الاختبار — من البنك ومن أسئلة الشركة
      const own = await newCompanyQuestion(app, headers());
      let details = fieldErrors(await patch(test.id, { questions: [{ bank_question_id: bankA.id }, { bank_question_id: bankB.id }, { bank_question_id: bankA.id }] }));
      expect(details.fields).toEqual(["questions.2.bank_question_id"]);
      expect(details.field_errors[0]!.message_ar).toMatch(/مضاف مسبقًا/);
      details = fieldErrors(await patch(test.id, { questions: [{ company_question_id: own.id }, { company_question_id: own.id }] }));
      expect(details.fields).toEqual(["questions.1.company_question_id"]);
      // درجة غير صالحة: صفر، سالبة، أكثر من منزلتين، فوق الحد
      for (const points of [0, -1, 1.234, 10000]) {
        details = fieldErrors(await patch(test.id, { questions: [{ bank_question_id: bankA.id, points }] }));
        expect(details.fields, `points=${points}`).toEqual(["questions.0.points"]);
        expect(details.field_errors[0]!.message_ar).toMatch(/موجب/);
      }
      // المخطط عند الحقل: بلا مصدر، أو مصدران، أو درجة نصية (الجسم لا يُحوَّل)
      expect(schemaErrors(await patch(test.id, { questions: [{ points: 2 }] }))).toEqual(["questions.0"]);
      expect(schemaErrors(await patch(test.id, { questions: [{ bank_question_id: bankA.id, company_question_id: own.id }] }))).toEqual(["questions.0"]);
      expect(schemaErrors(await patch(test.id, { questions: [{ bank_question_id: bankA.id, points: "2" }] }))).toEqual(["questions.0.points"]);
      expect(schemaErrors(await patch(test.id, { questions: "all" }))).toEqual(["questions"]);
      // مرجع غير موجود: 404 عند الحقل
      const unknown = expectError(await patch(test.id, { questions: [{ bank_question_id: randomUUID() }] }), 404, "NOT_FOUND");
      expect(unknown.details).toEqual({ fields: ["bank_question_id"] });
      details = fieldErrors(await patch(test.id, { questions: [{ company_question_id: "not-a-uuid" }] }));
      expect(details.fields).toEqual(["questions.0.company_question_id"]);
      // سؤال شركة أخرى = غير موجود، والبنية لا تتغير
      const foreignQuestion = await newCompanyQuestion(app, other.ownerJar.header());
      const foreign = expectError(
        await patch(test.id, { questions: [{ bank_question_id: bankA.id }, { company_question_id: foreignQuestion.id }] }),
        404,
        "NOT_FOUND",
      );
      expect(foreign.details).toEqual({ fields: ["company_question_id"] });
      await expectUnchanged();
      // سؤال بنك غير نشط لا يُضاف
      try {
        await pool().query("UPDATE bank_questions SET is_active = FALSE WHERE id = $1", [bankD.id]);
        const inactive = expectError(await patch(test.id, { questions: [{ bank_question_id: bankD.id }] }), 404, "NOT_FOUND");
        expect(inactive.details).toEqual({ fields: ["bank_question_id"] });
        await expectUnchanged();
      } finally {
        await pool().query("UPDATE bank_questions SET is_active = TRUE WHERE id = $1", [bankD.id]);
      }
      // إفراغ مسودة مسموح (بلا أسئلة)
      const cleared = await saveQuestions(app, headers(), test.id, []);
      expect(cleared.questions).toEqual([]);
      expect(cleared.question_count).toBe(0);
      expect(cleared.total_points).toBe(0);
    });

    it("الحد 100 سؤال في الاختبار: 100 مقبولة و101 مرفوضة عند الحقل", async () => {
      const refs = BANK_QUESTIONS.slice(0, 100).map((item) => ({ bank_question_id: item.id }));
      expect(new Set(refs.map((item) => item.bank_question_id)).size).toBe(100);
      const test = await createTest(app, headers(), { title_ar: "حد المئة", duration_min: 60 });
      const full = await saveQuestions(app, headers(), test.id, refs);
      expect(full.question_count).toBe(100);
      expect(full.total_points).toBe(100);
      expect(full.questions.map((item) => item.position)).toEqual(Array.from({ length: 100 }, (_value, index) => index + 1));

      // 101: رسالة الحد أولًا (حتى لو كان الزائد مكررًا)
      const details = fieldErrors(await patch(test.id, { questions: [...refs, { bank_question_id: refs[30]!.bank_question_id }] }));
      expect(details.fields).toEqual(["questions"]);
      expect(details.field_errors[0]!.message_ar).toMatch(/الحد الأقصى 100/);
      expect(details.field_errors[0]!.message_en).toMatch(/100 questions/i);
      // لم يتغير ما حُفظ
      expect((await getTest(test.id)).question_count).toBe(100);
    });

    it("إعادة ترتيب اختبار القالب لا تُذيب لقطاته، ومسؤول الموارد يبني وينشر", async () => {
      const created = await createTest(app, headers(), { template_id: "frontend" });
      const snapshots = created.questions.map((item) => item.question);
      const reversed = await saveQuestions(app, headers(), created.id, [...created.questions].reverse().map(refOf));
      expect(reversed.questions.every((item) => item.frozen)).toBe(true);
      expect(reversed.questions.map((item) => item.question)).toEqual([...snapshots].reverse());
      expect(reversed.questions.map((item) => item.points)).toEqual([...created.questions].reverse().map((item) => item.points));
      expect(reversed.total_points).toBe(30);

      // مسؤول الموارد: إنشاء وبناء ونشر — وسطر التدقيق باسمه
      const hr = company.hrJar.header();
      const byHr = await createTest(app, hr, { title_en: "Built by HR", duration_min: 10 });
      await saveQuestions(app, hr, byHr.id, [{ bank_question_id: bankA.id }]);
      const published = await publishTest(app, hr, byHr.id);
      expect(published.status).toBe("published");
      const hrId = (await pool().query("SELECT id FROM staff_users WHERE email = $1", [company.hrEmail])).rows[0].id;
      expect((await auditRows(byHr.id)).rows.map((row) => [row.action, row.actor_id])).toEqual([
        ["test.create", hrId],
        ["test.update", hrId],
        ["test.publish", hrId],
      ]);
    });

    it("الوصول: بلا جلسة 401، وشركة قيد التفعيل 403 على كل مسارات الاختبارات", async () => {
      const own = await createTest(app, headers(), { title_ar: "وصول", duration_min: 20 });
      const anonymous = await app.inject({ method: "GET", url: "/api/tests" });
      expect(anonymous.statusCode).toBe(401);
      expect(anonymous.json().error.code).toBe("UNAUTHORIZED");

      const blocked = await app.inject({ method: "GET", url: `/api/tests/${own.id}`, headers: pending.header() });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().error.details.reason).toBe("company_pending");
      const requests: Array<{ method: "GET" | "POST" | "PATCH"; url: string; payload?: Loose }> = [
        { method: "GET", url: "/api/tests" },
        { method: "GET", url: "/api/job-templates" },
        { method: "POST", url: "/api/tests", payload: { title_ar: "قيد التفعيل", duration_min: 20 } },
        { method: "PATCH", url: `/api/tests/${own.id}`, payload: { title_en: "Pending edit" } },
        { method: "POST", url: `/api/tests/${own.id}/publish` },
        { method: "POST", url: `/api/tests/${own.id}/archive` },
        { method: "POST", url: `/api/tests/${own.id}/copy` },
      ];
      for (const request of requests) {
        const res = await app.inject({ ...request, headers: pending.header() });
        expect(res.statusCode, `${request.method} ${request.url}`).toBe(403);
        expect(res.json().error.code, request.url).toBe("FORBIDDEN");
      }
      expect(await getTest(own.id)).toMatchObject({ status: "draft", title_en: null });
    });

    it("عزل الشركات: اختبار شركة أخرى غير موجود لكل المسارات، وقوائم كل شركة خاصة بها", async () => {
      const mine = await publishTest(
        app,
        headers(),
        (await saveQuestions(app, headers(), (await createTest(app, headers(), { title_en: "Tenant A test", duration_min: 20 })).id, [{ bank_question_id: bankA.id }])).id,
      );
      const theirs = await createTest(app, other.ownerJar.header(), { title_en: "Tenant B test", duration_min: 25 });
      const foreignHeaders = other.ownerJar.header();
      const requests: Array<{ method: "GET" | "POST" | "PATCH"; suffix?: string; payload?: Loose }> = [
        { method: "GET" },
        { method: "PATCH", payload: { title_en: "Hijacked" } },
        { method: "PATCH", payload: { questions: [] } },
        { method: "PATCH", payload: { duration_min: 90 } },
        { method: "POST", suffix: "/publish" },
        { method: "POST", suffix: "/archive" },
        { method: "POST", suffix: "/copy" },
      ];
      for (const request of requests) {
        const res = await app.inject({
          method: request.method,
          url: `/api/tests/${mine.id}${request.suffix ?? ""}`,
          headers: foreignHeaders,
          ...(request.payload ? { payload: request.payload } : {}),
        });
        expectError(res, 404, "NOT_FOUND");
      }
      // لم يتغير شيء في اختبار الشركة الأولى
      expect(await getTest(mine.id)).toEqual(mine);
      // وقائمة كل شركة لا تحوي اختبارات الأخرى
      const ids = async (h: Headers) => (await getJson<TestListResponse>(app, "/api/tests?page_size=100", h)).items.map((item) => item.id);
      expect(await ids(headers())).not.toContain(theirs.id);
      expect(await ids(foreignHeaders)).not.toContain(mine.id);
      expect(await ids(foreignHeaders)).toContain(theirs.id);
    });
  });

  describe("ضبط القواعد (US-C7)", () => {
    it("قيمة خارج المدى تُرفض فورًا عند الحقل، والمحفوظ كما كان", async () => {
      const test = await createTest(app, headers(), { title_ar: "قواعد", duration_min: 30, pass_threshold_pct: 60, attempts_allowed: 1 });
      const cases: Array<[Loose, string, RegExp]> = [
        [{ duration_min: 4 }, "duration_min", /5 إلى 180/],
        [{ duration_min: 181 }, "duration_min", /5 إلى 180/],
        [{ pass_threshold_pct: 0 }, "pass_threshold_pct", /1 إلى 100/],
        [{ pass_threshold_pct: 101 }, "pass_threshold_pct", /1 إلى 100/],
        [{ attempts_allowed: 0 }, "attempts_allowed", /1 إلى 3/],
        [{ attempts_allowed: 4 }, "attempts_allowed", /1 إلى 3/],
      ];
      for (const [body, field, pattern] of cases) {
        const details = fieldErrors(await patch(test.id, body));
        expect(details.fields, JSON.stringify(body)).toEqual([field]);
        expect(details.field_errors[0]!.message_ar).toMatch(pattern);
        expect(details.field_errors[0]!.message_en).toMatch(/from/i);
      }
      // نوع خاطئ يرفضه المخطط عند الحقل نفسه: الجسم لا يُحوَّل (نص مكان رقم، كسر مكان عدد صحيح)
      const malformed: Array<[Loose, string]> = [
        [{ duration_min: "30" }, "duration_min"],
        [{ duration_min: 2.5 }, "duration_min"],
        [{ attempts_allowed: "2" }, "attempts_allowed"],
        [{ shuffle: "yes" }, "shuffle"],
      ];
      for (const [body, field] of malformed) {
        expect(schemaErrors(await patch(test.id, body)), JSON.stringify(body)).toEqual([field]);
      }
      // القواعد المحفوظة كما كانت بعد كل رفض
      expect(await getTest(test.id)).toMatchObject({ duration_min: 30, pass_threshold_pct: 60, attempts_allowed: 1, shuffle: false });
      // حدود المدى نفسها مقبولة: 5 و180، 1 و100، 3
      expect(await patchTest(app, headers(), test.id, { duration_min: 5 })).toMatchObject({ duration_min: 5 });
      expect(await patchTest(app, headers(), test.id, { duration_min: 180 })).toMatchObject({ duration_min: 180 });
      expect(await patchTest(app, headers(), test.id, { pass_threshold_pct: 1 })).toMatchObject({ pass_threshold_pct: 1 });
      expect(await patchTest(app, headers(), test.id, { pass_threshold_pct: 100 })).toMatchObject({ pass_threshold_pct: 100 });
      expect(await patchTest(app, headers(), test.id, { attempts_allowed: 3 })).toMatchObject({ attempts_allowed: 3 });
    });

    it("تحذير الوتيرة غير حاجب: أقل من 45 ثانية للسؤال يُحذَّر ولا يُمنع النشر", async () => {
      // 20 سؤالًا في 5 دقائق = 15 ثانية للسؤال؛ 15 دقيقة = 45 (الحد نفسه لا يُحذَّر)
      const fast = await createTest(app, headers(), { template_id: "frontend", duration_min: 5 });
      expect(fast.pace).toEqual({ seconds_per_question: 15, too_fast: true });
      expect(fast.status).toBe("draft");
      const edge = await createTest(app, headers(), { template_id: "frontend", duration_min: 15 });
      expect(edge.pace).toEqual({ seconds_per_question: 45, too_fast: false });
      const published = await publishTest(app, headers(), fast.id);
      expect(published.status).toBe("published");
      expect(published.pace.too_fast).toBe(true);
      // التحذير يتحدث مع المدة وعدد الأسئلة
      expect((await patchTest(app, headers(), edge.id, { duration_min: 10 })).pace).toEqual({ seconds_per_question: 30, too_fast: true });
      expect((await saveQuestions(app, headers(), edge.id, [{ bank_question_id: bankA.id }])).pace).toEqual({ seconds_per_question: 600, too_fast: false });
    });

    it("القواعد تُحفظ كما أُرسلت، والعنوان بلغة واحدة مسموح وبلا عنوان مرفوض", async () => {
      const test = await createTest(app, headers(), { title_ar: "حفظ القواعد", duration_min: 30 });
      const saved = await patchTest(app, headers(), test.id, {
        title_en: "Rules saved",
        job_role: "محلل بيانات",
        job_role_en: "Data analyst",
        duration_min: 90,
        pass_threshold_pct: 75,
        attempts_allowed: 3,
        shuffle: true,
      });
      const rules = {
        title_ar: "حفظ القواعد",
        title_en: "Rules saved",
        job_role: "محلل بيانات",
        job_role_en: "Data analyst",
        duration_min: 90,
        pass_threshold_pct: 75,
        attempts_allowed: 3,
        shuffle: true,
      };
      expect(saved).toMatchObject(rules);
      expect(await getTest(test.id)).toMatchObject(rules);
      const updates = (await auditRows(test.id)).rows.filter((row) => row.action === "test.update").map((row) => row.meta);
      expect(updates).toEqual([
        {
          structure_changed: false,
          fields: ["title_en", "job_role", "job_role_en", "duration_min", "pass_threshold_pct", "attempts_allowed", "shuffle"],
        },
      ]);
      // لغة واحدة تكفي؛ وبلا عنوان مرفوض عند الحقلين
      expect(await patchTest(app, headers(), test.id, { title_ar: null })).toMatchObject({ title_ar: null, title_en: "Rules saved" });
      const none = fieldErrors(await patch(test.id, { title_en: null }));
      expect(none.fields).toEqual(["title_ar", "title_en"]);
      // العنوان أكثر من 200 حرف والمسمى أكثر من 120: يرفضهما المخطط عند الحقل
      expect(schemaErrors(await patch(test.id, { title_en: "x".repeat(201) }))).toEqual(["title_en"]);
      expect(schemaErrors(await patch(test.id, { job_role: "و".repeat(121) }))).toEqual(["job_role"]);
      expect(await getTest(test.id)).toMatchObject({ title_ar: null, title_en: "Rules saved", job_role: "محلل بيانات" });
    });
  });

  describe("النشر والتجميد والأرشفة (US-C8 والقاعدة 5)", () => {
    let frozen: TestDetail;

    it("نشر اختبار بلا أسئلة مرفوض برسالة عند الحقل", async () => {
      const empty = await createTest(app, headers(), { title_ar: "فارغ", duration_min: 20 });
      const details = fieldErrors(await action(empty.id, "publish"));
      expect(details.fields).toEqual(["questions"]);
      expect(details.field_errors[0]!.message_ar).toMatch(/سؤالًا واحدًا على الأقل/);
      expect((await getTest(empty.id)).status).toBe("draft");
    });

    it("النشر يملأ اللقطات ويجمّد البنية، وبيانات شاشة المراجعة متاحة قبله", async () => {
      const choice = await newCompanyQuestion(app, headers());
      const draft = await saveQuestions(
        app,
        headers(),
        (await createTest(app, headers(), { title_ar: "للنشر", title_en: "To publish", duration_min: 20, pass_threshold_pct: 65 })).id,
        [
          { bank_question_id: bankA.id, points: 2 },
          { company_question_id: choice.id, points: 4 },
          { bank_question_id: bankB.id },
        ],
      );
      // شاشة المراجعة (US-C8): الأقسام وعدد الأسئلة والمجموع والوتيرة — قبل النشر
      expect(draft.sections).toEqual(sectionCounts(draft.questions.map((item) => item.question.section)).filter((item) => item.count > 0));
      expect(draft.questions.every((item) => !item.frozen)).toBe(true);
      // 20 دقيقة لـ3 أسئلة = 400 ثانية للسؤال
      expect(draft).toMatchObject({ status: "draft", question_count: 3, total_points: 7, pace: { seconds_per_question: 400, too_fast: false } });
      expect(draft.can).toEqual(DRAFT_CAN);

      const res = await action(draft.id, "publish");
      expect(res.statusCode, res.body).toBe(200);
      const published = res.json() as TestDetail;
      expect(published.status).toBe("published");
      expect(Number.isNaN(Date.parse(published.published_at!))).toBe(false);
      expect(published.questions.map((item) => [item.question_id, item.points, item.frozen])).toEqual([
        [bankA.id, 2, true],
        [choice.id, 4, true],
        [bankB.id, 1, true],
      ]);
      // اللقطة = ما كان معروضًا في المسودة لحظة النشر
      expect(published.questions.map((item) => item.question)).toEqual(draft.questions.map((item) => item.question));
      expect(published.sections).toEqual(draft.sections);
      expect(published.can).toEqual(PUBLISHED_CAN);
      expect(published.has_attempts).toBe(false);
      const stored = await pool().query("SELECT count(*)::int AS n, count(snapshot)::int AS frozen FROM test_questions WHERE test_id = $1", [draft.id]);
      expect(stored.rows[0]).toEqual({ n: 3, frozen: 3 });
      const audits = (await auditRows(draft.id)).rows;
      expect(audits.at(-1)).toMatchObject({ action: "test.publish", actor_id: company.ownerId, meta: { question_count: 3, snapshots_filled: 3 } });
      // النشر مرة أخرى: ليس مسودة
      expect(expectError(await action(draft.id, "publish"), 409, "TEST_STATE_INVALID").details).toEqual({ reason: "not_draft", status: "published" });
      frozen = published;
    });

    it("(ج) تعديل بنية الاختبار بعد النشر مرفوض، والقواعد تبقى قابلة للتعديل حتى أول محاولة", async () => {
      const test = frozen;
      const before = (await getTest(test.id)).questions;
      const refs = before.map(refOf);
      // إضافة وحذف وإفراغ: كلها مرفوضة بالكود نفسه
      expect(expectError(await patch(test.id, { questions: [...refs, { bank_question_id: bankC.id }] }), 409, "TEST_FROZEN").details).toEqual({ test_id: test.id });
      const removed = expectError(await patch(test.id, { questions: refs.slice(1) }), 409, "TEST_FROZEN");
      expect(removed.message_ar).toMatch(/مجمّدة بعد النشر/);
      expect(removed.message_en).toMatch(/frozen after publishing/i);
      expectError(await patch(test.id, { questions: [] }), 409, "TEST_FROZEN");
      expect((await getTest(test.id)).questions).toEqual(before);

      // تعديل سؤال خاص بعده لا يغيّر الاختبار المنشور (لقطة)
      const companyQuestion = before.find((item) => item.source === "company")!;
      const edited = await app.inject({
        method: "PATCH",
        url: `/api/company-questions/${companyQuestion.question_id}`,
        headers: headers(),
        payload: {
          speciality: "frontend",
          section: "technical",
          type: "multiple_choice",
          difficulty: 3,
          title_ar: "صياغة معدَّلة بعد النشر",
          title_en: "Wording edited after publishing",
          options: [
            { id: "a", text_ar: "لا", text_en: "No" },
            { id: "b", text_ar: "نعم", text_en: "Yes" },
          ],
          correct_answer: "a",
        },
      });
      expect(edited.statusCode, edited.body).toBe(200);
      expect(await snapshotOfCompany(companyQuestion.question_id)).toMatchObject({ title_ar: "صياغة معدَّلة بعد النشر", correct_answer: "a" });
      expect((await getTest(test.id)).questions[1]!.question).toEqual(before[1]!.question);
      expect(before[1]!.question.title_ar).not.toBe("صياغة معدَّلة بعد النشر");

      // القواعد قبل أول محاولة: تُعدّل
      const editedRules = await patchTest(app, headers(), test.id, { duration_min: 45, pass_threshold_pct: 70, attempts_allowed: 2, shuffle: true, title_en: "Frozen structure" });
      expect(editedRules).toMatchObject({
        status: "published",
        duration_min: 45,
        pass_threshold_pct: 70,
        attempts_allowed: 2,
        shuffle: true,
        title_en: "Frozen structure",
        has_attempts: false,
      });
      expect(editedRules.can).toEqual(PUBLISHED_CAN);
    });

    it("بعد أول محاولة: قواعد التقييم مقفلة، والعنوان يُعدّل، والنسخة الجديدة قابلة للتعديل والنشر", async () => {
      const test = await publishTest(
        app,
        headers(),
        (
          await saveQuestions(
            app,
            headers(),
            (await createTest(app, headers(), { title_ar: "قفل", title_en: "Locked rules", duration_min: 30, pass_threshold_pct: 60, attempts_allowed: 1 })).id,
            [{ bank_question_id: bankA.id }, { bank_question_id: bankB.id, points: 2 }],
          )
        ).id,
      );
      // أول محاولة (نتيجة مصحّحة) — مسار المتقدم من معلم لاحق، فتُزرع مباشرة
      const attemptId = await seedGradedAttempt(test, 66.5, true);
      const afterAttempt = await getTest(test.id);
      expect(afterAttempt.has_attempts).toBe(true);
      expect(afterAttempt.can).toEqual({ edit_structure: false, edit_rules: false, publish: false, archive: true });
      // قواعد التقييم (المدة والنجاح والمحاولات والخلط) تتطلب نسخة جديدة
      for (const body of [{ duration_min: 60 }, { pass_threshold_pct: 80 }, { attempts_allowed: 2 }, { shuffle: true }]) {
        const error = expectError(await patch(test.id, body), 409, "TEST_LOCKED");
        expect(error.details, JSON.stringify(body)).toEqual({ test_id: test.id });
        expect(error.message_ar).toMatch(/بدأت المحاولات/);
        expect(error.message_ar).toMatch(/نسخة جديدة/);
        expect(error.message_en).toMatch(/new copy/i);
      }
      // إرسال القيمة نفسها ليس تعديلًا
      expect(await patchTest(app, headers(), test.id, { duration_min: 30, shuffle: false })).toMatchObject({ duration_min: 30, shuffle: false });
      // العنوان والمسمى الوظيفي يُعدّلان (لا يغيّران عدالة التقييم)
      const renamed = await patchTest(app, headers(), test.id, { title_en: "Renamed after attempt", job_role: "مطوّر أول", job_role_en: "Senior developer" });
      expect(renamed).toMatchObject({ title_en: "Renamed after attempt", job_role: "مطوّر أول", job_role_en: "Senior developer", duration_min: 30, pass_threshold_pct: 60, attempts_allowed: 1, shuffle: false });

      // النسخة: مسودة بنفس البنية واللقطات والقواعد
      const copyRes = await action(test.id, "copy");
      expect(copyRes.statusCode, copyRes.body).toBe(201);
      const copy = copyRes.json() as TestDetail;
      expect(copy.id).not.toBe(test.id);
      expect(copy).toMatchObject({
        status: "draft",
        published_at: null,
        title_ar: "قفل",
        title_en: "Renamed after attempt",
        duration_min: 30,
        pass_threshold_pct: 60,
        attempts_allowed: 1,
        shuffle: false,
        question_count: 2,
        total_points: 3,
        has_attempts: false,
      });
      expect(copy.can).toEqual(DRAFT_CAN);
      expect(copy.questions.map(shape)).toEqual(afterAttempt.questions.map(shape));
      expect((await auditRows(copy.id)).rows).toEqual([{ action: "test.copy", actor_id: company.ownerId, meta: { source_id: test.id } }]);
      // النسخة تُعدّل بلا قفل — والأصل لم يتغير
      const editedCopy = await patchTest(app, headers(), copy.id, { duration_min: 70, pass_threshold_pct: 90 });
      expect(editedCopy).toMatchObject({ duration_min: 70, pass_threshold_pct: 90 });
      expect(await patchTest(app, headers(), copy.id, { questions: [{ bank_question_id: bankA.id }] })).toMatchObject({ question_count: 1 });
      expect(await getTest(test.id)).toMatchObject({ duration_min: 30, pass_threshold_pct: 60, question_count: 2, has_attempts: true });
      // النسخة تُنشر مستقلة
      const publishedCopy = await publishTest(app, headers(), copy.id);
      expect(publishedCopy.status).toBe("published");
      expect(publishedCopy.published_at).not.toBe((await getTest(test.id)).published_at);
      // النتيجة الأصلية باقية كما كانت
      const attempt = await pool().query("SELECT status, final_score_pct::float8 AS score, is_passed FROM attempts WHERE id = $1", [attemptId]);
      expect(attempt.rows[0]).toEqual({ status: "graded", score: 66.5, is_passed: true });
    });

    it("(هـ) الأرشفة توقف روابط الاختبار ودعواته وتُبقي نتائجه ظاهرة", async () => {
      const choice = await newCompanyQuestion(app, headers());
      const test = await publishTest(
        app,
        headers(),
        (
          await saveQuestions(
            app,
            headers(),
            (await createTest(app, headers(), { title_ar: "للأرشفة", title_en: "To archive", duration_min: 25 })).id,
            [{ bank_question_id: bankA.id }, { bank_question_id: bankB.id, points: 2 }, { company_question_id: choice.id, points: 3 }],
          )
        ).id,
      );
      const before = await getTest(test.id);
      // نتيجة ظاهرة + دعوات بأحوال مختلفة + رابطان (أحدهما موقوف سابقًا)
      const attemptId = await seedGradedAttempt(test, 66.67, true);
      const invitations: Record<InvitationStatus, string> = {
        sent: await seedInvitation(test.id, "sent"),
        opened: await seedInvitation(test.id, "opened"),
        completed: await seedInvitation(test.id, "completed"),
        expired: await seedInvitation(test.id, "expired"),
      };
      const link = async (paused: boolean) => {
        seeded += 1;
        const row = await pool().query(
          `INSERT INTO test_links (company_id, test_id, token_hash, max_uses, expires_at, is_paused, created_by)
           VALUES ($1, $2, $3, 20, now() + interval '7 days', $4, $5) RETURNING id`,
          [company.companyId, test.id, tokenHash("link"), paused, company.ownerId],
        );
        return row.rows[0].id as string;
      };
      const activeLink = await link(false);
      const pausedLink = await link(true);

      const res = await action(test.id, "archive");
      expect(res.statusCode, res.body).toBe(200);
      const archived = res.json() as TestDetail;
      expect(archived.status).toBe("archived");
      expect(archived.published_at).toBe(before.published_at);
      expect(archived.can).toEqual(ARCHIVED_CAN);
      expect(archived.has_attempts).toBe(true);
      expect(archived.questions).toEqual(before.questions);
      expect(archived.total_points).toBe(before.total_points);

      // كل الروابط موقوفة، والدعوات الجارية منتهية، والمكتملة والمنتهية كما هي
      const links = await pool().query("SELECT id, is_paused FROM test_links WHERE test_id = $1 ORDER BY created_at", [test.id]);
      expect(links.rows.map((row) => [row.id, row.is_paused])).toEqual([
        [activeLink, true],
        [pausedLink, true],
      ]);
      const invitationRows = await pool().query("SELECT id, status FROM invitations WHERE id = ANY($1::uuid[])", [Object.values(invitations)]);
      expect(
        Object.fromEntries(invitationRows.rows.map((row) => [row.id, row.status])),
      ).toEqual({
        [invitations.sent]: "expired",
        [invitations.opened]: "expired",
        [invitations.completed]: "completed",
        [invitations.expired]: "expired",
      });

      // النتائج باقية ظاهرة: المحاولة ودرجتها كما كانت
      const attempt = await pool().query("SELECT status, final_score_pct::float8 AS score, is_passed FROM attempts WHERE id = $1", [attemptId]);
      expect(attempt.rows[0]).toEqual({ status: "graded", score: 66.67, is_passed: true });
      expect((await pool().query("SELECT count(*)::int AS n FROM attempts WHERE test_id = $1", [test.id])).rows[0].n).toBe(1);
      expect((await auditRows(test.id)).rows.at(-1)).toMatchObject({
        action: "test.archive",
        actor_id: company.ownerId,
        meta: { paused_links: 1, expired_invitations: 2 },
      });

      // بعد الأرشفة: لا تعديل ولا نشر ولا إعادة أرشفة
      for (const body of [{ title_en: "Nope" }, { duration_min: 60 }, { questions: [] }]) {
        expect(expectError(await patch(test.id, body), 409, "TEST_STATE_INVALID").details).toEqual({ reason: "archived" });
      }
      expect(expectError(await action(test.id, "publish"), 409, "TEST_STATE_INVALID").details).toEqual({ reason: "not_draft", status: "archived" });
      expect(expectError(await action(test.id, "archive"), 409, "TEST_STATE_INVALID").details).toEqual({ reason: "not_published", status: "archived" });
      // أرشفة مسودة مرفوضة
      const draft = await createTest(app, headers(), { title_ar: "مسودة للأرشفة", duration_min: 20 });
      expect(expectError(await action(draft.id, "archive"), 409, "TEST_STATE_INVALID").details).toEqual({ reason: "not_published", status: "draft" });
      // نسخة من المؤرشف: مسودة جديدة بنفس لقطاته (والمؤرشف كما هو)
      const copyRes = await action(test.id, "copy");
      expect(copyRes.statusCode, copyRes.body).toBe(201);
      const copy = copyRes.json() as TestDetail;
      expect(copy.status).toBe("draft");
      expect(copy.questions.map(shape)).toEqual(before.questions.map(shape));
      expect(await getTest(test.id)).toEqual(archived);
    });

    it("قائمة الاختبارات: خاصة بالشركة، أحدثها أولًا، وترقيمها وفلتر حالتها", async () => {
      const list = async (query: Record<string, string> = {}, h: Headers = headers()) =>
        getJson<TestListResponse>(app, `/api/tests?${new URLSearchParams(query)}`, h);
      // أحدثها أولًا
      const fresh = await createTest(app, headers(), { title_ar: "الأحدث", duration_min: 20 });
      const own = (
        await pool().query(
          "SELECT t.id, t.status, (SELECT count(*)::int FROM test_questions tq WHERE tq.test_id = t.id) AS n FROM tests t WHERE company_id = $1",
          [company.companyId],
        )
      ).rows;
      const all = await list();
      expect(all).toMatchObject({ page: 1, page_size: 20, total: own.length, total_pages: Math.ceil(own.length / 20) });
      expect(all.items).toHaveLength(Math.min(20, own.length));
      expect(all.items[0]).toMatchObject({ id: fresh.id, title_ar: "الأحدث", status: "draft", question_count: 0 });
      for (const item of all.items) {
        const row = own.find((candidate) => candidate.id === item.id)!;
        expect(item.status).toBe(row.status);
        expect(item.question_count).toBe(row.n);
      }
      // فلتر الحالة
      for (const status of ["draft", "published", "archived"] as const) {
        const filtered = await list({ status });
        expect(filtered.items.length).toBeGreaterThan(0);
        expect(filtered.items.every((item) => item.status === status)).toBe(true);
        expect(filtered.total).toBe(own.filter((row) => status === row.status).length);
      }
      // الترقيم
      const paged = await list({ page_size: "1" });
      expect(paged.items).toHaveLength(1);
      expect(paged.total).toBe(own.length);
      expect(paged.total_pages).toBe(own.length);
      expect(schemaErrors(await app.inject({ method: "GET", url: "/api/tests?status=weird", headers: headers() }))).toEqual(["status"]);
      // لا اختبار لشركة أخرى في قائمتي
      const foreigners = (await pool().query("SELECT id FROM tests WHERE company_id = $1", [other.companyId])).rows.map((row) => row.id);
      const mineIds = new Set((await list({ page_size: "100" })).items.map((row) => row.id));
      expect(foreigners.length).toBeGreaterThan(0);
      expect(foreigners.some((id) => mineIds.has(id))).toBe(false);
    });
  });
});
