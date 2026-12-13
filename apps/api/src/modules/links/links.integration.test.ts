import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import type { CreatedLink, FieldErrorsDetails, LinkSummary, TestDetail } from "@qiyas/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app/createApp.js";
import { setupCompany, setupPendingCompany, type TestCompany } from "../../testing/company.js";
import { createTest } from "../../testing/m2.js";
import { expectError, publishedTest, tokenOfLink } from "../../testing/m3.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * الروابط العامة على قاعدة حقيقية (US-C10 والقاعدة 8) — شرط الخروج:
 * «رابط عام يعمل حتى سقفه ثم يعرض الرسالة المهذبة، وإيقافه فوري».
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Loose = Record<string, unknown>;
type Headers = Record<string, string>;

const DAY_MS = 86_400_000;
const JOB = "مهندس واجهات";
/** لا كود تقني ولا اسم حقل في نص الرسالة المهذبة */
const TECHNICAL = /[A-Z]{2,}_[A-Z]{2,}|[a-z]+_[a-z]+_id/;

describe.skipIf(!url)("الروابط العامة: السقف والانتهاء والإيقاف والاستئناف (US-C10)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;
  let pending: Awaited<ReturnType<typeof setupPendingCompany>>;
  let companyName: string;
  let companySlug: string;
  let test: TestDetail;

  const headers = () => company.ownerJar.header();
  const pool = () => app.pgPool!;
  const create = (testId: string, body: Loose, h: Headers = headers()) =>
    app.inject({ method: "POST", url: `/api/tests/${testId}/links`, headers: h, payload: body });
  const list = async (testId: string, h: Headers = headers()) =>
    ((await app.inject({ method: "GET", url: `/api/tests/${testId}/links`, headers: h })).json() as LinkSummary[]);
  const patch = (id: string, body: Loose, h: Headers = headers()) => app.inject({ method: "PATCH", url: `/api/links/${id}`, headers: h, payload: body });
  const intro = (token: string) => app.inject({ method: "GET", url: `/api/apply/${token}` });
  /** (المرحلة 2) تأكيد بريد رابط عام: طلب كود → قراءته من الطابور → تذكرة البدء. */
  const confirmTicket = async (token: string, email: string): Promise<string> => {
    const req = await app.inject({ method: "POST", url: `/api/apply/${token}/confirm-code`, payload: { candidate_email: email } });
    expect(req.statusCode, req.body).toBe(200);
    const row = (await pool().query(
      "SELECT payload->>'code' AS code FROM email_log WHERE to_email = $1 AND template = 'confirm-code' ORDER BY created_at DESC LIMIT 1",
      [email],
    )).rows[0];
    const ver = await app.inject({ method: "POST", url: `/api/apply/${token}/verify-code`, payload: { candidate_email: email, code: row?.code } });
    expect(ver.statusCode, ver.body).toBe(200);
    return (ver.json() as { ticket: string }).ticket;
  };
  /** محاولة بدء من رابط عام بمتقدم — بعد تأكيد بريده (المرحلة 2).
   * بلا تأكيد (raw=true): للباب المغلق أصلًا — الرفض يسبق التأكيد فلا يُهدر شيء. */
  const startVia = async (token: string, email: string, locale: "ar" | "en" = "ar", raw = false) => {
    const ticket = raw ? null : await confirmTicket(token, email);
    return app.inject({
      method: "POST",
      url: "/api/attempts/start",
      payload: { public_link_token: token, candidate_name: "متقدم", candidate_email: email, consent: true, locale, confirm_ticket: ticket },
    });
  };
  const future = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();
  const linkRow = async (id: string) => (await pool().query("SELECT uses_count, max_uses, is_paused FROM test_links WHERE id = $1", [id])).rows[0];
  const attemptsOfTest = async (testId: string) =>
    Number((await pool().query("SELECT count(*)::int AS n FROM attempts WHERE company_id = $1 AND test_id = $2", [company.companyId, testId])).rows[0].n);
  const linkAudit = async (id: string) =>
    (await pool().query("SELECT action FROM audit_log WHERE company_id = $1 AND entity = 'test_link' AND entity_id = $2 ORDER BY created_at", [company.companyId, id])).rows.map(
      (row) => row.action,
    );
  const archive = async (testId: string) => {
    const res = await app.inject({ method: "POST", url: `/api/tests/${testId}/archive`, headers: headers() });
    expect(res.statusCode, res.body).toBe(200);
  };

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-links-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "lnk");
    other = await setupCompany(app, stamp, "lnk-other");
    pending = await setupPendingCompany(app, stamp, "lnk-pending");
    const row = (await app.pgPool!.query("SELECT name, slug FROM companies WHERE id = $1", [company.companyId])).rows[0];
    companyName = row.name as string;
    companySlug = row.slug as string;
    // شعار للشركة: يظهر في صفحة التعريف وفي تفاصيل الرسالة المهذبة
    // (المرحلة 3) PNG فقط — SVG مستند نشط ممنوع
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
    const upload = await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...headers(), "content-type": "image/png" }, payload: pngBytes });
    expect(upload.statusCode, upload.body).toBe(201);
    test = await publishedTest(app, headers(), { title_ar: "اختبار الروابط" });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("إنشاء رابط: عنوانه يُعاد هنا مرة واحدة، ولم يُخزَّن منه إلا تجزئته، وفتحه يعرض التعريف باسم الشركة وشعارها ووظيفتها", async () => {
    const expiresAt = future(7);
    const res = await create(test.id, { max_uses: 25, expires_at: expiresAt });
    expect(res.statusCode, res.body).toBe(201);
    const link = res.json() as CreatedLink;
    expect(link.url).toMatch(/^http:\/\/test\.local\/#\/apply\/[A-Za-z0-9_-]{43}$/);
    expect(link).toMatchObject({ max_uses: 25, uses_count: 0, remaining_uses: 25, is_paused: false, state: "active", expires_at: expiresAt });
    expect(Number.isFinite(Date.parse(link.created_at))).toBe(true);

    const token = tokenOfLink(link.url);
    const stored = (await pool().query("SELECT token_hash FROM test_links WHERE id = $1", [link.id])).rows[0].token_hash as string;
    expect(stored).toBe(createHash("sha256").update(token).digest("hex"));
    expect(stored).not.toBe(token);

    // القائمة تُظهر كل شيء إلا العنوان (لم يُخزَّن) مع عداد الاستخدامات المتبقية
    const listed = await list(test.id);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: link.id, max_uses: 25, uses_count: 0, remaining_uses: 25, state: "active", expires_at: expiresAt });
    expect(listed[0]).not.toHaveProperty("url");

    // صفحة التعريف قبل أي بيانات من المتقدم: اسم الشركة وشعارها واسم الوظيفة وعدد الأسئلة والمدة
    const page = await intro(token);
    expect(page.statusCode, page.body).toBe(200);
    expect(page.json()).toMatchObject({
      via: "public_link",
      company: { name: companyName, logo_url: `/api/companies/${companySlug}/logo` },
      job_title: JOB,
      job_title_en: "Frontend Engineer",
      test: { title_ar: "اختبار الروابط", title_en: "Frontend assessment", duration_min: 20, questions_count: 3, attempts_allowed: 1, shuffle: false },
      locale: "ar",
      candidate: null,
      attempts: { used: 0, allowed: 1, remaining: 1 },
      in_progress: false,
      trial_needed: true,
      reply_promise_days: 7,
    });
    expect(page.json().consent.ar).toContain("مغادرة صفحة الاختبار");
    expect(page.json().consent.en).toContain("recorded");
    expect(page.json().trial_question).toMatchObject({ id: "trial", correct_option_id: "b" });
    expect(page.json().trial_question.options).toHaveLength(3);
    // والشعار نفسه يُقدَّم للعموم من عنوانه
    const logo = await app.inject({ method: "GET", url: page.json().company.logo_url });
    expect(logo.statusCode, logo.body).toBe(200);
    expect(logo.headers["content-type"]).toContain("image/png");

    const audit = (await pool().query("SELECT action, entity, meta FROM audit_log WHERE company_id = $1 AND action = 'link.create' AND entity_id = $2", [company.companyId, link.id])).rows[0];
    expect(audit).toEqual({ action: "link.create", entity: "test_link", meta: { test_id: test.id, max_uses: 25, expires_at: expiresAt } });
  });

  it("سقف الاستخدامات من 1 إلى 500 وتاريخ انتهاء إلزامي ISO في المستقبل — وما خالفهما مرفوض بلا إنشاء", async () => {
    const before = (await list(test.id)).length;
    for (const body of [
      { max_uses: 0, expires_at: future(1) },
      { max_uses: 501, expires_at: future(1) },
      { max_uses: 2.5, expires_at: future(1) },
      { max_uses: "10", expires_at: future(1) },
      { max_uses: null, expires_at: future(1) },
      { expires_at: future(1) },
      { max_uses: 10 },
      { max_uses: 10, expires_at: 1893456000000 },
      { max_uses: 10, expires_at: `2026${"1".repeat(40)}` },
    ]) {
      const res = await create(test.id, body as Loose);
      expectError(res, 400, "VALIDATION");
    }
    expect((await list(test.id)).length).toBe(before);

    // تاريخ في الماضي، أو بلا منطقة زمنية، أو ليس تاريخًا أصلًا: خطأ دلالي عند الحقل نفسه
    for (const expires_at of ["2020-01-01T00:00:00Z", "2027-01-01", "not-a-date!!", "2027-13-45T00:00:00Z"]) {
      const res = await create(test.id, { max_uses: 10, expires_at });
      expect(res.statusCode, res.body).toBe(400);
      const details = JSON.parse(res.body).error.details as FieldErrorsDetails;
      expect(details.fields).toEqual(["expires_at"]);
      expect(details.field_errors[0]).toMatchObject({ field: "expires_at" });
      expect(details.field_errors[0].message_ar).toMatch(/المستقبل/);
      expect(details.field_errors[0].message_en).toMatch(/future/i);
    }
    expect((await list(test.id)).length).toBe(before);

    // الحدود نفسها مقبولة
    for (const max_uses of [1, 500]) {
      const res = await create(test.id, { max_uses, expires_at: future(1) });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().max_uses).toBe(max_uses);
    }

    // الاختبار المنشور فقط
    const draft = await createTest(app, headers(), { title_ar: "مسودة بلا روابط", duration_min: 10 });
    const draftError = expectError(await create(draft.id, { max_uses: 10, expires_at: future(1) }), 409, "TEST_STATE_INVALID");
    expect(draftError.details).toEqual({ reason: "not_published", status: "draft" });
    const archivedTest = await publishedTest(app, headers(), { title_ar: "اختبار مؤرشف بلا روابط" });
    await archive(archivedTest.id);
    const archivedError = expectError(await create(archivedTest.id, { max_uses: 10, expires_at: future(1) }), 409, "TEST_STATE_INVALID");
    expect(archivedError.details).toEqual({ reason: "archived", status: "archived" });
    expect(await list(archivedTest.id)).toEqual([]);
  });

  it("الرابط يعمل حتى سقفه ثم يعرض الرسالة المهذبة بلا أكواد تقنية، ولا يستهلك استخدامًا بعده", async () => {
    const capTest = await publishedTest(app, headers(), { title_ar: "اختبار سقف الرابط" });
    const res = await create(capTest.id, { max_uses: 2, expires_at: future(7) });
    expect(res.statusCode, res.body).toBe(201);
    const link = res.json() as CreatedLink;
    const token = tokenOfLink(link.url);

    // المتقديمان الأولان يدخلان
    expect((await intro(token)).statusCode).toBe(200);
    const first = await startVia(token, `cap-a-${stamp}@example.com`);
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json()).toMatchObject({ attempt_no: 1, locale: "ar", resumed: false });
    const second = await startVia(token, `cap-b-${stamp}@example.com`);
    expect(second.statusCode, second.body).toBe(201);
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 2, max_uses: 2 });
    expect((await list(capTest.id))[0]).toMatchObject({ uses_count: 2, remaining_uses: 0, state: "exhausted" });

    // الثالث: صفحة التعريف نفسها مغلقة برسالة مهذبة تحمل اسم الشركة ووظيفتها وشعارها
    const page = await intro(token);
    const error = expectError(page, 409, "LINK_EXHAUSTED");
    expect(error.details).toEqual({ reason: "exhausted", via: "public_link", company_name: companyName, job_title: JOB, logo_url: `/api/companies/${companySlug}/logo` });
    expect(error.message_ar).toMatch(/الحد الأقصى/);
    expect(error.message_ar).toMatch(/تواصل مع الشركة/);
    expect(error.message_en).toMatch(/contact the company/i);
    expect(error.message_ar).not.toMatch(TECHNICAL);
    expect(error.message_en).not.toMatch(TECHNICAL);

    // ولا يبدأ محاولة جديدة ولا يمر بخطوة التعرف
    expectError(await startVia(token, `cap-c-${stamp}@example.com`, "ar", true), 409, "LINK_EXHAUSTED");
    const identity = await app.inject({ method: "POST", url: `/api/apply/${token}/identity`, payload: { candidate_name: "متقدم ثالث", candidate_email: `cap-c-${stamp}@example.com` } });
    expectError(identity, 409, "LINK_EXHAUSTED");
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 2, max_uses: 2 });
    expect(await attemptsOfTest(capTest.id)).toBe(2);
    expect(
      (await pool().query("SELECT count(*)::int AS n FROM candidates WHERE company_id = $1 AND lower(email) = $2", [company.companyId, `cap-c-${stamp}@example.com`])).rows[0].n,
    ).toBe(0);

    // من بدأ من الرابط قبل استنفاده يستكمل محاولته الجارية ولا يستهلك استخدامًا جديدًا
    const resume = await startVia(token, `cap-a-${stamp}@example.com`);
    expect(resume.statusCode, resume.body).toBe(200);
    expect(resume.json()).toMatchObject({ attempt_no: 1, resumed: true });
    expect(resume.json().attempt_token).not.toBe(first.json().attempt_token);
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 2, max_uses: 2 });
    expect(await attemptsOfTest(capTest.id)).toBe(2);
  });

  it("إيقاف الرابط فوري: يغلق صفحة التعريف ويمنع بدء محاولات جديدة، واستئنافه يعيد الباب لمن لم يبدأ", async () => {
    const pauseTest = await publishedTest(app, headers(), { title_ar: "اختبار الإيقاف" });
    const res = await create(pauseTest.id, { max_uses: 5, expires_at: future(7) });
    expect(res.statusCode, res.body).toBe(201);
    const link = res.json() as CreatedLink;
    const token = tokenOfLink(link.url);
    expect((await intro(token)).statusCode).toBe(200);

    // الإيقاف فوري: أول طلب بعده مغلق
    const paused = await patch(link.id, { is_paused: true });
    expect(paused.statusCode, paused.body).toBe(200);
    expect(paused.json()).toMatchObject({ id: link.id, is_paused: true, state: "paused", remaining_uses: 5 });
    const error = expectError(await intro(token), 409, "LINK_PAUSED");
    expect(error.details).toMatchObject({ reason: "paused", via: "public_link", company_name: companyName, job_title: JOB });
    expect(error.message_ar).toMatch(/أوقفت الشركة/);
    expect(error.message_ar).not.toMatch(TECHNICAL);
    expect((await list(pauseTest.id))[0]).toMatchObject({ is_paused: true, state: "paused" });

    // ولا تبدأ محاولة جديدة ولا يمر أحد بخطوة التعرف
    expectError(await startVia(token, `pause-a-${stamp}@example.com`, "ar", true), 409, "LINK_PAUSED");
    expectError(
      await app.inject({ method: "POST", url: `/api/apply/${token}/identity`, payload: { candidate_name: "متقدم", candidate_email: `pause-b-${stamp}@example.com` } }),
      409,
      "LINK_PAUSED",
    );
    expect(await attemptsOfTest(pauseTest.id)).toBe(0);
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 0 });

    // الاستئناف يعيد فتح الباب لمن لم يبدأ
    const resumed = await patch(link.id, { is_paused: false });
    expect(resumed.statusCode, resumed.body).toBe(200);
    expect(resumed.json()).toMatchObject({ is_paused: false, state: "active" });
    expect((await intro(token)).statusCode).toBe(200);
    const started = await startVia(token, `pause-c-${stamp}@example.com`);
    expect(started.statusCode, started.body).toBe(201);
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 1 });
    expect(await linkAudit(link.id)).toEqual(["link.create", "link.pause", "link.resume"]);

    // تكرار القيمة نفسها لا يكتب سطر تدقيق
    expect((await patch(link.id, { is_paused: false })).statusCode).toBe(200);
    expect(await linkAudit(link.id)).toEqual(["link.create", "link.pause", "link.resume"]);

    // الإيقاف يمنع الجديد فقط: من له محاولة جارية بدأها من هذا الرابط يستكملها
    expect((await patch(link.id, { is_paused: true })).statusCode).toBe(200);
    const again = await startVia(token, `pause-c-${stamp}@example.com`);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toMatchObject({ attempt_no: 1, resumed: true });
    expectError(await startVia(token, `pause-d-${stamp}@example.com`, "ar", true), 409, "LINK_PAUSED");
    expect(await linkRow(link.id)).toMatchObject({ uses_count: 1 });
    expect(await attemptsOfTest(pauseTest.id)).toBe(1);

    // أشكال مرفوضة، ورابط مجهول
    expectError(await patch(link.id, { is_paused: "yes" }), 400, "VALIDATION");
    expectError(await patch(link.id, {}), 400, "VALIDATION");
    expectError(await patch("00000000-0000-4000-8000-000000000000", { is_paused: true }), 404, "NOT_FOUND");
    expectError(await patch("not-a-uuid", { is_paused: true }), 404, "NOT_FOUND");

    // رابط اختبار مؤرشف لا يُستأنف (البند 14)
    await archive(pauseTest.id);
    const archivedError = expectError(await patch(link.id, { is_paused: false }), 409, "TEST_STATE_INVALID");
    expect(archivedError.details).toMatchObject({ reason: "archived" });
    expect(await linkRow(link.id)).toMatchObject({ is_paused: true });
    expect(await list(pauseTest.id)).toHaveLength(1);
  });

  it("انتهاء تاريخ الرابط يغلقه برسالة مهذبة؛ ومن بدأ قبل انتهائه يستكمل محاولته", async () => {
    const expiryTest = await publishedTest(app, headers(), { title_ar: "اختبار انتهاء الرابط" });
    const res = await create(expiryTest.id, { max_uses: 5, expires_at: future(1) });
    expect(res.statusCode, res.body).toBe(201);
    const link = res.json() as CreatedLink;
    const token = tokenOfLink(link.url);
    const early = await startVia(token, `early-${stamp}@example.com`);
    expect(early.statusCode, early.body).toBe(201);
    expect((await intro(token)).statusCode).toBe(200);

    // فات تاريخ الانتهاء — ساعة القاعدة هي الحكم
    await pool().query("UPDATE test_links SET expires_at = now() - interval '1 minute' WHERE id = $1", [link.id]);
    expect((await list(expiryTest.id))[0]).toMatchObject({ state: "expired" });
    const error = expectError(await intro(token), 410, "LINK_EXPIRED");
    expect(error.details).toEqual({ reason: "expired", via: "public_link", company_name: companyName, job_title: JOB, logo_url: `/api/companies/${companySlug}/logo` });
    expect(error.message_ar).toMatch(/انتهت صلاحية هذا الرابط/);
    expect(error.message_ar).toMatch(/تواصل مع الشركة المرسلة/);
    expect(error.message_en).toMatch(/has expired/);
    expect(error.message_ar).not.toMatch(TECHNICAL);
    expectError(await startVia(token, `late-${stamp}@example.com`, "ar", true), 410, "LINK_EXPIRED");
    expect(await attemptsOfTest(expiryTest.id)).toBe(1);

    // من بدأ قبل الانتهاء يستكمل محاولته الجارية
    const resume = await startVia(token, `early-${stamp}@example.com`);
    expect(resume.statusCode, resume.body).toBe(200);
    expect(resume.json()).toMatchObject({ attempt_no: 1, resumed: true });
    expect(await attemptsOfTest(expiryTest.id)).toBe(1);
    // الإيقاف والاستئناف لا يعيدان فتح رابط منتهي التاريخ: حالته يحكمها الخادم
    expect((await patch(link.id, { is_paused: false })).statusCode).toBe(200);
    expect((await list(expiryTest.id))[0].state).toBe("expired");
  });

  it("رابط اختبار أُرشف: الصفحة مغلقة برسالة أن الاختبار لم يعد متاحًا", async () => {
    const goneTest = await publishedTest(app, headers(), { title_ar: "اختبار أُرشف وله رابط" });
    const res = await create(goneTest.id, { max_uses: 5, expires_at: future(7) });
    expect(res.statusCode, res.body).toBe(201);
    const link = res.json() as CreatedLink;
    await archive(goneTest.id);
    const error = expectError(await intro(tokenOfLink(link.url)), 410, "LINK_EXPIRED");
    expect(error.details).toMatchObject({ reason: "test_unavailable", via: "public_link", company_name: companyName });
    expect(error.message_ar).toMatch(/لم يعد متاحًا/);
    expect(error.message_ar).toMatch(/تواصل مع الشركة/);
    expect(error.message_en).toMatch(/no longer available/i);
    expect(error.message_ar).not.toMatch(TECHNICAL);
    expectError(await startVia(tokenOfLink(link.url), `gone-${stamp}@example.com`, "ar", true), 410, "LINK_EXPIRED");
    // الرابط يبقى في قائمة الإدارة بحالته الأخيرة، ولا يُستأنف
    expect(await list(goneTest.id)).toHaveLength(1);
    expectError(await patch(link.id, { is_paused: false }), 409, "TEST_STATE_INVALID");
  });

  it("(المرحلة 2e) تعطيل الشركة للروابط العامة يغلق بابها فورًا، والاستئناف يبقى", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار إعداد الروابط" }, 3);
    const createRes = await create(t.id, { max_uses: 10, expires_at: future(7) });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const created = createRes.json() as CreatedLink;
    const linkToken = tokenOfLink(created.url);
    // بداية عادية بعد التأكيد (بريد مثبت)
    const email = `disabled-links-${stamp}@example.com`;
    const started = (await startVia(linkToken, email));
    expect(started.statusCode, started.body).toBe(201);
    // تعطيل الشركة للروابط العامة: intro يرفض بالباب نفسه (410/409)، والجارية تستأنف
    await pool().query("UPDATE companies SET public_links_disabled = true WHERE id = $1", [company.companyId]);
    const blockedIntro = await intro(linkToken);
    expect(blockedIntro.statusCode, blockedIntro.body).toBe(409);
    const blockedStart = await startVia(linkToken, `blocked-${stamp}@example.com`, "ar", true);
    expect(blockedStart.statusCode, blockedStart.body).toBe(409);
    // الاستئناف يعمل لمن بدأ قبل التعطيل
    const resume = await startVia(linkToken, email);
    expect(resume.statusCode, resume.body).toBe(200);
    expect(resume.json()).toMatchObject({ attempt_no: 1, resumed: true });
    // إعادة التفعيل: الباب يفتح من جديد
    await pool().query("UPDATE companies SET public_links_disabled = false WHERE id = $1", [company.companyId]);
    const reopened = await startVia(linkToken, `reopened-${stamp}@example.com`);
    expect(reopened.statusCode, reopened.body).toBe(201);
  });

  it("(المرحلة 4-ب) إيقاف الشركة يغلق دعواتها وروابطها العامة، والاستئناف يبقى، والتفعيل يعيد الباب", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار إيقاف الشركة" }, 3);
    const created = (await create(t.id, { max_uses: 10, expires_at: future(7) })).json() as CreatedLink;
    const linkToken = tokenOfLink(created.url);
    const email = `suspend-${stamp}@example.com`;
    const started = await startVia(linkToken, email);
    expect(started.statusCode, started.body).toBe(201);
    // إيقاف الشركة: الباب يُغلق لكل جديد (410 كما كل باب مغلق)
    await pool().query("UPDATE companies SET status = 'suspended' WHERE id = $1", [company.companyId]);
    try {
      const blockedIntro = await intro(linkToken);
      expect(blockedIntro.statusCode, blockedIntro.body).toBe(410);
      const blockedStart = await startVia(linkToken, `new-${stamp}@example.com`, "ar", true);
      expect(blockedStart.statusCode, blockedStart.body).toBe(410);
      // من بدأ قبل الإيقاف يستكمل محاولته الجارية
      const resume = await startVia(linkToken, email);
      expect(resume.statusCode, resume.body).toBe(200);
      expect(resume.json()).toMatchObject({ attempt_no: 1, resumed: true });
    } finally {
      // إعادة التفعيل دومًا: هذا الملف يستعمل جار الشركة نفسها للاختبارات التالية
      await pool().query("UPDATE companies SET status = 'active' WHERE id = $1", [company.companyId]);
    }
    const reopened = await startVia(linkToken, `back-${stamp}@example.com`);
    expect(reopened.statusCode, reopened.body).toBe(201);
  });

  it("رمز مجهول أو غير صالح لا يفتح شيئًا (404) ولا يكشف وجوده", async () => {
    for (const token of ["A".repeat(43), "short", "has spaces and symbols!", `…${"x".repeat(30)}`]) {
      expectError(await intro(token), 404, "NOT_FOUND");
      expectError(await app.inject({ method: "POST", url: "/api/attempts/start", payload: { public_link_token: token, consent: true, locale: "ar" } }), 404, "NOT_FOUND");
    }
  });

  it("بلا جلسة 401، والشركة قيد التفعيل ممنوعة (403)، ومسؤول الموارد له ما للمالك", async () => {
    const authTest = await publishedTest(app, headers(), { title_ar: "اختبار صلاحيات الروابط" });
    const own = ((await create(authTest.id, { max_uses: 5, expires_at: future(1) })).json() as CreatedLink).id;
    for (const testCase of [
      { method: "POST" as const, url: `/api/tests/${authTest.id}/links`, payload: { max_uses: 1, expires_at: future(1) } },
      { method: "GET" as const, url: `/api/tests/${authTest.id}/links` },
      { method: "PATCH" as const, url: `/api/links/${own}`, payload: { is_paused: true } },
    ]) {
      expectError(await app.inject(testCase), 401, "UNAUTHORIZED");
    }
    expectError(await create(authTest.id, { max_uses: 1, expires_at: future(1) }, pending.header()), 403, "FORBIDDEN");
    expectError(await patch(own, { is_paused: true }, pending.header()), 403, "FORBIDDEN");
    expect(await list(authTest.id)).toHaveLength(1);

    const hr = company.hrJar.header();
    const byHr = await create(authTest.id, { max_uses: 3, expires_at: future(1) }, hr);
    expect(byHr.statusCode, byHr.body).toBe(201);
    expect((await list(authTest.id, hr)).length).toBe(2);
    const pausedByHr = await patch(byHr.json().id, { is_paused: true }, hr);
    expect(pausedByHr.statusCode, pausedByHr.body).toBe(200);
    expect(pausedByHr.json().state).toBe("paused");
  });

  it("روابط شركة أخرى غير موجودة: إنشاء وقائمة وتعديل كلها 404، والرابط كما هو", async () => {
    const foreign = await publishedTest(app, other.ownerJar.header(), { title_ar: "اختبار شركة أخرى للروابط" });
    const foreignLink = ((await create(foreign.id, { max_uses: 4, expires_at: future(1) }, other.ownerJar.header())).json() as CreatedLink).id;
    expectError(await create(foreign.id, { max_uses: 1, expires_at: future(1) }), 404, "NOT_FOUND");
    expectError(await app.inject({ method: "GET", url: `/api/tests/${foreign.id}/links`, headers: headers() }), 404, "NOT_FOUND");
    expectError(await patch(foreignLink, { is_paused: true }), 404, "NOT_FOUND");
    const row = (await pool().query("SELECT is_paused, max_uses FROM test_links WHERE id = $1", [foreignLink])).rows[0];
    expect(row).toEqual({ is_paused: false, max_uses: 4 });
    expectError(await create("not-a-uuid", { max_uses: 1, expires_at: future(1) }), 404, "NOT_FOUND");
  });
});
