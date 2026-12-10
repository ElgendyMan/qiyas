import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import type { FieldErrorsDetails, InvitationListResponse, InvitationPreview, SendInvitationsResponse, TestDetail } from "@qiyas/contracts";
import { createApp } from "../../app/createApp.js";
import { setupCompany, setupPendingCompany, type TestCompany } from "../../testing/company.js";
import { createTest } from "../../testing/m2.js";
import { drainMailQueue, expectError, invitationMailTo, mailCount, publishedTest, tokenOfLink } from "../../testing/m3.js";
import { renderEmail } from "../../shared/email-templates.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * الدعوات على قاعدة حقيقية (US-C9 والقاعدة 3): لصق أو CSV، سقف الدفعة 200، التكرار يعيد الإرسال بلا مكرر،
 * حالات الدعوات الخمس مع العدادات، إعادة الإرسال الفردي، ومعاينة النص — وشرط الخروج «بريد الدعوة يصل» عبر طابور البريد.
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Loose = Record<string, unknown>;
type Headers = Record<string, string>;
type MailRow = { id: string; to_email: string; payload: Record<string, unknown>; status: string };

const DAY_MS = 86_400_000;

describe.skipIf(!url)("الدعوات: الدفعة والتكرار والحالات وإعادة الإرسال (US-C9)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;
  let pending: Awaited<ReturnType<typeof setupPendingCompany>>;
  let companyName: string;
  let test: TestDetail;

  const headers = () => company.ownerJar.header();
  const pool = () => app.pgPool!;
  const send = (testId: string, body: Loose, h: Headers = headers()) =>
    app.inject({ method: "POST", url: `/api/tests/${testId}/invitations`, headers: h, payload: body });
  const list = async (testId: string, query = "") =>
    (await app.inject({ method: "GET", url: `/api/tests/${testId}/invitations${query}`, headers: headers() })).json() as InvitationListResponse;
  const invitationOf = async (testId: string, email: string) =>
    (await pool().query("SELECT id, status, locale, token_hash, sent_at, expires_at FROM invitations WHERE test_id = $1 AND lower(candidate_email) = $2", [testId, email])).rows;
  const candidateRows = async (email: string, companyId = company.companyId) =>
    (await pool().query("SELECT id, email, name FROM candidates WHERE company_id = $1 AND lower(email) = $2", [companyId, email])).rows;
  const auditRow = async (action: string, entityId: string) =>
    (await pool().query("SELECT actor_id, meta FROM audit_log WHERE company_id = $1 AND action = $2 AND entity_id = $3 ORDER BY created_at DESC LIMIT 1", [
      company.companyId,
      action,
      entityId,
    ])).rows[0];

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-invitations-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "inv");
    other = await setupCompany(app, stamp, "inv-other");
    pending = await setupPendingCompany(app, stamp, "inv-pending");
    companyName = (await pool().query("SELECT name FROM companies WHERE id = $1", [company.companyId])).rows[0].name as string;
    test = await publishedTest(app, headers(), { title_ar: "اختبار الدعوات" });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("لصق قائمة بريدات: كل بريد دعوة واحدة ومتقدم واحد، ورسالة في الطابور تذكر الشركة والوظيفة والمدة وعدد الأسئلة والرابط", async () => {
    const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
    const res = await send(test.id, { emails: [" Sara@Example.com ", "omar@example.com", "LINA@EXAMPLE.COM"], locale: "en" });
    expect(res.statusCode, res.body).toBe(201);
    const body = res.json() as SendInvitationsResponse;
    expect(body).toEqual({ created: 3, resent: 0, skipped: 0, sent: 3, expires_at: body.expires_at });
    // الصلاحية 14 يومًا من الإرسال
    expect(Date.parse(body.expires_at) - Date.now()).toBeGreaterThan(13.9 * DAY_MS);
    expect(Date.parse(body.expires_at) - Date.now()).toBeLessThan(14.1 * DAY_MS);

    const rows = (await pool().query("SELECT candidate_email, locale, status, expires_at FROM invitations WHERE test_id = $1 ORDER BY candidate_email", [test.id])).rows;
    expect(rows.map((row) => row.candidate_email)).toEqual(["lina@example.com", "omar@example.com", "sara@example.com"]);
    for (const row of rows) {
      expect(row.locale).toBe("en");
      expect(row.status).toBe("sent");
      expect(Math.abs(new Date(row.expires_at).getTime() - Date.parse(body.expires_at))).toBeLessThan(2000);
    }
    // اسم العرض الافتراضي: الجزء قبل @، والمتقدم واحد لكل بريد في الشركة
    const candidates = (await pool().query("SELECT email, name FROM candidates WHERE company_id = $1 ORDER BY email", [company.companyId])).rows;
    expect(candidates).toEqual([
      { email: "lina@example.com", name: "lina" },
      { email: "omar@example.com", name: "omar" },
      { email: "sara@example.com", name: "sara" },
    ]);

    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore + 3);
    const mail = await invitationMailTo(pool(), company.companyId, "SARA@example.com");
    expect(mail).toMatchObject({
      to_email: "sara@example.com",
      status: "queued",
      payload: { company_name: companyName, job_title: "Frontend Engineer", test_title: "Frontend assessment", duration_min: 20, question_count: 3, attempts_allowed: 1, locale: "en" },
    });
    expect(String(mail!.payload.link)).toMatch(/^http:\/\/test\.local\/#\/apply\/[A-Za-z0-9_-]{20,64}$/);
    // النص المرسل يذكر: اسم الشركة، والوظيفة، والمدة، وعدد الأسئلة، ورابط الدخول، ووعد الرد
    const rendered = renderEmail("invitation", mail!.payload);
    expect(rendered.subject).toBe(`Invitation to take the Frontend Engineer assessment — ${companyName}`);
    for (const fragment of [companyName, "Frontend assessment", "Questions: 3", "Duration: 20 minutes", "You will hear back: within 7 days", String(mail!.payload.link)]) {
      expect(rendered.body).toContain(fragment);
    }

    const audit = await auditRow("invitation.send", test.id);
    expect(audit.actor_id).toBe(company.ownerId);
    expect(audit.meta).toEqual({ created: 3, resent: 0, skipped: 0, locale: "en", source: "paste" });
  });

  it("البريد المكرر بحروف مختلفة داخل الدفعة = دعوة واحدة ورسالة واحدة", async () => {
    const res = await send(test.id, { emails: ["dup@example.com", "DUP@example.com ", "Dup@Example.com"] });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ created: 1, resent: 0, skipped: 0, sent: 1 });
    expect(await invitationOf(test.id, "dup@example.com")).toHaveLength(1);
    expect(await candidateRows("dup@example.com")).toHaveLength(1);
  });

  it("البريد الموجود سابقًا لنفس الاختبار لا ينشئ مكررًا: الدعوة نفسها تُعاد برمز جديد والقديم يبطل", async () => {
    const [before] = await invitationOf(test.id, "sara@example.com");
    await pool().query("UPDATE invitations SET status = 'opened' WHERE id = $1", [before.id]);
    const oldMail = await invitationMailTo(pool(), company.companyId, "sara@example.com");
    const res = await send(test.id, { emails: ["Sara@example.com", "nour@example.com"] });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ created: 1, resent: 1, skipped: 0, sent: 2 });

    // صف واحد كما كان (لا مكرر)، بحالة «مرسلة» وبرمز جديد
    const after = await invitationOf(test.id, "sara@example.com");
    expect(after).toHaveLength(1);
    expect(after[0].id).toBe(before.id);
    expect(after[0].status).toBe("sent");
    expect(after[0].token_hash).not.toBe(before.token_hash);
    expect(new Date(after[0].sent_at).getTime()).toBeGreaterThan(new Date(before.sent_at).getTime());
    expect(await candidateRows("sara@example.com")).toHaveLength(1);
    expect((await auditRow("invitation.send", test.id)).meta).toMatchObject({ created: 1, resent: 1, skipped: 0 });

    // الرسالة الجديدة تحمل الرمز الجديد (تجزئته هي المحفوظة)، والرابط القديم لم يعد يفتح صفحة التعريف
    const newMail = await invitationMailTo(pool(), company.companyId, "sara@example.com");
    expect(newMail!.id).not.toBe(oldMail!.id);
    const oldToken = tokenOfLink(String(oldMail!.payload.link));
    const newToken = tokenOfLink(String(newMail!.payload.link));
    expect(oldToken).not.toBe(newToken);
    expect(createHash("sha256").update(oldToken).digest("hex")).toBe(before.token_hash);
    expect(createHash("sha256").update(newToken).digest("hex")).toBe(after[0].token_hash);
    expectError(await app.inject({ method: "GET", url: `/api/apply/${oldToken}` }), 404, "NOT_FOUND");
    const reopened = await app.inject({ method: "GET", url: `/api/apply/${newToken}` });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(reopened.json()).toMatchObject({ via: "invitation", candidate: { email: "sara@example.com", name: "sara" } });
  });

  it("من بدأ الاختبار أو أنهاه لا تُعاد دعوته: يُتجاهل في الدفعة ولا تتغير حالته ولا تُضاف له رسالة", async () => {
    await pool().query("UPDATE invitations SET status = 'started' WHERE id = (SELECT id FROM invitations WHERE test_id = $1 AND lower(candidate_email) = 'nour@example.com')", [test.id]);
    await pool().query("UPDATE invitations SET status = 'completed' WHERE test_id = $1 AND lower(candidate_email) = 'omar@example.com'", [test.id]);
    const lockedMailsBefore = [
      await invitationMailTo(pool(), company.companyId, "nour@example.com"),
      await invitationMailTo(pool(), company.companyId, "omar@example.com"),
    ];
    const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
    // سارة (فُتحت) ولينا (مرسلة) تُعاد دعوتهما، ونور وعمر يُتجاهلان
    const res = await send(test.id, { emails: ["sara@example.com", "nour@example.com", "omar@example.com", "lina@example.com"] });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ created: 0, resent: 2, skipped: 2, sent: 2 });
    const statuses = (await pool().query("SELECT lower(candidate_email) AS email, status FROM invitations WHERE test_id = $1 ORDER BY candidate_email", [test.id])).rows;
    expect(statuses).toEqual([
      { email: "dup@example.com", status: "sent" },
      { email: "lina@example.com", status: "sent" },
      { email: "nour@example.com", status: "started" },
      { email: "omar@example.com", status: "completed" },
      { email: "sara@example.com", status: "sent" },
    ]);
    // رسالتان فقط: لنور وعمر بقيت رسالتهما القديمة نفسها ولم تُضف أخرى
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore + 2);
    expect((await invitationMailTo(pool(), company.companyId, "nour@example.com"))!.id).toBe(lockedMailsBefore[0]!.id);
    expect((await invitationMailTo(pool(), company.companyId, "omar@example.com"))!.id).toBe(lockedMailsBefore[1]!.id);
  });

  it("سقف الدفعة 200 بريد: ما زاد يُرفض كله مع إرشاد التقسيم ولا يُرسل شيء، والمئتان تمر", async () => {
    const tooMany = Array.from({ length: 201 }, (_, index) => `bulk-${stamp}-${index}@example.com`);
    const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
    const res = await send(test.id, { emails: tooMany });
    const error = expectError(res, 400, "BATCH_TOO_LARGE");
    expect(error.details).toEqual({ max: 200, received: 201 });
    expect(error.message_ar).toMatch(/200/);
    expect(error.message_ar).toMatch(/قسّم/);
    expect(error.message_en).toMatch(/200/);
    expect(error.message_en).toMatch(/split/i);
    expect((await pool().query("SELECT count(*)::int AS n FROM invitations WHERE candidate_email LIKE $1", [`bulk-${stamp}-%`])).rows[0].n).toBe(0);
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);
    // والملف كذلك
    expectError(await send(test.id, { csv_text: `email\n${tooMany.join("\n")}` }), 400, "BATCH_TOO_LARGE");
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);

    const bulk = await publishedTest(app, headers(), { title_ar: "اختبار حد الدفعة" });
    const ok = await send(bulk.id, { emails: tooMany.slice(0, 200) });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json()).toMatchObject({ created: 200, resent: 0, skipped: 0, sent: 200 });
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore + 200);
  });

  it("بريد غير صالح يرفض الدفعة كلها قبل أي إرسال، ورسالة الخطأ عند حقل الإدخال", async () => {
    const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
    const res = await send(test.id, { emails: ["good-one@example.com", "not-an-email", "bad@@example.com"] });
    expect(res.statusCode, res.body).toBe(400);
    const details = JSON.parse(res.body).error.details as FieldErrorsDetails & { invalid?: string[] };
    expect(details.fields).toEqual(["emails"]);
    expect(details.field_errors).toHaveLength(1);
    expect(details.field_errors[0].field).toBe("emails");
    expect(details.field_errors[0].message_ar).toContain("name@example.com");
    expect(details.field_errors[0].message_en).toContain("name@example.com");
    expect(details.invalid).toEqual(["not-an-email", "bad@@example.com"]);
    expect(await invitationOf(test.id, "good-one@example.com")).toHaveLength(0);

    // الملف كذلك: الخطأ عند حقل csv_text
    const csvRes = await send(test.id, { csv_text: "email\nok-one@example.com\nnope\n" });
    expect(csvRes.statusCode, csvRes.body).toBe(400);
    expect(JSON.parse(csvRes.body).error.details.fields).toEqual(["csv_text"]);
    expect(await invitationOf(test.id, "ok-one@example.com")).toHaveLength(0);
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);

    // أشكال مرفوضة من المخطط: قائمة فارغة، أو الحقلان معًا، أو لغة غير معروفة
    for (const body of [
      { emails: [] },
      { emails: ["a@example.com"], csv_text: "b@example.com" },
      { emails: ["a@example.com"], locale: "fr" },
      { csv_text: "a@example.com", locale: "de" },
      { emails: "a@example.com" },
      { emails: ["x".repeat(321)] },
    ]) {
      const rejected = await send(test.id, body);
      expect(rejected.statusCode, `${JSON.stringify(body)} ${rejected.body}`).toBe(400);
      expect(JSON.parse(rejected.body).error.code).toBe("VALIDATION");
    }
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);
  });

  it("ملف CSV: عمود البريد بالاسم العربي أو الأكثر احتواءً على بريد، وصف العناوين يُتخطى، والتكرار دعوة واحدة", async () => {
    const csvTest = await publishedTest(app, headers(), { title_ar: "اختبار الملف" });
    // فاصل «;» وحقول مقتبسة فيها فاصلة، وعلامة BOM في أول الملف
    const csv = `\uFEFF"الاسم";"البريد الإلكتروني"\r\n"سارة";"csv-one@example.com"\r\n"عمر، علي";"csv-two@example.com"\r\n"";"CSV-ONE@example.com"\r\n`;
    const res = await send(csvTest.id, { csv_text: csv });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ created: 2, resent: 0, skipped: 0, sent: 2 });
    const rows = (await pool().query("SELECT lower(candidate_email) AS email FROM invitations WHERE test_id = $1 ORDER BY candidate_email", [csvTest.id])).rows;
    expect(rows.map((row) => row.email)).toEqual(["csv-one@example.com", "csv-two@example.com"]);
    expect((await candidateRows("csv-two@example.com")).map((row) => row.name)).toEqual(["csv-two"]);
    expect((await auditRow("invitation.send", csvTest.id)).meta).toMatchObject({ created: 2, source: "csv" });

    // بلا عنوان: العمود الأكثر احتواءً على بريد وإن لم يكن الأول
    const bare = await send(csvTest.id, { csv_text: `"المسمّى","البريد"\n"محاسب","csv-three@example.com"\n"مدير","csv-four@example.com"\n` });
    expect(bare.statusCode, bare.body).toBe(201);
    expect(bare.json()).toMatchObject({ created: 2, resent: 0, skipped: 0 });
    // عنوان إنجليزي ولاتيني بلا علامات
    const latin = await send(csvTest.id, { csv_text: `Email,Name\ncsv-five@example.com,Sami\ncsv-six@example.com\n` });
    expect(latin.statusCode, latin.body).toBe(201);
    expect(latin.json()).toMatchObject({ created: 2, resent: 0, skipped: 0 });
    expect(await invitationOf(csvTest.id, "csv-three@example.com")).toHaveLength(1);
    expect(await invitationOf(csvTest.id, "csv-five@example.com")).toHaveLength(1);
  });

  it("الدعوات للاختبار المنشور فقط: المسودة والمؤرشف مرفوضان بلا أي إرسال", async () => {
    const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
    const draft = await createTest(app, headers(), { title_ar: "مسودة بلا دعوات", duration_min: 10 });
    const draftRes = await send(draft.id, { emails: ["draft-x@example.com"] });
    const draftError = expectError(draftRes, 409, "TEST_STATE_INVALID");
    expect(draftError.details).toEqual({ reason: "not_published", status: "draft" });

    const archived = await publishedTest(app, headers(), { title_ar: "اختبار مؤرشف" });
    const archive = await app.inject({ method: "POST", url: `/api/tests/${archived.id}/archive`, headers: headers() });
    expect(archive.statusCode, archive.body).toBe(200);
    const archivedRes = await send(archived.id, { emails: ["archived-x@example.com"] });
    const archivedError = expectError(archivedRes, 409, "TEST_STATE_INVALID");
    expect(archivedError.details).toEqual({ reason: "archived", status: "archived" });

    expect(await invitationOf(draft.id, "draft-x@example.com")).toHaveLength(0);
    expect(await invitationOf(archived.id, "archived-x@example.com")).toHaveLength(0);
    expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);
  });

  it("معاينة نص الرسالة: بلغة الاختيار أو الافتراضية للشركة، وهي النص نفسه الذي يُرسل", async () => {
    const previewTest = await publishedTest(app, headers(), { title_ar: "اختبار المعاينة" });
    const preview = async (testId: string, query = "", h: Headers = headers()) =>
      app.inject({ method: "GET", url: `/api/tests/${testId}/invitations/preview${query}`, headers: h });

    const arRes = await preview(previewTest.id);
    expect(arRes.statusCode, arRes.body).toBe(200);
    const ar = arRes.json() as InvitationPreview;
    expect(ar.locale).toBe("ar");
    expect(ar.subject).toBe(`دعوة لإجراء اختبار مهندس واجهات — ${companyName}`);
    for (const fragment of [companyName, "اختبار المعاينة", "عدد الأسئلة: 3", "المدة: 20 دقيقة", "الرد بالنتيجة: خلال 7 أيام", "http://test.local/#/apply/…"]) {
      expect(ar.body).toContain(fragment);
    }
    const enRes = await preview(previewTest.id, "?locale=en");
    expect(enRes.statusCode, enRes.body).toBe(200);
    const en = enRes.json() as InvitationPreview;
    expect(en.locale).toBe("en");
    expect(en.subject).toBe(`Invitation to take the Frontend Engineer assessment — ${companyName}`);
    expect(en.body).toContain("Frontend assessment");

    // النص المرسل هو نفسه: يختلف فقط بالرابط الحقيقي وتاريخ الصلاحية
    await send(previewTest.id, { emails: ["sara.ali@example.com"], locale: "en" });
    const mail = await invitationMailTo(pool(), company.companyId, "sara.ali@example.com");
    const rendered = renderEmail("invitation", mail!.payload);
    const withoutLinkAndDate = (body: string) =>
      body
        .split("\n")
        .filter((line) => !line.includes("/#/apply/") && !/valid until|صالح حتى/.test(line))
        .join("\n");
    expect(rendered.subject).toBe(en.subject);
    expect(withoutLinkAndDate(rendered.body)).toBe(withoutLinkAndDate(en.body));
    expect(String(mail!.payload.link)).toMatch(/^http:\/\/test\.local\/#\/apply\/[A-Za-z0-9_-]{20,64}$/);

    // لغة غير معروفة 400، واختبار شركة أخرى غير موجود
    expectError(await preview(previewTest.id, "?locale=fr"), 400, "VALIDATION");
    expectError(await preview(previewTest.id, "?locale=ar", other.ownerJar.header()), 404, "NOT_FOUND");
    expectError(await preview("00000000-0000-4000-8000-000000000000"), 404, "NOT_FOUND");

    // لغة الشركة الافتراضية تسقط إلى المعاينة عندما لا تختار لغة
    await pool().query("UPDATE companies SET default_locale = 'en' WHERE id = $1", [other.companyId]);
    const otherTest = await publishedTest(app, other.ownerJar.header(), { title_ar: "اختبار شركة أخرى", title_en: "Other assessment" });
    const otherName = (await pool().query("SELECT name FROM companies WHERE id = $1", [other.companyId])).rows[0].name as string;
    const defaulted = await preview(otherTest.id, "", other.ownerJar.header());
    expect(defaulted.statusCode, defaulted.body).toBe(200);
    expect(defaulted.json().locale).toBe("en");
    expect(defaulted.json().subject).toBe(`Invitation to take the Frontend Engineer assessment — ${otherName}`);
    expect(defaulted.json().body).toContain("Test: Other assessment");
  });

  it("قائمة الدعوات مع عدادات الحالات الخمس، والفلتر والبحث والصفحات", async () => {
    const listTest = await publishedTest(app, headers(), { title_ar: "اختبار القائمة" });
    const emails = Array.from({ length: 6 }, (_, index) => `list-${index + 1}@example.com`);
    expect((await send(listTest.id, { emails })).statusCode).toBe(201);

    // حالات واقعية: فتح صفحة التعريف، وبدء محاولة، وانتهاء صلاحية، وتسليم (المعلم الرابع)، والبقية مرسلة
    const tokenOf = async (email: string) => tokenOfLink(String((await invitationMailTo(pool(), company.companyId, email))!.payload.link));
    expect((await app.inject({ method: "GET", url: `/api/apply/${await tokenOf(emails[0]!)}` })).statusCode).toBe(200);
    const start = await app.inject({
      method: "POST",
      url: "/api/attempts/start",
      payload: { invitation_token: await tokenOf(emails[1]!), consent: true, locale: "ar" },
    });
    expect(start.statusCode, start.body).toBe(201);
    await pool().query("UPDATE invitations SET status = 'completed' WHERE test_id = $1 AND lower(candidate_email) = $2", [listTest.id, emails[2]]);
    await pool().query("UPDATE invitations SET status = 'expired', expires_at = now() - interval '1 day' WHERE test_id = $1 AND lower(candidate_email) = $2", [
      listTest.id,
      emails[3],
    ]);

    const all = await list(listTest.id);
    const counts = { sent: 2, opened: 1, started: 1, completed: 1, expired: 1, total: 6 };
    expect(all.counts).toEqual(counts);
    expect(all).toMatchObject({ total: 6, total_pages: 1, page: 1, page_size: 20 });
    expect(all.items).toHaveLength(6);
    expect(all.items.map((item) => item.status).sort()).toEqual(["completed", "expired", "opened", "sent", "sent", "started"]);
    const opened = all.items.find((item) => item.candidate_email === emails[0])!;
    expect(opened).toMatchObject({ candidate_email: emails[0], candidate_name: "list-1", status: "opened", locale: "ar" });
    expect(Number.isFinite(Date.parse(opened.sent_at))).toBe(true);
    expect(Number.isFinite(Date.parse(opened.expires_at))).toBe(true);
    expect(Number.isFinite(Date.parse(opened.created_at))).toBe(true);

    // الفلتر يضيّق الصفوف ولا يمس العدادات (تظهر مع كل قائمة)
    const onlyOpened = await list(listTest.id, "?status=opened");
    expect(onlyOpened.items.map((item) => item.candidate_email)).toEqual([emails[0]]);
    expect(onlyOpened.total).toBe(1);
    expect(onlyOpened.counts).toEqual(counts);
    // البحث يضيّق الصفوف والعدادات معًا — بالبريد أو باسم المتقدم
    const byEmail = await list(listTest.id, "?q=list-2%40");
    expect(byEmail.items.map((item) => item.candidate_email)).toEqual([emails[1]]);
    expect(byEmail.counts).toEqual({ sent: 0, opened: 0, started: 1, completed: 0, expired: 0, total: 1 });
    const byName = await list(listTest.id, "?q=list-3");
    expect(byName.items.map((item) => item.candidate_email)).toEqual([emails[2]]);
    expect(byName.counts.total).toBe(1);
    // محارف النمط وحدها لا تجعل البحث واسعًا: تُعامل كبحث فارغ داخل الاختبار نفسه
    const wildcards = await list(listTest.id, "?q=%25_");
    expect(wildcards.counts.total).toBe(6);
    // الصفحات
    const paged = await list(listTest.id, "?page_size=2&page=2");
    expect(paged).toMatchObject({ page: 2, page_size: 2, total: 6, total_pages: 3 });
    expect(paged.items).toHaveLength(2);
    const firstPageIds = new Set((await list(listTest.id, "?page_size=2&page=1")).items.map((item) => item.id));
    for (const item of paged.items) expect(firstPageIds.has(item.id)).toBe(false);

    for (const query of ["?page=0", "?page_size=101", "?status=weird", "?q=" + "x".repeat(101), "?page=1.5"]) {
      expectError(await app.inject({ method: "GET", url: `/api/tests/${listTest.id}/invitations${query}`, headers: headers() }), 400, "VALIDATION");
    }
    // اختبار شركة أخرى غير موجود
    expectError(await app.inject({ method: "GET", url: `/api/tests/${listTest.id}/invitations`, headers: other.ownerJar.header() }), 404, "NOT_FOUND");
  });

  it("إعادة الإرسال الفردي: رمز جديد وصلاحية جديدة بلغة الدعوة أو لغة مختارة، و«بدأ/أنهى» مرفوضة بدعوة مقفلة", async () => {
    const resendTest = await publishedTest(app, headers(), { title_ar: "اختبار الإعادة الفردية" });
    const emails = Array.from({ length: 4 }, (_, index) => `resend-${index + 1}@example.com`);
    expect((await send(resendTest.id, { emails })).statusCode).toBe(201);
    const [r1, r2, r3, r4] = (await pool().query("SELECT id, lower(candidate_email) AS email FROM invitations WHERE test_id = $1 ORDER BY candidate_email", [resendTest.id])).rows;
    const tokenOf = async (email: string) => tokenOfLink(String((await invitationMailTo(pool(), company.companyId, email))!.payload.link));
    await pool().query("UPDATE invitations SET status = 'opened' WHERE id = $1", [r1.id]);
    await pool().query("UPDATE invitations SET status = 'expired', expires_at = now() - interval '2 days' WHERE id = $1", [r2.id]);
    const started = await app.inject({ method: "POST", url: "/api/attempts/start", payload: { invitation_token: await tokenOf(emails[2]!), consent: true, locale: "ar" } });
    expect(started.statusCode, started.body).toBe(201);
    await pool().query("UPDATE invitations SET status = 'completed' WHERE id = $1", [r4.id]);
    const resend = (id: string, body: Loose = {}) => app.inject({ method: "POST", url: `/api/invitations/${id}/resend`, headers: headers(), payload: body });

    // «فُتحت» → بلا لغة: لغة الدعوة كما هي
    const [before] = await invitationOf(resendTest.id, emails[0]!);
    const oldMail = await invitationMailTo(pool(), company.companyId, emails[0]!);
    const res1 = await resend(r1.id);
    expect(res1.statusCode, res1.body).toBe(200);
    const body1 = res1.json();
    expect(body1.id).toBe(r1.id);
    expect(body1.status).toBe("sent");
    expect(body1.locale).toBe("ar");
    expect(Date.parse(body1.expires_at) - Date.parse(body1.sent_at)).toBeGreaterThan(13.9 * DAY_MS);
    const [after] = await invitationOf(resendTest.id, emails[0]!);
    expect(after.status).toBe("sent");
    expect(after.token_hash).not.toBe(before.token_hash);
    expect(new Date(after.expires_at).getTime()).toBeGreaterThan(new Date(before.expires_at).getTime() - 1000);
    expect(new Date(after.expires_at).getTime()).toBe(Date.parse(body1.expires_at));
    const newMail = await invitationMailTo(pool(), company.companyId, emails[0]!);
    expect(newMail!.id).not.toBe(oldMail!.id);
    expect(createHash("sha256").update(tokenOfLink(String(newMail!.payload.link))).digest("hex")).toBe(after.token_hash);
    expect(newMail!.payload.locale).toBe("ar");
    const audit = await auditRow("invitation.resend", r1.id);
    expect(audit.actor_id).toBe(company.ownerId);
    expect(audit.meta).toEqual({ locale: "ar" });

    // «انتهت صلاحيتها» تُعاد أيضًا، وبلغة مختارة تصبح لغة الدعوة
    const res2 = await resend(r2.id, { locale: "en" });
    expect(res2.statusCode, res2.body).toBe(200);
    expect(res2.json()).toMatchObject({ id: r2.id, status: "sent", locale: "en" });
    const [after2] = await invitationOf(resendTest.id, emails[1]!);
    expect(after2).toMatchObject({ status: "sent", locale: "en" });
    expect((await invitationMailTo(pool(), company.companyId, emails[1]!))!.payload.locale).toBe("en");

    // «بدأ» و«أنهى»: لا إعادة
    for (const [row, email, status] of [
      [r3, emails[2], "started"],
      [r4, emails[3], "completed"],
    ] as const) {
      const mailsBefore = await mailCount(pool(), company.companyId, "invitation");
      const locked = await resend(row.id);
      const error = expectError(locked, 409, "INVITATION_LOCKED");
      expect(error.details).toEqual({ status });
      expect(error.message_ar).toMatch(/بدأ|أنهى/);
      const [unchanged] = await invitationOf(resendTest.id, email!);
      expect(unchanged.status).toBe(status);
      expect(await mailCount(pool(), company.companyId, "invitation")).toBe(mailsBefore);
    }

    // معرّف مجهول أو غير صالح، ولغة غير معروفة
    expectError(await resend("00000000-0000-4000-8000-000000000000"), 404, "NOT_FOUND");
    expectError(await resend("not-a-uuid"), 404, "NOT_FOUND");
    expectError(await resend(r1.id, { locale: "fr" }), 400, "VALIDATION");

    // اختبار مؤرشف: لا إعادة (البند 14)
    const archivedResend = await publishedTest(app, headers(), { title_ar: "اختبار إعادة مؤرشف" });
    expect((await send(archivedResend.id, { emails: ["resend-archived@example.com"] })).statusCode).toBe(201);
    const archivedRow = (await invitationOf(archivedResend.id, "resend-archived@example.com"))[0];
    expect((await app.inject({ method: "POST", url: `/api/tests/${archivedResend.id}/archive`, headers: headers() })).statusCode).toBe(200);
    const archivedError = expectError(await resend(archivedRow.id), 409, "TEST_STATE_INVALID");
    expect(archivedError.details).toMatchObject({ reason: "archived" });
  });

  it("رسائل الدعوة تُسلَّم من الطابور مرة واحدة، فيتحول صفها إلى «مرسلة» (شرط الخروج: البريد يصل)", async () => {
    const queueTest = await publishedTest(app, headers(), { title_ar: "اختبار الطابور" });
    const emails = ["queue-1@example.com", "queue-2@example.com", "queue-3@example.com"];
    expect((await send(queueTest.id, { emails })).statusCode).toBe(201);
    const mine = () =>
      pool().query<MailRow>(
        "SELECT id, to_email, payload, status FROM email_log WHERE company_id = $1 AND template = 'invitation' AND lower(to_email) = ANY($2::text[])",
        [company.companyId, emails],
      );
    expect((await mine()).rows.map((row) => row.status)).toEqual(["queued", "queued", "queued"]);

    const delivered = (await drainMailQueue(pool())).filter((email) => emails.includes(email)).sort();
    expect(delivered).toEqual([...emails].sort());

    const rows = (await mine()).rows;
    expect(rows.map((row) => row.status)).toEqual(["sent", "sent", "sent"]);
    for (const row of rows) {
      // الحمولة هي ما يرسم النص: شركة ووظيفة ومدة وعدد أسئلة ورابط
      expect(row.payload).toMatchObject({ company_name: companyName, job_title: "مهندس واجهات", duration_min: 20, question_count: 3 });
      expect(String(row.payload.link)).toMatch(/^http:\/\/test\.local\/#\/apply\/[A-Za-z0-9_-]{20,64}$/);
    }
    // لا تسليم ثانٍ
    expect((await drainMailQueue(pool())).filter((email) => emails.includes(email))).toEqual([]);
  });

  it("نفس البريد في شركتين: متقدم ودعوة في كل شركة، وبيانات الأولى لا تُمس", async () => {
    const shared = "shared@example.com";
    expect((await send(test.id, { emails: [shared] })).statusCode).toBe(201);
    const mineBefore = (await candidateRows(shared))[0];
    const otherTest = await publishedTest(app, other.ownerJar.header(), { title_ar: "اختبار شركة أخرى للبريد المشترك" });
    const res = await send(otherTest.id, { emails: ["SHARED@example.com"] }, other.ownerJar.header());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ created: 1, resent: 0, skipped: 0 });
    expect((await candidateRows(shared)).map((row) => row.id)).toEqual([mineBefore.id]);
    const theirs = await candidateRows(shared, other.companyId);
    expect(theirs).toHaveLength(1);
    expect(theirs[0].id).not.toBe(mineBefore.id);
    // إعادة الإرسال في الثانية لا تفتح صفحة الشركة الأولى ولا تغير دعوتها
    expect(await invitationOf(test.id, shared)).toHaveLength(1);
    expect(await invitationOf(otherTest.id, shared)).toHaveLength(1);
  });

  it("بلا جلسة 401، والشركة قيد التفعيل ممنوعة (403)، ومسؤول الموارد له ما للمالك", async () => {
    const authTest = await publishedTest(app, headers(), { title_ar: "اختبار الصلاحيات" });
    const cases: Array<{ method: "GET" | "POST"; url: string; payload?: Loose }> = [
      { method: "POST", url: `/api/tests/${authTest.id}/invitations`, payload: { emails: ["no-session@example.com"] } },
      { method: "GET", url: `/api/tests/${authTest.id}/invitations` },
      { method: "GET", url: `/api/tests/${authTest.id}/invitations/preview` },
      { method: "POST", url: "/api/invitations/00000000-0000-4000-8000-000000000000/resend" },
    ];
    for (const testCase of cases) {
      const res = await app.inject(testCase);
      expectError(res, 401, "UNAUTHORIZED");
    }
    const forbidden = await send(authTest.id, { emails: ["pending@example.com"] }, pending.header());
    expectError(forbidden, 403, "FORBIDDEN");
    expect(await invitationOf(authTest.id, "pending@example.com")).toHaveLength(0);

    const hrId = (await pool().query("SELECT id FROM staff_users WHERE company_id = $1 AND email = $2", [company.companyId, company.hrEmail])).rows[0].id;
    const byHr = await send(authTest.id, { emails: ["by-hr@example.com"] }, company.hrJar.header());
    expect(byHr.statusCode, byHr.body).toBe(201);
    expect((await auditRow("invitation.send", authTest.id)).actor_id).toBe(hrId);
    const listRes = await app.inject({ method: "GET", url: `/api/tests/${authTest.id}/invitations`, headers: company.hrJar.header() });
    expect(listRes.statusCode, listRes.body).toBe(200);
    const resendByHr = await app.inject({ method: "POST", url: `/api/invitations/${(await invitationOf(authTest.id, "by-hr@example.com"))[0].id}/resend`, headers: company.hrJar.header() });
    expect(resendByHr.statusCode, resendByHr.body).toBe(200);
    const previewByHr = await app.inject({ method: "GET", url: `/api/tests/${authTest.id}/invitations/preview`, headers: company.hrJar.header() });
    expect(previewByHr.statusCode, previewByHr.body).toBe(200);
  });
});
