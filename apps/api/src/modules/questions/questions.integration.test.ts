import { tmpdir } from "node:os";
import { BANK_QUESTIONS } from "@qiyas/bank";
import type { FieldErrorsDetails, QuestionListResponse, QuestionShape, QuestionView, TestDetail } from "@qiyas/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app/createApp.js";
import { setupCompany, setupPendingCompany, type TestCompany } from "../../testing/company.js";
import { createTest, newCompanyQuestion, publishTest, saveQuestions } from "../../testing/m2.js";
import { seedBank } from "./bank-seed.js";

/** بنك الأسئلة المشترك (US-C3) والأسئلة الخاصة (US-C4 والقاعدة 4) على قاعدة حقيقية بعد البذر. */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Query = Record<string, string | number>;

const toQuery = (query: Record<string, unknown>): Record<string, string> => Object.fromEntries(Object.entries(query).map(([key, value]) => [key, String(value)]));

/** أطول كلمة ترد في عدد محدود من الأسئلة (1–15): تميّز البحث النصي بلا هشاشة عند تعديل المحتوى. */
function rareTerm(texts: string[], pattern: RegExp): string {
  const frequency = new Map<string, number>();
  for (const text of texts) {
    for (const word of new Set(text.match(pattern) ?? [])) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  }
  const candidates = [...frequency.entries()].filter(([, count]) => count >= 1 && count <= 15).sort((a, b) => b[0].length - a[0].length);
  expect(candidates.length).toBeGreaterThan(0);
  return candidates[0][0];
}

