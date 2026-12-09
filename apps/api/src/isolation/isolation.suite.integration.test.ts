import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance, InjectOptions } from "fastify";
import { tmpdir } from "node:os";
import type { QuestionListResponse, QuestionView, TestDetail, TestListResponse } from "@qiyas/contracts";
import { BANK_QUESTIONS } from "@qiyas/bank";
import { createApp } from "../app/createApp.js";
import { activateCompany } from "../modules/companies/company.service.js";
import { seedBank } from "../modules/questions/bank-seed.js";
import { jar } from "../testing/jar.js";

/** مجموعة اختبار العزل (الخطة 2.3 و9.6): قراءة وكتابة ببيانات شركة من حساب شركة أخرى تُرفض كلها.
 *  الطبقات: الجلسة تُحمل الشركة من الخدمة لا من العميل، وكل استعلام يحمل company_id من السياق،
 *  والمفاتيح المركبة في القاعدة ترفض الإدراج العابر ولو أخطأ الاستعلام. */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

describe.skipIf(!url)("مجموعة اختبار العزل عبر المستأجرين", () => {
  let app: FastifyInstance;
  const jarA = jar();
  const jarB = jar();
  const emailA = `iso-a-${stamp}@iso.test`;
  const emailB = `iso-b-${stamp}@iso.test`;
  const nameA = `شركة ألف ${stamp}`;
  const nameB = `شركة باء ${stamp}`;
  const password = "password-12345";
  let companyAId = "";
  let companyBId = "";
  let ownerAId = "";
  let ownerBId = "";
  let memberBId = "";

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-iso-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    for (const [name, email] of [[nameA, emailA], [nameB, emailB]] as const) {
      const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: name, email, password } });
      expect(res.statusCode).toBe(201);
    }
    const pool = app.pgPool!;
    for (const email of [emailA, emailB]) {
      const slug = (await pool.query("SELECT c.slug FROM companies c JOIN staff_users su ON su.company_id = c.id WHERE su.email = $1", [email])).rows[0].slug;
      expect(await activateCompany(pool, slug)).not.toBeNull();
    }
    const ownerA = (await pool.query("SELECT id, company_id FROM staff_users WHERE email = $1", [emailA])).rows[0];
    const ownerB = (await pool.query("SELECT id, company_id FROM staff_users WHERE email = $1", [emailB])).rows[0];
    ownerAId = ownerA.id;
    companyAId = ownerA.company_id;
    ownerBId = ownerB.id;
    companyBId = ownerB.company_id;

    const loginA = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: emailA, password } });
    const loginB = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: emailB, password } });
    jarA.store(loginA);
    jarB.store(loginB);

    const invite = await app.inject({ method: "POST", url: "/api/companies/me/users", headers: jarB.header(), payload: { email: `iso-hr-${stamp}@iso.test`, name: "عضو باء" } });
    memberBId = invite.json().member_id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it("مالك A لا يرى عضو شركة B عند محاولة تعطيله (404) والعضو يبقى نشطًا", async () => {
    const res = await app.inject({ method: "PATCH", url: `/api/users/${memberBId}`, headers: jarA.header(), payload: { status: "disabled" } });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
    const status = (await app.pgPool!.query("SELECT status FROM staff_users WHERE id = $1", [memberBId])).rows[0].status;
    expect(status).toBe("invited");
  });

  it("بيانات الشركة «me» هي دائمًا بيانات المتصل لا غير", async () => {
    const a = await app.inject({ method: "GET", url: "/api/companies/me", headers: jarA.header() });
    const b = await app.inject({ method: "GET", url: "/api/companies/me", headers: jarB.header() });
    expect(a.json().name).toBe(nameA);
    expect(b.json().name).toBe(nameB);
  });

  it("قائمة الفريق تُظهر أعضاء الشركة نفسها فقط", async () => {
    const members = (await app.inject({ method: "GET", url: "/api/companies/me/users", headers: jarA.header() })).json() as Array<{ id: string }>;
    const ownIds = new Set((await app.pgPool!.query("SELECT id FROM staff_users WHERE company_id = $1", [companyAId])).rows.map((r) => r.id));
    expect(members.length).toBe(ownIds.size);
    for (const member of members) expect(ownIds.has(member.id)).toBe(true);
  });

  it("جلسة موقّعة تربط عضوًا بشركة ليست شركته تُرفض (مسار شركة بلا عضوية)", async () => {
    // رمز سليم التوقيع لكنه يزعم أن مالك A من شركة B — خطاف العضوية يجب أن يرفضه
    const forged = app.jwt.sign({ sub: ownerAId, cid: companyBId, sv: 1 });
    const res = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: `qiyas_session=${forged}` } });
    expect(res.statusCode).toBe(401);
  });

  it("تعديل إعدادات شركة الآخر غير ممكن أصلًا: كل مسار «me» يخدم شركة المتصل", async () => {
    const res = await app.inject({ method: "PATCH", url: "/api/companies/me", headers: jarA.header(), payload: { name: "اسم متسلل" } });
    expect(res.statusCode).toBe(200);
    const name = (await app.pgPool!.query("SELECT name FROM companies WHERE id = $1", [companyBId])).rows[0].name;
    expect(name).toBe(nameB);
  });

  it("القاعدة نفسها ترفض ملفًا لشركة برافع من شركة أخرى (المفاتيح المركبة)", async () => {
    await expect(
      app.pgPool!.query(
        "INSERT INTO files (company_id, uploaded_by, kind, storage_key, byte_size, mime) VALUES ($1, $2, 'logo', $3, 10, 'image/png')",
        [companyAId, ownerBId, `iso/${stamp}/x`],
      ),
    ).rejects.toThrow();
  });

  it("إخراج الخدمة يمر عبر عضوية الجلسة: بدون جلسة لا وصول إطلاقًا", async () => {
    const cases = [
      { method: "GET" as const, url: "/api/companies/me" },
      { method: "PATCH" as const, url: "/api/companies/me", payload: { name: "لا وصول" } },
      { method: "POST" as const, url: "/api/companies/me/users", payload: { email: `ghost-${stamp}@iso.test` } },
    ];
    for (const testCase of cases) {
      const res = await app.inject(testCase);
      expect(res.statusCode).toBe(401);
    }
  });

  /** مسارات المعلم الثاني (بنك الأسئلة والأسئلة الخاصة والاختبارات): الشركة من الجلسة دائمًا. */
  describe("مسارات بنك الأسئلة والاختبارات", () => {
    type Loose = Record<string, unknown>;
    const questionShape: Loose = {
      speciality: "frontend",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      title_ar: "سؤال عزل",
      title_en: "Isolation question",
      options: [
        { id: "a", text_ar: "خيار أول", text_en: "First" },
        { id: "b", text_ar: "خيار ثان", text_en: "Second" },
      ],
      correct_answer: "a",
    };
    const createQuestion = async (headers: Record<string, string>) => {
      const res = await app.inject({ method: "POST", url: "/api/company-questions", headers, payload: questionShape });
      expect(res.statusCode, res.body).toBe(201);
      return res.json() as QuestionView;
    };
    const createTest = async (headers: Record<string, string>, title: string) => {
      const res = await app.inject({ method: "POST", url: "/api/tests", headers, payload: { title_ar: title, duration_min: 20 } });
      expect(res.statusCode, res.body).toBe(201);
      return res.json() as TestDetail;
    };

    let questionA: QuestionView;
    let questionB: QuestionView;
    let testA: TestDetail;
    let testB: TestDetail;
    let bankQuestionId: string;

    beforeAll(async () => {
      await seedBank(app.pgPool!);
      bankQuestionId = BANK_QUESTIONS[0]!.id;
      questionA = await createQuestion(jarA.header());
      questionB = await createQuestion(jarB.header());
      testA = await createTest(jarA.header(), "اختبار ألف للعزل");
      testB = await createTest(jarB.header(), "اختبار باء للعزل");
      for (const [headers, id] of [
        [jarA.header(), testA.id],
        [jarB.header(), testB.id],
      ] as const) {
        const res = await app.inject({ method: "PATCH", url: `/api/tests/${id}`, headers, payload: { questions: [{ bank_question_id: bankQuestionId }] } });
        expect(res.statusCode, res.body).toBe(200);
      }
    });

    it("سؤال شركة أخرى: القراءة والتعديل والحذف 404 — من الجهتين — والسؤال كما هو", async () => {
      for (const [headers, target] of [
        [jarA.header(), questionB],
        [jarB.header(), questionA],
      ] as const) {
        for (const method of ["GET", "PATCH", "DELETE"] as const) {
          const res = await app.inject({ method, url: `/api/company-questions/${target.id}`, headers, ...(method === "PATCH" ? { payload: { ...questionShape, title_ar: "محاولة تعديل" } } : {}) });
          expect(res.statusCode, `${method} ${target.id}`).toBe(404);
          expect(res.json().error.code).toBe("NOT_FOUND");
        }
        const row = (await app.pgPool!.query("SELECT title_ar FROM company_questions WHERE id = $1", [target.id])).rows[0];
        expect(row.title_ar).toBe("سؤال عزل");
      }
      // وسؤال الشركة نفسها يُقرأ من صاحبه
      const own = await app.inject({ method: "GET", url: `/api/company-questions/${questionA.id}`, headers: jarA.header() });
      expect(own.statusCode).toBe(200);
    });

    it("قائمة أسئلة الشركة تعرض أسئلة الشركة المتصلة فقط", async () => {
      const list = async (headers: Record<string, string>) => ((await app.inject({ method: "GET", url: "/api/company-questions?page_size=100", headers })).json() as QuestionListResponse).items.map((item) => item.id);
      const idsA = await list(jarA.header());
      const idsB = await list(jarB.header());
      expect(idsA).toContain(questionA.id);
      expect(idsA).not.toContain(questionB.id);
      expect(idsB).toContain(questionB.id);
      expect(idsB).not.toContain(questionA.id);
    });

    it("البنك المشترك للقراءة فقط: لا مسار لكتابته (404)، ولا يظهر فيه سؤال شركة", async () => {
      for (const method of ["POST", "PATCH", "DELETE"] as const) {
        const res = await app.inject({ method, url: `/api/bank-questions${method === "POST" ? "" : `/${bankQuestionId}`}`, headers: jarA.header(), ...(method === "POST" ? { payload: questionShape } : {}) });
        expect(res.statusCode, method).toBe(404);
      }
      const bank = (await app.inject({ method: "GET", url: "/api/bank-questions?page_size=100&speciality=frontend", headers: jarA.header() })).json() as QuestionListResponse;
      expect(bank.items.every((item) => item.source === "bank")).toBe(true);
      expect(bank.items.map((item) => item.id)).not.toContain(questionA.id);
      // والبنك نفسه لكل الشركات: قائمتان متطابقتان
      const bankB = (await app.inject({ method: "GET", url: "/api/bank-questions?page_size=100&speciality=frontend", headers: jarB.header() })).json() as QuestionListResponse;
      expect(bankB.items.map((item) => item.id)).toEqual(bank.items.map((item) => item.id));
    });

    it("إضافة سؤال شركة أخرى إلى اختباري 404 وبنية اختباري كما هي", async () => {
      const res = await app.inject({
        method: "PATCH",
        url: `/api/tests/${testA.id}`,
        headers: jarA.header(),
        payload: { questions: [{ bank_question_id: bankQuestionId }, { company_question_id: questionB.id }] },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.details).toEqual({ fields: ["company_question_id"] });
      const rows = (await app.pgPool!.query("SELECT bank_question_id, company_question_id FROM test_questions WHERE test_id = $1", [testA.id])).rows;
      expect(rows).toEqual([{ bank_question_id: bankQuestionId, company_question_id: null }]);
    });

    it("اختبار شركة أخرى غير موجود لكل مساراته، وبقي كما هو", async () => {
      const requests: Array<{ method: "GET" | "POST" | "PATCH"; suffix: string; payload?: Loose }> = [
        { method: "GET", suffix: "" },
        { method: "PATCH", suffix: "", payload: { title_en: "Hijacked" } },
        { method: "PATCH", suffix: "", payload: { questions: [] } },
        { method: "POST", suffix: "/publish" },
        { method: "POST", suffix: "/archive" },
        { method: "POST", suffix: "/copy" },
      ];
      for (const request of requests) {
        const res = await app.inject({ method: request.method, url: `/api/tests/${testB.id}${request.suffix}`, headers: jarA.header(), ...(request.payload ? { payload: request.payload } : {}) });
        expect(res.statusCode, `${request.method} ${request.suffix}`).toBe(404);
        expect(res.json().error.code).toBe("NOT_FOUND");
      }
      const row = (await app.pgPool!.query("SELECT status, title_ar, title_en FROM tests WHERE id = $1", [testB.id])).rows[0];
      expect(row).toEqual({ status: "draft", title_ar: "اختبار باء للعزل", title_en: null });
      const copies = (await app.pgPool!.query("SELECT count(*)::int AS n FROM tests WHERE company_id = $1", [companyBId])).rows[0].n;
      expect(copies).toBe(1);
    });

    it("قائمة الاختبارات وقوالب الوظائف: القائمة خاصة بالشركة، والقوالب مشتركة", async () => {
      const list = async (headers: Record<string, string>) => ((await app.inject({ method: "GET", url: "/api/tests", headers })).json() as TestListResponse).items.map((item) => item.id);
      const idsA = await list(jarA.header());
      const idsB = await list(jarB.header());
      expect(idsA).toEqual([testA.id]);
      expect(idsB).toEqual([testB.id]);
      const templatesA = (await app.inject({ method: "GET", url: "/api/job-templates", headers: jarA.header() })).json();
      const templatesB = (await app.inject({ method: "GET", url: "/api/job-templates", headers: jarB.header() })).json();
      expect(templatesA).toEqual(templatesB);
      expect(templatesA.map((template: { id: string }) => template.id)).toEqual(["frontend", "support", "sales"]);
    });

    it("بدون جلسة 401 على كل مسارات المعلم الثاني", async () => {
      const cases: Array<{ method: "GET" | "POST" | "PATCH" | "DELETE"; url: string; payload?: Loose }> = [
        { method: "GET", url: "/api/bank-questions" },
        { method: "GET", url: "/api/company-questions" },
        { method: "GET", url: `/api/company-questions/${questionA.id}` },
        { method: "PATCH", url: `/api/company-questions/${questionA.id}`, payload: questionShape },
        { method: "DELETE", url: `/api/company-questions/${questionA.id}` },
        { method: "POST", url: "/api/company-questions", payload: questionShape },
        { method: "GET", url: "/api/job-templates" },
        { method: "GET", url: "/api/tests" },
        { method: "POST", url: "/api/tests", payload: { title_ar: "لا جلسة", duration_min: 20 } },
        { method: "GET", url: `/api/tests/${testA.id}` },
        { method: "PATCH", url: `/api/tests/${testA.id}`, payload: { title_en: "No session" } },
        { method: "POST", url: `/api/tests/${testA.id}/publish` },
        { method: "POST", url: `/api/tests/${testA.id}/archive` },
        { method: "POST", url: `/api/tests/${testA.id}/copy` },
      ];
      for (const testCase of cases) {
        const res = await app.inject(testCase);
        expect(res.statusCode, `${testCase.method} ${testCase.url}`).toBe(401);
      }
      // ولم يتغير شيء من محاولات بلا جلسة
      const row = (await app.pgPool!.query("SELECT status, title_en FROM tests WHERE id = $1", [testA.id])).rows[0];
      expect(row).toEqual({ status: "draft", title_en: null });
    });
  });
});