describe.skipIf(!url)("بنك الأسئلة والأسئلة الخاصة (US-C3 وUS-C4)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let pending: Awaited<ReturnType<typeof setupPendingCompany>>;

  const headers = () => company.ownerJar.header();

  const list = async (path: string, query: Query = {}, h?: Record<string, string>): Promise<QuestionListResponse> => {
    // قيم الاستعلام نصية كما تصل في الرابط فعلًا
    const res = await app.inject({ method: "GET", url: path, headers: h ?? headers(), query: toQuery(query) });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as QuestionListResponse;
  };
  const bankList = (query: Query = {}, h?: Record<string, string>) => list("/api/bank-questions", query, h);
  const ownList = (query: Query = {}, h?: Record<string, string>) => list("/api/company-questions", query, h);

  const post = async (payload: Record<string, unknown>, h?: Record<string, string>): Promise<InjectResult> =>
    app.inject({ method: "POST", url: "/api/company-questions", headers: h ?? headers(), payload });

  /** خطأ 400 بالكود الموحد وتفاصيل حقوله — رسالة عربية وإنجليزية لكل حقل. */
  const fieldErrors = (res: InjectResult): FieldErrorsDetails => {
    expect(res.statusCode, res.body).toBe(400);
    const body = res.json();
    expect(body.error.code, res.body).toBe("VALIDATION");
    const details = body.error.details as FieldErrorsDetails;
    // تفاصيل على مستوى الحقل (وليس خطأ مخطط على مستوى المسار): وإلا فالتقرير يبين الجسد كاملًا
    expect(Array.isArray(details?.field_errors), res.body).toBe(true);
    for (const issue of details.field_errors) {
      expect(issue.message_ar.trim().length).toBeGreaterThan(0);
      expect(issue.message_en.trim().length).toBeGreaterThan(0);
    }
    return details;
  };

  const choiceQuestion = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    speciality: "frontend",
    section: "technical",
    type: "multiple_choice",
    difficulty: 2,
    title_ar: "ما ناتج 2 + 2؟",
    title_en: "What is 2 + 2?",
    options: [
      { id: "a", text_ar: "3", text_en: "3" },
      { id: "b", text_ar: "4", text_en: "4" },
      { id: "c", text_ar: "5", text_en: "5" },
    ],
    correct_answer: "b",
    ...overrides,
  });

  const essay = {
    speciality: "sales",
    section: "behavioral",
    type: "short_essay",
    difficulty: 1,
    title_ar: "صف موقفًا أقنع فيه عميلًا مترددًا.",
    title_en: "Describe a situation where you convinced a hesitant customer.",
  };

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-m2-questions-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    // الشرط المسبق: البنك مبذور بالمحتوى الإصداري (رفع فعلّي لا يكرّر الصفوف)
    const seeded = await seedBank(app.pgPool!);
    expect(seeded.counts.reduce((sum, row) => sum + row.total, 0)).toBe(BANK_QUESTIONS.length);
    company = await setupCompany(app, stamp, "bank-questions");
    pending = await setupPendingCompany(app, stamp, "bank-questions");
  });

  afterAll(async () => {
    await app?.close();
  });

  describe("تصفح بنك الأسئلة (US-C3)", () => {
    it("القائمة مرقمة بصفحات من 20 سؤالًا، والصفحات تغطي البنك كله مرة واحدة بلا تكرار", async () => {
      const first = await bankList();
      expect(first.page).toBe(1);
      expect(first.page_size).toBe(20);
      expect(first.total).toBe(BANK_QUESTIONS.length);
      expect(first.total_pages).toBe(Math.ceil(BANK_QUESTIONS.length / 20));
      expect(first.items).toHaveLength(20);

      // تغطية البنك كله (20,000 سؤال) بصفحات من 100 حتى تبقى التغطية كاملة في زون معقول
      const PAGE = 100;
      const pages = Math.ceil(BANK_QUESTIONS.length / PAGE);
      const seen = new Set<string>();
      for (let page = 1; page <= pages; page += 1) {
        const res = await bankList({ page, page_size: PAGE });
        expect(res.total).toBe(first.total);
        expect(res.total_pages).toBe(pages);
        for (const item of res.items) {
          expect(seen.has(item.id), `سؤال مكرر بين الصفحات: ${item.id}`).toBe(false);
          seen.add(item.id);
        }
      }
      expect(seen.size).toBe(BANK_QUESTIONS.length);
      expect(BANK_QUESTIONS.filter((item) => !seen.has(item.id))).toEqual([]);
      const last = await bankList({ page: pages, page_size: PAGE });
      expect(last.items).toHaveLength(BANK_QUESTIONS.length - PAGE * (pages - 1));
    });

    it("معاينة السؤال تعرض نسختيه وجوابه الصحيح وصعوبته وقسمه — مطابقة لمحتوى البنك", async () => {
      const byId = new Map(BANK_QUESTIONS.map((item) => [item.id, item.shape]));
      for (let page = 1; page <= Math.ceil(BANK_QUESTIONS.length / 100); page += 1) {
        for (const item of (await bankList({ page, page_size: 100 })).items) {
          const shape = byId.get(item.id) as QuestionShape;
          expect(item).toEqual({
            id: item.id,
            source: "bank",
            type: shape.type,
            speciality: shape.speciality,
            section: shape.section,
            title_ar: shape.title_ar,
            title_en: shape.title_en,
            options: shape.options,
            correct_answer: shape.correct_answer,
            difficulty: shape.difficulty,
            max_answer_chars: shape.type === "short_essay" ? 500 : null,
            // (خطة التنفيذ 7.1) حقول الشرح والموضوع والإجابة النموذجية والمعايير واللغة تُعاد كما في البنك
            topic: shape.topic ?? null,
            rationale: shape.rationale ?? null,
            model_answer: shape.model_answer ?? null,
            rubric: shape.rubric ?? null,
            language: shape.language ?? null,
            missing_field: null,
          });
        }
      }
    });

    it("الفلاتر الخمسة: التخصص والقسم والنوع والصعوبة ولغة الصياغة — بمطابقة محتوى البنك", async () => {
      const cases: Array<{ query: Query; match: (shape: QuestionShape) => boolean }> = [
        { query: { speciality: "support" }, match: (shape) => shape.speciality === "support" },
        { query: { speciality: "sales", section: "technical" }, match: (shape) => shape.speciality === "sales" && shape.section === "technical" },
        // الحالات الواسعة تُقيَّد بتخصص واحد حتى لا تمسح البنك كله (20,000) في كل صفحة — الدلالة نفسها
        { query: { speciality: "network", type: "true_false" }, match: (shape) => shape.speciality === "network" && shape.type === "true_false" },
        { query: { speciality: "network", section: "behavioral", type: "work_scenario" }, match: (shape) => shape.speciality === "network" && shape.section === "behavioral" && shape.type === "work_scenario" },
        { query: { speciality: "soc", difficulty: 3 }, match: (shape) => shape.speciality === "soc" && shape.difficulty === 3 },
        { query: { speciality: "soc", lang: "ar" }, match: (shape) => shape.speciality === "soc" && shape.title_ar !== null },
        { query: { speciality: "soc", lang: "en" }, match: (shape) => shape.speciality === "soc" && shape.title_en !== null },
        { query: { speciality: "soc", lang: "both" }, match: (shape) => shape.speciality === "soc" && shape.title_ar !== null && shape.title_en !== null },
        {
          query: { speciality: "frontend", section: "technical", type: "multiple_choice", difficulty: 2, lang: "both" },
          match: (shape) => shape.speciality === "frontend" && shape.section === "technical" && shape.type === "multiple_choice" && shape.difficulty === 2,
        },
      ];
      for (const testCase of cases) {
        const res = await bankList({ ...testCase.query, page_size: 100 });
        const expected = BANK_QUESTIONS.filter((item) => testCase.match(item.shape));
        expect(res.total, JSON.stringify(testCase.query)).toBe(expected.length);
        // تُجلب كل النتائج صفحة صفحة حتى تتطابق الأعداد وإن تجاوزت 20
        const ids = [...res.items.map((item) => item.id)];
        for (let page = 2; page <= res.total_pages; page += 1) ids.push(...(await bankList({ ...testCase.query, page, page_size: 100 })).items.map((item) => item.id));
        expect([...ids].sort(), JSON.stringify(testCase.query)).toEqual(expected.map((item) => item.id).sort());
      }
    });

    it("البحث النصي يعمل على الصياغة العربية والإنجليزية معًا", async () => {
      const arabic = rareTerm(
        BANK_QUESTIONS.map((item) => item.shape.title_ar ?? ""),
        /[\u0600-\u06FF]{5,}/g,
      );
      const arabicResult = await bankList({ q: arabic });
      const arabicExpected = BANK_QUESTIONS.filter((item) => (item.shape.title_ar ?? "").includes(arabic) || (item.shape.title_en ?? "").includes(arabic));
      expect(arabicExpected.length).toBeGreaterThan(0);
      expect(arabicResult.total).toBe(arabicExpected.length);
      // كل نتيجة جاءت من الصياغة العربية (لا حروف عربية في الصياغة الإنجليزية)
      for (const item of arabicResult.items) expect(item.title_ar).toContain(arabic);

      const english = rareTerm(
        BANK_QUESTIONS.map((item) => item.shape.title_en ?? ""),
        /[A-Za-z]{6,}/g,
      ).toLowerCase();
      const englishResult = await bankList({ q: english });
      const englishExpected = BANK_QUESTIONS.filter(
        (item) => (item.shape.title_en ?? "").toLowerCase().includes(english) || (item.shape.title_ar ?? "").toLowerCase().includes(english),
      );
      expect(englishExpected.length).toBeGreaterThan(0);
      expect(englishResult.total).toBe(englishExpected.length);
      // وكل نتيجة هنا جاءت من الصياغة الإنجليزية (لا حروف لاتينية في الصياغة العربية)
      for (const item of englishResult.items) expect(item.title_en?.toLowerCase()).toContain(english);

      // مصطلح إنجليزي بحروف كبيرة يُعثر عليه كذلك (البحث لا يفرّق الحالة)
      expect((await bankList({ q: english.toUpperCase() })).total).toBe(englishExpected.length);
    });

    it("البحث نصي لا نمطي: علامتا % و_ تُطابقان نفسيهما لا أي نص", async () => {
      for (const literal of ["%", "_"]) {
        const expected = BANK_QUESTIONS.filter(
          (item) => (item.shape.title_ar ?? "").includes(literal) || (item.shape.title_en ?? "").includes(literal),
        ).length;
        expect((await bankList({ q: literal })).total).toBe(expected);
      }
      // لو غُفِلت العلامة لَطابقت كل سطر
      expect((await bankList({ q: "%" })).total).toBeLessThan(BANK_QUESTIONS.length);
    });

    it("حجم الصفحة وصفحة خارج المدى وحدود المخطط", async () => {
      const size = await bankList({ page_size: 100 });
      expect(size.items).toHaveLength(100);
      expect(size.total_pages).toBe(Math.ceil(BANK_QUESTIONS.length / 100));
      const beyond = await bankList({ page: 99_999 });
      expect(beyond.items).toEqual([]);
      expect(beyond.total).toBe(BANK_QUESTIONS.length);

      for (const query of [{ difficulty: 9 }, { speciality: "design" }, { lang: "fr" }, { page: 0 }, { page_size: 101 }, { q: "x".repeat(201) }]) {
        const res = await app.inject({ method: "GET", url: "/api/bank-questions", headers: headers(), query: toQuery(query) });
        expect(res.statusCode, JSON.stringify(query)).toBe(400);
        expect(res.json().error.code).toBe("VALIDATION");
      }
      // معامل مجهول في الرابط يُهمل ولا يُرفض الطلب (سلوك Fastify الافتراضي: إزالة الإضافات)
      expect((await bankList({ unknown: "x" })).total).toBe(BANK_QUESTIONS.length);
    });

    it("سؤال غير نشط في القاعدة لا يظهر في البنك", async () => {
      const sample = BANK_QUESTIONS[0];
      const ofSpeciality = BANK_QUESTIONS.filter((item) => item.shape.speciality === sample.shape.speciality).length;
      try {
        await app.pgPool!.query("UPDATE bank_questions SET is_active = FALSE WHERE id = $1", [sample.id]);
        const res = await bankList({ speciality: sample.shape.speciality });
        expect(res.total).toBe(ofSpeciality - 1);
        expect(res.items.some((item) => item.id === sample.id)).toBe(false);
      } finally {
        await app.pgPool!.query("UPDATE bank_questions SET is_active = TRUE WHERE id = $1", [sample.id]);
      }
      expect((await bankList()).total).toBe(BANK_QUESTIONS.length);
    });

    it("الوصول: بلا جلسة 401، وشركة قيد التفعيل 403، ومسؤول الموارد يرى البنك", async () => {
      const anonymous = await app.inject({ method: "GET", url: "/api/bank-questions" });
      expect(anonymous.statusCode).toBe(401);
      const blocked = await app.inject({ method: "GET", url: "/api/bank-questions", headers: pending.header() });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().error.details.reason).toBe("company_pending");
      expect((await bankList({}, company.hrJar.header())).total).toBe(BANK_QUESTIONS.length);
    });
  });

  describe("الأسئلة الخاصة (US-C4 والقاعدة 4)", () => {
    it("إنشاء سؤال خاص بكل نوع من الأنواع الأربعة، مع سطر تدقيق لكل إنشاء", async () => {
      const scenario = {
        speciality: "support",
        section: "behavioral",
        type: "work_scenario",
        difficulty: 3,
        title_ar: "عميل غاضب يهدد بإلغاء اشتراكه؛ ما أول ما تفعله؟",
        title_en: "An angry customer threatens to cancel; what is your first step?",
        options: [
          { id: "a", text_ar: "أعتذر وأعيد صياغة مشكلته", text_en: "Apologize and restate the problem" },
          { id: "b", text_ar: "أنقل الحديث لزميل", text_en: "Transfer to a colleague" },
        ],
        correct_answer: "a",
      };
      const boolean = {
        speciality: "frontend",
        section: "logical",
        type: "true_false",
        difficulty: 2,
        title_ar: "مجموع عددين فرديين فردي.",
        title_en: "The sum of two odd numbers is odd.",
        correct_answer: false,
      };

      const created: QuestionView[] = [];
      for (const payload of [choiceQuestion(), scenario, boolean, essay]) {
        const res = await post(payload);
        expect(res.statusCode, res.body).toBe(201);
        created.push(res.json());
      }

      const [mc, work, tf, short] = created;
      for (const view of created) {
        expect(view.source).toBe("company");
        expect(view.missing_field).toBeNull();
        expect(view.is_used_in_published).toBe(false);
      }
      expect(mc.options?.map((option) => option.id)).toEqual(["a", "b", "c"]);
      expect(mc.correct_answer).toBe("b");
      expect(mc.max_answer_chars).toBeNull();
      expect(work.type).toBe("work_scenario");
      expect(work.correct_answer).toBe("a");
      expect(tf.correct_answer).toBe(false);
      expect(short.options).toBeNull();
      expect(short.correct_answer).toBeNull();
      expect(short.max_answer_chars).toBe(500);

      const saved = await app.pgPool!.query(
        "SELECT id, type, options, correct_answer, difficulty FROM company_questions WHERE company_id = $1 AND id = ANY($2::uuid[])",
        [company.companyId, created.map((view) => view.id)],
      );
      expect(saved.rowCount).toBe(4);
      expect(saved.rows.find((row) => row.type === "short_essay")).toMatchObject({ options: null, correct_answer: null });
      const audits = await app.pgPool!.query(
        "SELECT entity_id FROM audit_log WHERE company_id = $1 AND action = 'question.create' AND entity = 'company_question' AND entity_id = ANY($2::uuid[])",
        [company.companyId, created.map((view) => view.id)],
      );
      expect(audits.rowCount).toBe(4);
    });

    it("حقلا الصياغة عربي وإنجليزي؛ سؤال بلغة واحدة يُقبل مع وسم «ينقص حقل»", async () => {
      const arabicOnly = await post(choiceQuestion({ title_en: null }));
      expect(arabicOnly.statusCode, arabicOnly.body).toBe(201);
      expect(arabicOnly.json().missing_field).toBe("title_en");
      expect(arabicOnly.json().title_en).toBeNull();

      const englishOnly = await post(choiceQuestion({ title_ar: null }));
      expect(englishOnly.statusCode).toBe(201);
      expect(englishOnly.json().missing_field).toBe("title_ar");

      const audit = await app.pgPool!.query(
        "SELECT meta->>'missing_field' AS missing FROM audit_log WHERE action = 'question.create' AND entity_id = $1",
        [englishOnly.json().id],
      );
      expect(audit.rows[0].missing).toBe("title_ar");

      // فلاتر لغة الصياغة على أسئلة الشركة: من أسئلة «2 + 2» الثلاثة — بلغتين، وعربية فقط، وإنجليزية فقط
      expect((await ownList({ q: "2 + 2", lang: "both" })).total).toBe(1);
      expect((await ownList({ q: "2 + 2", lang: "ar" })).total).toBe(2);
      expect((await ownList({ q: "2 + 2", lang: "en" })).total).toBe(2);
      expect((await ownList({ q: "2 + 2", speciality: "frontend", section: "technical", type: "multiple_choice", difficulty: 2 })).total).toBe(3);
    });

    it("الأنواع الموضوعية: الإجابة الصحيحة إلزامية، وعدد الخيارات من 2 إلى 5، والصعوبة من 1 إلى 3", async () => {
      const cases: Array<{ payload: Record<string, unknown>; field: string }> = [
        { payload: choiceQuestion({ options: [{ id: "a", text_ar: "3", text_en: "3" }] }), field: "options" },
        {
          payload: choiceQuestion({
            options: Array.from({ length: 6 }, (_value, index) => ({ id: `o${index}`, text_ar: `${index}`, text_en: `${index}` })),
            correct_answer: "o0",
          }),
          field: "options",
        },
        { payload: choiceQuestion({ correct_answer: "z" }), field: "correct_answer" },
        { payload: choiceQuestion({ correct_answer: null }), field: "correct_answer" },
        { payload: { ...essay, type: "true_false", correct_answer: "true" }, field: "correct_answer" },
        { payload: choiceQuestion({ difficulty: 7 }), field: "difficulty" },
        { payload: choiceQuestion({ difficulty: 0 }), field: "difficulty" },
        { payload: choiceQuestion({ options: [{ id: "a", text_ar: "", text_en: null }, { id: "b", text_ar: "4", text_en: "4" }] }), field: "options.0.text_ar" },
        {
          payload: choiceQuestion({ options: [{ id: "a", text_ar: "3", text_en: "3" }, { id: "a", text_ar: "4", text_en: "4" }], correct_answer: "a" }),
          field: "options.1.id",
        },
      ];
      for (const testCase of cases) {
        const res = await post(testCase.payload);
        const details = fieldErrors(res);
        expect(details.fields, `${testCase.field}: ${res.body}`).toContain(testCase.field);
      }
      const noText = fieldErrors(await post(choiceQuestion({ title_ar: "  ", title_en: null })));
      expect(noText.fields).toEqual(["title_ar", "title_en"]);
    });

    it("المخطط يرفض الأنواع غير المعروفة والحقول المفقودة قبل الخدمة", async () => {
      const cases: Array<{ payload: Record<string, unknown>; field: string }> = [
        { payload: { ...choiceQuestion(), type: "fill_blank" }, field: "type" },
        { payload: { ...choiceQuestion(), speciality: "design" }, field: "speciality" },
        { payload: { ...choiceQuestion(), options: "a" }, field: "options" },
        { payload: { speciality: "frontend", section: "technical", type: "true_false" }, field: "difficulty" },
        { payload: { speciality: "frontend", type: "true_false", difficulty: 2 }, field: "section" },
      ];
      for (const testCase of cases) {
        const res = await post(testCase.payload);
        expect(res.statusCode, res.body).toBe(400);
        expect(res.json().error.code).toBe("VALIDATION");
        expect(res.json().error.details.fields, res.body).toContain(testCase.field);
      }
    });

    it("قراءة سؤال وتعديله؛ تعديل النوع يعيد شكله (اختيارات سابقة تُسقط)", async () => {
      const created = await newCompanyQuestion(app, headers());
      const read = await app.inject({ method: "GET", url: `/api/company-questions/${created.id}`, headers: headers() });
      expect(read.statusCode).toBe(200);
      expect(read.json()).toEqual(created);

      const patched = await app.inject({ method: "PATCH", url: `/api/company-questions/${created.id}`, headers: headers(), payload: essay });
      expect(patched.statusCode, patched.body).toBe(200);
      expect(patched.json()).toEqual({
        id: created.id,
        source: "company",
        type: "short_essay",
        speciality: "sales",
        section: "behavioral",
        title_ar: essay.title_ar,
        title_en: essay.title_en,
        options: null,
        correct_answer: null,
        difficulty: 1,
        max_answer_chars: 500,
        topic: null,
        rationale: null,
        model_answer: null,
        rubric: null,
        language: null,
        missing_field: null,
        is_used_in_published: false,
      });

      const stored = await app.pgPool!.query("SELECT type, options, correct_answer FROM company_questions WHERE id = $1", [created.id]);
      expect(stored.rows[0]).toEqual({ type: "short_essay", options: null, correct_answer: null });
      const audits = await app.pgPool!.query("SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY created_at", [created.id]);
      expect(audits.rows.map((row) => row.action)).toEqual(["question.create", "question.update"]);

      // معرف غير صالح أو غير موجود = 404 للقراءة والتعديل والحذف
      for (const method of ["GET", "PATCH", "DELETE"] as const) {
        for (const id of ["not-a-uuid", "11111111-1111-4111-8111-111111111111"]) {
          const res = await app.inject({ method, url: `/api/company-questions/${id}`, headers: headers(), ...(method === "PATCH" ? { payload: essay } : {}) });
          expect(res.statusCode, `${method} ${id}`).toBe(404);
          expect(res.json().error.code).toBe("NOT_FOUND");
        }
      }
    });

    it("قائمة أسئلة الشركة: أحدثها أولًا، بفلاترها وترقيمها", async () => {
      const first = await ownList();
      expect(first.page_size).toBe(20);
      expect(first.items.every((item) => item.source === "company")).toBe(true);
      // كل الصفوف في القاعدة لشركة المتصل
      const count = await app.pgPool!.query("SELECT count(*)::int AS n FROM company_questions WHERE company_id = $1", [company.companyId]);
      expect(first.total).toBe(count.rows[0].n);
      expect(first.total_pages).toBe(Math.ceil(count.rows[0].n / 20));
      const created = await app.pgPool!.query("SELECT id FROM company_questions WHERE company_id = $1 ORDER BY created_at DESC, id", [company.companyId]);
      expect(first.items.map((item) => item.id)).toEqual(created.rows.slice(0, 20).map((row) => row.id));

      const essays = await ownList({ type: "short_essay" });
      expect(essays.total).toBe(2);
      expect(essays.items.every((item) => item.type === "short_essay" && item.section === "behavioral" && item.speciality === "sales")).toBe(true);
      const hard = await ownList({ difficulty: 3 });
      expect(hard.total).toBe(1);
      expect(hard.items[0].type).toBe("work_scenario");
      const size = await ownList({ page_size: 1 });
      expect(size.items).toHaveLength(1);
      expect(size.total).toBe(first.total);
    });

    it("الوصول: بلا جلسة 401، وشركة قيد التفعيل 403، ومسؤول الموارد ينشئ ويعرض", async () => {
      const anonymous = await app.inject({ method: "POST", url: "/api/company-questions", payload: essay });
      expect(anonymous.statusCode).toBe(401);
      const blocked = await app.inject({ method: "POST", url: "/api/company-questions", headers: pending.header(), payload: essay });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json().error.details.reason).toBe("company_pending");
      const hr = company.hrJar.header();
      const byHr = await post(essay, hr);
      expect(byHr.statusCode, byHr.body).toBe(201);
      expect((await ownList({}, hr)).total).toBe(await ownList().then((res) => res.total));
    });

    it("(د) حذف سؤال مستخدم في اختبار منشور مرفوض برسالة تشرح السبب، وعليه وسم «مستخدم»", async () => {
      const used = await newCompanyQuestion(app, headers());
      const spare = await newCompanyQuestion(app, headers());
      const test = await saveQuestions(
        app,
        headers(),
        (await createTest(app, headers(), { title_ar: "اختبار وسم مستخدم", duration_min: 20 })).id,
        [{ company_question_id: used.id }, { company_question_id: spare.id }],
      );
      expect(test.questions.map((item) => item.frozen)).toEqual([false, false]);
      // قبل النشر: لا وسم «مستخدم» (مسودة)
      expect((await ownList({ q: "let وvar" })).items.every((item) => item.is_used_in_published === false)).toBe(true);

      await publishTest(app, headers(), test.id);
      const listed = (await ownList({ q: "let وvar" })).items;
      expect(listed.find((item) => item.id === used.id)?.is_used_in_published).toBe(true);

      const res = await app.inject({ method: "DELETE", url: `/api/company-questions/${used.id}`, headers: headers() });
      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.error.code).toBe("QUESTION_IN_USE");
      // رسالة واضحة تشرح السبب باللغتين، وتفاصيل بلا بيانات شخصية
      expect(body.error.message_ar).toMatch(/مستخدم في اختبار منشور/);
      expect(body.error.message_en).toMatch(/published test/i);
      expect(body.error.details).toEqual({ question_id: used.id, test_id: test.id });
      // السؤال باقٍ كما هو
      const still = await app.inject({ method: "GET", url: `/api/company-questions/${used.id}`, headers: headers() });
      expect(still.statusCode).toBe(200);
      expect(still.json()).toEqual(listed.find((item) => item.id === used.id));

      // الأرشفة لا تحرّر السؤال: نتائجه معروضة واللقطات باقية
      const archive = await app.inject({ method: "POST", url: `/api/tests/${test.id}/archive`, headers: headers() });
      expect(archive.statusCode).toBe(200);
      expect((await ownList({ q: "let وvar" })).items.find((item) => item.id === used.id)?.is_used_in_published).toBe(true);
      expect((await app.inject({ method: "DELETE", url: `/api/company-questions/${used.id}`, headers: headers() })).statusCode).toBe(409);
      expect((await app.inject({ method: "DELETE", url: `/api/company-questions/${spare.id}`, headers: headers() })).statusCode).toBe(409);
    });

    it("حذف سؤال غير مستخدم: يُحذف ويُزال من المسودات التي تستخدمه مع إعادة ترقيمها", async () => {
      const removable = await newCompanyQuestion(app, headers());
      const [bankA, bankB] = BANK_QUESTIONS.slice(0, 2).map((item) => item.id);
      const draft = await saveQuestions(app, headers(), (await createTest(app, headers(), { title_ar: "مسودة تحذف سؤالًا" })).id, [
        { bank_question_id: bankA, points: 2 },
        { company_question_id: removable.id, points: 5 },
        { bank_question_id: bankB },
      ]);
      expect(draft.questions.map((item) => item.position)).toEqual([1, 2, 3]);
      expect(draft.total_points).toBe(8);

      const res = await app.inject({ method: "DELETE", url: `/api/company-questions/${removable.id}`, headers: headers() });
      expect(res.statusCode).toBe(204);
      expect((await app.inject({ method: "GET", url: `/api/company-questions/${removable.id}`, headers: headers() })).statusCode).toBe(404);

      const after = await app.inject({ method: "GET", url: `/api/tests/${draft.id}`, headers: headers() });
      expect(after.statusCode).toBe(200);
      expect((after.json() as TestDetail).questions.map((item) => [item.position, item.question_id, item.points])).toEqual([
        [1, bankA, 2],
        [2, bankB, 1],
      ]);
      expect(after.json().total_points).toBe(3);
      const audit = await app.pgPool!.query("SELECT meta FROM audit_log WHERE action = 'question.delete' AND entity_id = $1", [removable.id]);
      expect(audit.rows[0].meta).toEqual({ removed_from_drafts: 1 });

      // حذفه مرة أخرى = غير موجود
      expect((await app.inject({ method: "DELETE", url: `/api/company-questions/${removable.id}`, headers: headers() })).statusCode).toBe(404);
    });

    it("مسؤول الموارد يحذف أيضًا، والسؤال غير المستخدم يُحذف أصلًا من القاعدة", async () => {
      const own = await post(essay, company.hrJar.header());
      expect(own.statusCode).toBe(201);
      const res = await app.inject({ method: "DELETE", url: `/api/company-questions/${own.json().id}`, headers: company.hrJar.header() });
      expect(res.statusCode).toBe(204);
      const left = await app.pgPool!.query("SELECT count(*)::int AS n FROM company_questions WHERE id = $1", [own.json().id]);
      expect(left.rows[0].n).toBe(0);
    });
  });
});
