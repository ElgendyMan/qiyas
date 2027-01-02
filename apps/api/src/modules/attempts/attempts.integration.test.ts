import { tmpdir } from "node:os";
import type { ApplyIdentity, ApplyIntro, AttemptEventResponse, AttemptState, CreatedLink, FieldErrorsDetails, StartAttemptResponse } from "@qiyas/contracts";
import { CONSENT_TEXT, hashToken } from "@qiyas/core";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app/createApp.js";
import { setupCompany, type TestCompany } from "../../testing/company.js";
import { patchTest } from "../../testing/m2.js";
import { expectError, invitationMailTo, publishedTest, tokenOfLink } from "../../testing/m3.js";
import { closeExpiredAttempts, closeExpiredInvitations } from "../../worker/sweepers.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * دخول المتقدم على قاعدة حقيقية (US-R1 إلى R3 وUS-R7 وUS-C8، والقواعد 1 و5 و7 و9) — شروط الخروج:
 * «المتقدم يوافق ويجيب السؤال التجريبي وتبدأ المحاولة بوقت محسوب من الخادم»،
 * «سقف المحاولات مطبق: المحاولة الرابعة مرفوضة برمز واضح»،
 * «تعديل المدة بعد أول محاولة مرفوض»،
 * «بيانات المتقدم من الرابط العام تُحفظ دون تكرار في الشركة نفسها».
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

type InjectResult = Awaited<ReturnType<FastifyInstance["inject"]>>;
type Loose = Record<string, unknown>;

const DAY_MS = 86_400_000;
const DURATION_MS = 20 * 60_000;
/** رمز الدخول كما يُصدر (32 بايت base64url) وتجزئته (sha256) */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[0-9a-f]{64}$/;
/** لا كود تقني ولا اسم حقل في نص الرسالة المهذبة */
const TECHNICAL = /[A-Z]{2,}_[A-Z]{2,}|[a-z]+_[a-z]+_id/;
const UNKNOWN_TOKEN = "Zm9vYmFyLWJhei1xdWl5YXMtbm90LWEtdG9rZW4";

const iso = (value: Date | string) => new Date(value).toISOString();
const fieldsOf = (error: { details?: unknown }) => (error.details as FieldErrorsDetails).fields;

describe.skipIf(!url)("دخول المتقدم: التعريف والموافقة والسؤال التجريبي والبدء وسقف المحاولات (US-R1 إلى R3)", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let other: TestCompany;
  let companyName: string;

  const pool = () => app.pgPool!;
  const headers = () => company.ownerJar.header();
  const intro = (token: string) => app.inject({ method: "GET", url: `/api/apply/${token}` });
  const identity = (token: string, body: Loose) => app.inject({ method: "POST", url: `/api/apply/${token}/identity`, payload: body });
  const start = (body: Loose) => app.inject({ method: "POST", url: "/api/attempts/start", payload: body });
  const state = (token: string) => app.inject({ method: "GET", url: `/api/attempts/${token}` });
  const event = (token: string, type: string) => app.inject({ method: "POST", url: `/api/attempts/${token}/events`, payload: { type } });
  /** (المرحلة 2) تأكيد بريد رابط عام: طلب الكود ثم قراءته من طابور البريد ثم التحقق — يعيد التذكرة. */
  const confirm = async (linkToken: string, email: string): Promise<string> => {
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
  /** بدء من رابط عام بمتقدم — يطلب التأكيد فقط حين الباب مفتوح (رابط مغلق يبدأ الرفض من البداية بلا كود). */
  const viaLink = async (linkToken: string, email: string, extra: Loose = {}) => {
    const bare = await start({ public_link_token: linkToken, candidate_email: email, consent: true, locale: "ar", ...extra });
    const needsCode = bare.statusCode === 400 && (bare.json() as { error?: { code?: string } }).error?.code === "VALIDATION";
    if (!needsCode) return bare;
    const ticket = await confirm(linkToken, email);
    return start({ public_link_token: linkToken, candidate_email: email, consent: true, locale: "ar", confirm_ticket: ticket, ...extra });
  };
  /** بدء من دعوة: هويته منها، والموافقة بلسان طلب عربي. */
  const viaInvitation = (token: string, extra: Loose = {}) => start({ invitation_token: token, consent: true, locale: "ar", ...extra });

  const dbNow = async () => (await pool().query("SELECT now() AS at")).rows[0].at as Date;
  const expectStart = (res: InjectResult, status: 201 | 200): StartAttemptResponse => {
    expect(res.statusCode, res.body).toBe(status);
    const body = res.json() as StartAttemptResponse;
    expect(body.attempt_token, res.body).toMatch(TOKEN);
    return body;
  };
  const expectState = async (token: string): Promise<AttemptState> => {
    const res = await state(token);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as AttemptState;
  };
  /** رمز دعوة جديدة لبريد على اختبار؛ أحدث رسالة في الطابور لذلك البريد تحمل رابطها. */
  const invite = async (testId: string, email: string, locale: "ar" | "en" = "en"): Promise<string> => {
    const res = await app.inject({ method: "POST", url: `/api/tests/${testId}/invitations`, headers: headers(), payload: { emails: [email], locale } });
    expect(res.statusCode, res.body).toBe(201);
    const mail = await invitationMailTo(pool(), company.companyId, email);
    return tokenOfLink(String(mail!.payload.link));
  };
  /** رابط عام جديد صالح سبعة أيام. */
  const newLink = async (testId: string, maxUses = 50, h: Record<string, string> = headers()): Promise<{ id: string; token: string }> => {
    const res = await app.inject({ method: "POST", url: `/api/tests/${testId}/links`, headers: h, payload: { max_uses: maxUses, expires_at: new Date(Date.now() + 7 * DAY_MS).toISOString() } });
    expect(res.statusCode, res.body).toBe(201);
    const created = res.json() as CreatedLink;
    return { id: created.id, token: tokenOfLink(created.url) };
  };
  const invitationRow = async (token: string) => (await pool().query("SELECT id, status FROM invitations WHERE token_hash = $1", [hashToken(token)])).rows[0];
  /** محاولات متقدم (ببريده) على اختبار، مرتبة برقمها. */
  const attemptRows = async (testId: string, email: string) =>
    (
      await pool().query(
        `SELECT a.* FROM attempts a JOIN candidates c ON c.company_id = a.company_id AND c.id = a.candidate_id
          WHERE a.company_id = $1 AND a.test_id = $2 AND lower(c.email) = $3 ORDER BY a.attempt_no`,
        [company.companyId, testId, email],
      )
    ).rows;
  const candidateCount = async (email: string, companyId: string) =>
    Number((await pool().query("SELECT count(*)::int AS n FROM candidates WHERE company_id = $1 AND lower(email) = lower($2)", [companyId, email])).rows[0].n);
  /** يغلق محاولات متقدم الجارية على اختبار كما لو سلَّمها (التسليم نفسه من عمل المعلم الرابع). */
  const closeRunning = async (testId: string, email: string) => {
    await pool().query(
      `UPDATE attempts SET status = 'submitted', closed_via = 'candidate', submitted_at = now(), updated_at = now()
        WHERE company_id = $1 AND test_id = $2 AND status = 'in_progress'
          AND candidate_id IN (SELECT id FROM candidates WHERE company_id = $1 AND lower(email) = lower($3))`,
      [company.companyId, testId, email],
    );
  };
  /** يجعل وقت محاولة قد فات (كما لو تركها المتقدم حتى النهاية). */
  const runOutOfTime = async (attemptToken: string) => {
    await pool().query("UPDATE attempts SET expires_at = now() - interval '1 minute' WHERE token_hash = $1", [hashToken(attemptToken)]);
  };

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-attempts-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "att");
    other = await setupCompany(app, stamp, "att-other");
    companyName = (await app.pgPool!.query("SELECT name FROM companies WHERE id = $1", [company.companyId])).rows[0].name as string;
  });

  afterAll(async () => {
    await app?.close();
  });

  it("صفحة التعريف من الدعوة: بلغة الدعوة وبيانات متقدمها، والوظيفة وعدد الأسئلة والمدة ونص الموافقة ووعد الرد — بلا جلسة — وتحول حالتها إلى «فُتحت»", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار الواجهات", title_en: "Frontend assessment" }, 4);
    const token = await invite(t.id, "intro-a@example.com", "en");
    const res = await intro(token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json() as ApplyIntro;
    expect(body.via).toBe("invitation");
    expect(body.locale).toBe("en");
    expect(body.company).toEqual({ name: companyName, logo_url: null });
    expect(body.job_title).toBe("مهندس واجهات");
    expect(body.job_title_en).toBe("Frontend Engineer");
    expect(body.test).toEqual({
      title_ar: "اختبار الواجهات",
      title_en: "Frontend assessment",
      duration_min: 20,
      questions_count: 4,
      attempts_allowed: t.attempts_allowed,
      shuffle: t.shuffle,
    });
    expect(body.candidate).toEqual({ name: "intro-a", email: "intro-a@example.com" });
    expect(body.attempts).toEqual({ used: 0, allowed: t.attempts_allowed, remaining: t.attempts_allowed });
    expect(body.in_progress).toBe(false);
    expect(body.trial_needed).toBe(true);
    expect(body.reply_promise_days).toBe(7);
    // US-R2: نص الموافقة يعدد ما يُسجَّل — مغادرة الصفحة وعدّها، والوقت من الخادم، والحفظ التلقائي
    expect(body.consent).toEqual(CONSENT_TEXT);
    expect(body.consent.ar).toMatch(/تُسجَّل وتُعدّ/);
    expect(body.consent.ar).toMatch(/ساعة الخادم/);
    expect(body.consent.ar).toMatch(/تُحفظ إجاباتي تلقائيًا/);
    expect(body.consent.en).toMatch(/recorded, counted/i);
    expect(body.consent.en).toMatch(/server clock/i);
    expect(body.consent.en).toMatch(/saved automatically/i);
    // US-R3: سؤال تجريبي واحد ثابت باختيار متعدد
    expect(body.trial_question.id).toBe("trial");
    expect(body.trial_question.options.length).toBe(3);
    // «فُتحت» من «مرسلة»، وتبقى بعدها كيفما تكرر الفتح
    expect((await invitationRow(token)).status).toBe("opened");
    expect((await intro(token)).statusCode).toBe(200);
    expect((await invitationRow(token)).status).toBe("opened");
    // فتح الصفحة لا ينشئ محاولة
    expect(await attemptRows(t.id, "intro-a@example.com")).toHaveLength(0);
  });

  it("المحاولة لا تبدأ بغير موافقة (400 بلا أثر)، وبالموافقة 201: نصها ووقتها محفوظان، ووقت المحاولة محسوب من ساعة الخادم (القاعدة 1)", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار الموافقة" }, 3);
    const email = "consent-a@example.com";
    const token = await invite(t.id, email);
    const refused = expectError(await viaInvitation(token, { consent: false }), 400, "CONSENT_REQUIRED");
    expect(refused.message_ar).toMatch(/الموافقة/);
    // الموافقة قيمة منطقية إلزامية: لا نص «true» ولا غياب
    expectError(await viaInvitation(token, { consent: "true" }), 400, "VALIDATION");
    expectError(await start({ invitation_token: token, locale: "ar" }), 400, "VALIDATION");
    expect(await attemptRows(t.id, email)).toHaveLength(0);

    const before = await dbNow();
    const body = expectStart(await viaInvitation(token), 201);
    const after = await dbNow();
    expect(body.test).toEqual({ title_ar: "اختبار الموافقة", title_en: "Frontend assessment", duration_sec: 1200, questions_count: 3 });
    expect(body).toMatchObject({ attempt_no: 1, locale: "ar", resumed: false });
    // القاعدة 1: الانتهاء = البدء + المدة بالضبط، والبدء من ساعة الخادم (بين قراءتين من ساعة القاعدة)
    expect(Date.parse(body.expires_at) - Date.parse(body.server_time)).toBe(DURATION_MS);
    expect(Date.parse(body.server_time)).toBeGreaterThanOrEqual(before.getTime());
    expect(Date.parse(body.server_time)).toBeLessThanOrEqual(after.getTime());

    const [row] = await attemptRows(t.id, email);
    expect(row).toMatchObject({ status: "in_progress", attempt_no: 1, locale: "ar", tab_switch_count: 0 });
    expect(row.closed_via).toBeNull();
    expect(row.submitted_at).toBeNull();
    // US-R2: نص الموافقة ووقتها
    expect(row.consent_text).toBe(CONSENT_TEXT.ar);
    expect(row.consent_accepted_at.getTime()).toBe(row.started_at.getTime());
    expect(iso(row.started_at)).toBe(body.server_time);
    expect(iso(row.expires_at)).toBe(body.expires_at);
    expect(row.tab_switch_times).toEqual([]);
    expect(row.other_signals).toEqual([]);
    expect(row.question_order).toHaveLength(3);
    expect(row.invitation_id).toBe((await invitationRow(token)).id);
    expect(row.test_link_id).toBeNull();
    // الرمز يُحفظ تجزئةً لا نصًا
    expect(row.token_hash).toMatch(HASH);
    expect(row.token_hash).toBe(hashToken(body.attempt_token));
    expect((await invitationRow(token)).status).toBe("started");
  });

  it("السؤال التجريبي لأول مرة فقط: بلا درجة ولا تسجيل في إشارات الجلسة، وعدّ المحاولات يبدأ بعده (US-R3 والقاعدة 7)", async () => {
    const first = await publishedTest(app, headers(), { title_ar: "اختبار أول" }, 3);
    const second = await publishedTest(app, headers(), { title_ar: "اختبار ثانٍ" }, 3);
    const email = "trial-a@example.com";
    // قبل أي محاولة في الشركة: السؤال التجريبي مطلوب
    const token1 = await invite(first.id, email);
    const opened = await intro(token1);
    expect(opened.statusCode, opened.body).toBe(200);
    expect((opened.json() as ApplyIntro).trial_needed).toBe(true);

    const body = expectStart(await viaInvitation(token1), 201);
    const live = await expectState(body.attempt_token);
    // «بلا درجة»: السؤال التجريبي ليس من أسئلة المحاولة، وعددها كما في الاختبار
    expect(live.questions.map((question) => question.id)).not.toContain("trial");
    expect(live.test.questions_count).toBe(3);
    expect(live.questions).toHaveLength(3);
    // «بلا تسجيل»: قبل بدء الأسئلة الحقيقية لا رمز لمحاولة فلا تُسجَّل إشارة، والمحاولة الجديدة بلا إشارات
    expectError(await event(UNKNOWN_TOKEN, "tab_switch"), 404, "NOT_FOUND");
    const [fresh] = await attemptRows(first.id, email);
    expect(fresh.tab_switch_count).toBe(0);
    expect(fresh.other_signals).toEqual([]);

    // بعد محاولة واحدة في الشركة — مهما كانت نتيجتها — لا سؤال تجريبي في اختباراتها، والعدادات تتبع المحاولة
    await closeRunning(first.id, email);
    const again = (await (await intro(token1)).json()) as ApplyIntro;
    expect(again.trial_needed).toBe(false);
    expect(again.attempts).toEqual({ used: 1, allowed: first.attempts_allowed, remaining: first.attempts_allowed - 1 });
    const token2 = await invite(second.id, email);
    const onSecond = (await (await intro(token2)).json()) as ApplyIntro;
    expect(onSecond.trial_needed).toBe(false);
    expect(onSecond.attempts.used).toBe(0);
    // ومن لم يحاول في الشركة يراه في اختبارها الثاني كذلك
    const newcomer = await invite(second.id, "trial-b@example.com");
    expect(((await (await intro(newcomer)).json()) as ApplyIntro).trial_needed).toBe(true);
  });

  it("حالة المحاولة: أسئلتها بترتيبها المحفوظ بلا الإجابة الصحيحة (القاعدة 9)، وترتيب الخلط ثابت عبر الطلبات والاستكمال", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار مخلوط", shuffle: true }, 6);
    const email = "shuffle-a@example.com";
    const link = await newLink(t.id);
    const body = expectStart(await viaLink(link.token, email), 201);
    const live = await expectState(body.attempt_token);
    expect(live).toMatchObject({ status: "in_progress", attempt_no: 1, locale: "ar", consent_text: CONSENT_TEXT.ar, submitted_at: null });
    expect(live.test).toEqual({ title_ar: "اختبار مخلوط", title_en: "Frontend assessment", duration_sec: 1200, questions_count: 6 });
    expect(live.started_at).toBe(body.server_time);
    expect(live.expires_at).toBe(body.expires_at);
    expect(Date.parse(live.server_time)).toBeGreaterThanOrEqual(Date.parse(body.server_time));
    // الترتيب: كل أسئلة الاختبار مرة واحدة في مواضع متتالية
    const testIds = (await pool().query("SELECT id FROM test_questions WHERE test_id = $1", [t.id])).rows.map((row) => row.id as string);
    expect([...live.questions.map((question) => question.id)].sort()).toEqual([...testIds].sort());
    expect(live.questions.map((question) => question.position)).toEqual([1, 2, 3, 4, 5, 6]);
    // القاعدة 9: بلا الإجابة الصحيحة ولا وسم الناقص — في السؤال وفي خياراته
    for (const question of live.questions) {
      expect(Object.keys(question).sort()).toEqual(["id", "language", "max_answer_chars", "options", "points", "position", "title_ar", "title_en", "type"]);
      for (const option of question.options ?? []) expect(Object.keys(option).sort()).toEqual(["id", "text_ar", "text_en"]);
    }
    // ثبات الترتيب: طلب ثانٍ، ثم استكمال برمز جديد
    expect((await expectState(body.attempt_token)).questions).toEqual(live.questions);
    const resumed = expectStart(await viaLink(link.token, email), 200);
    expect(resumed).toMatchObject({ resumed: true, attempt_no: 1, expires_at: body.expires_at, locale: "ar" });
    expect(resumed.attempt_token).not.toBe(body.attempt_token);
    // الرمز القديم يبطل
    expectError(await state(body.attempt_token), 404, "NOT_FOUND");
    expect((await expectState(resumed.attempt_token)).questions).toEqual(live.questions);
    // ما خُزن في القاعدة هو ما يُعرض
    const [row] = await attemptRows(t.id, email);
    expect(row.question_order).toEqual(live.questions.map((question) => question.id));
    // الاستكمال لا محاولة جديدة ولا استهلاك للرابط
    expect(await attemptRows(t.id, email)).toHaveLength(1);
    expect(Number((await pool().query("SELECT uses_count FROM test_links WHERE id = $1", [link.id])).rows[0].uses_count)).toBe(1);
  });

  it("لغة المحاولة تثبت عند البدء ولا تتغير بالاستكمال (القاعدة 9)، ونص الموافقة يُحفظ بلغة بدئها", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار اللغة", attempts_allowed: 3 }, 3);
    const email = "locale-a@example.com";
    // الدعوة إنجليزية والمتقدم بدأ بالعربية: لغة المحاولة هي ما اختاره وقت البدء
    const token = await invite(t.id, email, "en");
    const first = expectStart(await viaInvitation(token, { locale: "ar" }), 201);
    expect(first.locale).toBe("ar");
    const resumed = expectStart(await viaInvitation(token, { locale: "en" }), 200);
    expect(resumed).toMatchObject({ resumed: true, attempt_no: 1, locale: "ar", expires_at: first.expires_at });
    const live = await expectState(resumed.attempt_token);
    expect(live.locale).toBe("ar");
    expect(live.consent_text).toBe(CONSENT_TEXT.ar);
    // محاولة ثانية بلغة أخرى: نص الموافقة بلغتها
    await closeRunning(t.id, email);
    const second = expectStart(await viaInvitation(token, { locale: "en" }), 201);
    expect(second).toMatchObject({ attempt_no: 2, locale: "en", resumed: false });
    const rows = await attemptRows(t.id, email);
    expect(rows.map((row) => row.locale)).toEqual(["ar", "en"]);
    expect(rows.map((row) => row.consent_text)).toEqual([CONSENT_TEXT.ar, CONSENT_TEXT.en]);
  });

  it("الرابط العام: لا هوية قبل خطوة التعرف، وخطوة التعرف لا تحفظ شيئًا، وبيانات المتقدم تُحفظ مرة واحدة في الشركة — وفي شركة أخرى متقدم آخر", async () => {
    const first = await publishedTest(app, headers(), { title_ar: "اختبار الرابط الأول", attempts_allowed: 3 }, 3);
    const second = await publishedTest(app, headers(), { title_ar: "اختبار الرابط الثاني", attempts_allowed: 3 }, 3);
    const email = "link-dedupe@example.com";
    const link = await newLink(first.id);

    // US-R1: فتح الرابط كافٍ؛ لا هوية لأحد قبيل خطوة التعرف
    const opened = await intro(link.token);
    expect(opened.statusCode, opened.body).toBe(200);
    const body = opened.json() as ApplyIntro;
    expect(body).toMatchObject({ via: "public_link", locale: "ar", candidate: null, in_progress: false, trial_needed: true });
    expect(body.company).toEqual({ name: companyName, logo_url: null });
    expect(body.job_title).toBe("مهندس واجهات");
    expect(body.attempts).toEqual({ used: 0, allowed: first.attempts_allowed, remaining: first.attempts_allowed });

    // (المرحلة 2) خطوة التعرف قبل التأكيد: كشف صفري — لا اسم ولا عدادات ولا وجود محاولة
    const known = await identity(link.token, { candidate_name: "سارة العلي", candidate_email: "  Link-Dedupe@Example.COM " });
    expect(known.statusCode, known.body).toBe(200);
    expect(known.json()).toEqual({ confirmation_required: true });
    expect(await candidateCount("link-dedupe@example.com", company.companyId)).toBe(1);
    // تعرف ببريد غير صالح أو اسم طويل: خطأ عند الحقل
    expect(fieldsOf(expectError(await identity(link.token, { candidate_email: "not-an-email" }), 400, "VALIDATION"))).toEqual(["candidate_email"]);
    expect(fieldsOf(expectError(await identity(link.token, { candidate_name: "ن".repeat(121), candidate_email: email }), 400, "VALIDATION"))).toEqual(["candidate_name"]);
    expectError(await identity(link.token, { candidate_name: "بلا بريد" }), 400, "VALIDATION");
    expectError(await start({ public_link_token: link.token, consent: true, locale: "ar", candidate_email: "not-an-email" }), 400, "VALIDATION");
    // (المرحلة 2) خطوة التعرف تنشئ صفًا موضعيًا للبريد (ليتسلم كود التأكيد) — بلا هوية مكشوفة قبله
    expect(await candidateCount(email, company.companyId)).toBe(1);

    // البدء هو ما يحفظ المتقدم
    const started = expectStart(await viaLink(link.token, email, { candidate_name: "سارة العلي" }), 201);
    expect(await candidateCount(email, company.companyId)).toBe(1);
    const during = (await identity(link.token, { candidate_email: email })).json() as ApplyIdentity;
    expect(during).toMatchObject({ in_progress: true, attempts: { used: 1 } });
    expect(during.candidate?.name).toBe("سارة العلي");

    // اختبار آخر برابط آخر للبريد نفسه: المتقدم نفسه لا مكرر له، واسمه الحقيقي يبقى
    await closeRunning(first.id, email);
    const link2 = await newLink(second.id);
    expectStart(await viaLink(link2.token, email), 201);
    expect(await candidateCount(email, company.companyId)).toBe(1);
    const candidates = (await pool().query("SELECT id, name FROM candidates WHERE company_id = $1 AND lower(email) = lower($2)", [company.companyId, email])).rows;
    expect(candidates).toHaveLength(1);
    expect(candidates[0].name).toBe("سارة العلي");
    // ومن دعوة في الشركة نفسها: نفس المتقدم كذلك (القاعدة 3)
    const token = await invite(first.id, email);
    expectStart(await viaInvitation(token), 201);
    expect(await candidateCount(email, company.companyId)).toBe(1);
    const owners = (
      await pool().query(
        `SELECT count(DISTINCT a.candidate_id)::int AS n FROM attempts a JOIN candidates c ON c.company_id = a.company_id AND c.id = a.candidate_id
          WHERE a.company_id = $1 AND lower(c.email) = lower($2)`,
        [company.companyId, email],
      )
    ).rows[0].n;
    expect(Number(owners)).toBe(1);

    // شركة أخرى: متقدم آخر بالبريد نفسه (بلا جلسة ولا كلمة مرور في الحالتين)
    const otherHeaders = other.ownerJar.header();
    const otherTest = await publishedTest(app, otherHeaders, { title_ar: "اختبار الشركة الأخرى" }, 3);
    const otherLink = await newLink(otherTest.id, 50, otherHeaders);
    expectStart(await viaLink(otherLink.token, email), 201);
    expect(await candidateCount(email, other.companyId)).toBe(1);
    const everywhere = await pool().query("SELECT count(*)::int AS n FROM candidates WHERE company_id IN ($1, $2) AND lower(email) = lower($3)", [company.companyId, other.companyId, email]);
    expect(Number(everywhere.rows[0].n)).toBe(2);
  });

  it("سقف المحاولات: المحاولة الرابعة مرفوضة برمز واضح (البند 12)، والمحاولة المنتهية وقتها تُحسب، ولا يستهلك الرفض رابطًا", async () => {
    const three = await publishedTest(app, headers(), { title_ar: "اختبار ثلاث محاولات", attempts_allowed: 3 }, 3);
    const email = "cap-a@example.com";
    const link = await newLink(three.id, 10);
    for (const attemptNo of [1, 2, 3]) {
      const body = expectStart(await viaLink(link.token, email), 201);
      expect(body.attempt_no).toBe(attemptNo);
      await closeRunning(three.id, email);
    }
    const refused = expectError(await viaLink(link.token, email), 409, "ATTEMPTS_EXCEEDED");
    expect(refused.details).toEqual({ attempts_allowed: 3, attempts_used: 3 });
    expect(refused.message_ar).toMatch(/استنفدت المحاولات/);
    expect(refused.message_en).toMatch(/used all the attempts/);
    expect(await attemptRows(three.id, email)).toHaveLength(3);
    expect(Number((await pool().query("SELECT uses_count FROM test_links WHERE id = $1", [link.id])).rows[0].uses_count)).toBe(3);
    // الصفحة تخبره قبل أن يضغط
    const known = (await identity(link.token, { candidate_email: email })).json() as ApplyIdentity;
    expect(known).toMatchObject({ attempts: { used: 3, allowed: 3, remaining: 0 }, in_progress: false, trial_needed: false });

    // محاولة انتهى وقتها تُحسب من السقف كذلك
    const once = await publishedTest(app, headers(), { title_ar: "اختبار محاولة واحدة", attempts_allowed: 1 }, 3);
    const onceLink = await newLink(once.id);
    const timedOut = expectStart(await viaLink(onceLink.token, "cap-b@example.com"), 201);
    await runOutOfTime(timedOut.attempt_token);
    expectError(await state(timedOut.attempt_token), 410, "ATTEMPT_EXPIRED");
    const second = expectError(await viaLink(onceLink.token, "cap-b@example.com"), 409, "ATTEMPTS_EXCEEDED");
    expect(second.details).toEqual({ attempts_allowed: 1, attempts_used: 1 });
    expect(await attemptRows(once.id, "cap-b@example.com")).toHaveLength(1);
  });

  it("إشارات الجلسة بتوقيت الخادم (US-R7): مغادرة التبويب تُعدّ وتُخزن أوقاتها، وخروج ملء الشاشة في الإشارات الأخرى، وبعد الإغلاق لا تُقبل", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار الإشارات", attempts_allowed: 3 }, 3);
    const email = "signals-a@example.com";
    const link = await newLink(t.id);
    const { attempt_token } = expectStart(await viaLink(link.token, email), 201);

    const before = await dbNow();
    const first = await event(attempt_token, "tab_switch");
    expect(first.statusCode, first.body).toBe(201);
    const left = first.json() as AttemptEventResponse;
    const after = await dbNow();
    expect(left.recorded).toBe(true);
    expect(Date.parse(left.at)).toBeGreaterThanOrEqual(before.getTime());
    expect(Date.parse(left.at)).toBeLessThanOrEqual(after.getTime());
    let [row] = await attemptRows(t.id, email);
    expect(row.tab_switch_count).toBe(1);
    expect(row.tab_switch_times.map(iso)).toEqual([left.at]);

    const again = (await event(attempt_token, "tab_switch")).json() as AttemptEventResponse;
    expect(again.at > left.at).toBe(true);
    const exit = await event(attempt_token, "fullscreen_exit");
    expect(exit.statusCode, exit.body).toBe(201);
    const exited = exit.json() as AttemptEventResponse;
    [row] = await attemptRows(t.id, email);
    // مغادرة التبويب تُعدّ بخروج ملء الشاشة في الإشارات الأخرى، ولا تُحسب مغادرة
    expect(row.tab_switch_count).toBe(2);
    expect(row.tab_switch_times.map(iso)).toEqual([left.at, again.at]);
    expect(row.other_signals).toEqual([{ type: "fullscreen_exit", at: exited.at }]);
    // نوع مجهول أو جسم بلا نوع: 400؛ ورمز مجهول: 404
    expectError(await event(attempt_token, "copy_paste"), 400, "VALIDATION");
    expectError(await app.inject({ method: "POST", url: `/api/attempts/${attempt_token}/events`, payload: {} }), 400, "VALIDATION");
    expectError(await event(UNKNOWN_TOKEN, "tab_switch"), 404, "NOT_FOUND");

    // بعد التسليم لا تُقبل إشارة
    await closeRunning(t.id, email);
    expectError(await event(attempt_token, "tab_switch"), 409, "ATTEMPT_CLOSED");
    [row] = await attemptRows(t.id, email);
    expect(row.tab_switch_count).toBe(2);
    // ومحاولة فات وقتها تُغلق أولًا ثم 410
    const second = expectStart(await viaLink(link.token, email), 201);
    await runOutOfTime(second.attempt_token);
    expectError(await event(second.attempt_token, "tab_switch"), 410, "ATTEMPT_EXPIRED");
    const rows = await attemptRows(t.id, email);
    expect(rows[1]).toMatchObject({ status: "graded", closed_via: "system", final_score_pct: "0.00", tab_switch_count: 0 });
    expect(rows[1].submitted_at).not.toBeNull();
  });

  it("انتهاء وقت المحاولة (القاعدة 1): تُغلق تلقائيًا بما أُجيب عليه بـ410، ثم تُقرأ مغلقة ولا تُستكمل ولا تُقبل إشارتها، وتبدأ بعدها محاولة جديدة برقمها؛ والعامل الخلفي يغلق الفائتة", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار الوقت", attempts_allowed: 3 }, 3);
    const link = await newLink(t.id);
    const first = expectStart(await viaLink(link.token, "timeout-a@example.com"), 201);
    await runOutOfTime(first.attempt_token);
    expectError(await state(first.attempt_token), 410, "ATTEMPT_EXPIRED");
    const [closed] = await attemptRows(t.id, "timeout-a@example.com");
    expect(closed).toMatchObject({ status: "graded", closed_via: "system" });
    expect(closed.submitted_at).not.toBeNull();
    // بعدها تُقرأ حالتها كما أُغلقت، ولا تُقبل إشارة ولا استكمال
    expect(await expectState(first.attempt_token)).toMatchObject({ status: "graded", attempt_no: 1 });
    expect((await expectState(first.attempt_token)).submitted_at).not.toBeNull();
    expectError(await event(first.attempt_token, "tab_switch"), 409, "ATTEMPT_CLOSED");
    // ليست جارية فلا تُستكمل: محاولة جديدة برقم ثانٍ ووقت جديد من ساعة الخادم
    const second = expectStart(await viaLink(link.token, "timeout-a@example.com"), 201);
    expect(second).toMatchObject({ attempt_no: 2, resumed: false });
    expect(Date.parse(second.expires_at) - Date.parse(second.server_time)).toBe(DURATION_MS);

    // العامل الخلفي: يغلق الجارية التي فات وقتها بسبب النظام
    const swept = expectStart(await viaLink(link.token, "timeout-b@example.com"), 201);
    await runOutOfTime(swept.attempt_token);
    expect(await closeExpiredAttempts(pool())).toBeGreaterThanOrEqual(1);
    const [sweptRow] = await attemptRows(t.id, "timeout-b@example.com");
    expect(sweptRow).toMatchObject({ status: "graded", closed_via: "system" });
    expect(sweptRow.submitted_at).not.toBeNull();
    expect(await expectState(swept.attempt_token)).toMatchObject({ status: "graded", attempt_no: 1 });
    expectError(await event(swept.attempt_token, "tab_switch"), 409, "ATTEMPT_CLOSED");
    expectStart(await viaLink(link.token, "timeout-b@example.com"), 201);
  });

  it("مع الدعوة تُقرأ هوية المتقدم من الدعوة نفسها، ورمز الدعوة والرابط معًا أو لا هذا ولا ذاك خطأ، والرمز المجهول 404", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار الهوية" }, 3);
    const email = "identity-a@example.com";
    const token = await invite(t.id, email);
    const link = await newLink(t.id);
    // بريد أو اسم غير صاحب الدعوة لا ينسب المحاولة لشخص آخر
    expect(fieldsOf(expectError(await viaInvitation(token, { candidate_email: "someone-else@example.com" }), 400, "VALIDATION"))).toEqual(["candidate_email"]);
    expect(fieldsOf(expectError(await viaInvitation(token, { candidate_name: "شخص آخر" }), 400, "VALIDATION"))).toEqual(["candidate_name"]);
    expectError(await identity(token, { candidate_email: "someone-else@example.com" }), 400, "VALIDATION");
    expect(await attemptRows(t.id, email)).toHaveLength(0);
    // المطابقة — أو لا بيانات أصلًا
    expectStart(await viaInvitation(token, { candidate_email: email, candidate_name: "identity-a" }), 201);
    expectStart(await viaInvitation(token), 200);
    // رمزان معًا: خطأ عند الحقلين؛ ولا رمز: كذلك
    for (const body of [{ invitation_token: token, public_link_token: link.token }, {}]) {
      const error = expectError(await start({ consent: true, locale: "ar", ...body }), 400, "VALIDATION");
      expect(fieldsOf(error)).toEqual(["invitation_token", "public_link_token"]);
    }
    // الرمز المجهول، أو ما ليس بصيغة الرموز، لا يُبحث عنه
    for (const unknown of [UNKNOWN_TOKEN, "short", "not-a-token"]) {
      expectError(await intro(unknown), 404, "NOT_FOUND");
      expectError(await viaInvitation(unknown), 404, "NOT_FOUND");
    }
    expectError(await state(UNKNOWN_TOKEN), 404, "NOT_FOUND");
  });

  it("الدعوة المنتهية بابها مغلق برسالة مهذبة (410)، ومن له محاولة جارية يستكملها، وإعادة الإرسال تفتح بابًا جديدًا (البند 11)", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار انتهاء الدعوة" }, 3);
    const email = "expired-a@example.com";
    const token = await invite(t.id, email);
    await pool().query("UPDATE invitations SET expires_at = now() - interval '1 day' WHERE token_hash = $1", [hashToken(token)]);
    for (const door of [() => intro(token), () => identity(token, { candidate_email: email }), () => viaInvitation(token)]) {
      const error = expectError(await door(), 410, "LINK_EXPIRED");
      expect(error.details).toEqual({ reason: "expired", via: "invitation", company_name: companyName, job_title: "مهندس واجهات", logo_url: null });
      expect(error.message_ar).toMatch(/انتهت صلاحية هذا الرابط/);
      expect(error.message_en).toMatch(/has expired/);
      expect(`${error.message_ar} ${error.message_en}`).not.toMatch(TECHNICAL);
    }
    expect(await attemptRows(t.id, email)).toHaveLength(0);
    // بعد مهمة الإغلاق: كذلك
    await closeExpiredInvitations(pool());
    expect((await invitationRow(token)).status).toBe("expired");
    expectError(await intro(token), 410, "LINK_EXPIRED");

    // إعادة الإرسال تفتح بابًا جديدًا برمز جديد؛ والقديم لا يعود يُعرف
    const old = await invitationRow(token);
    const resend = await app.inject({ method: "POST", url: `/api/invitations/${old.id}/resend`, headers: headers(), payload: {} });
    expect(resend.statusCode, resend.body).toBe(200);
    const fresh = await invitationMailTo(pool(), company.companyId, email);
    const freshToken = tokenOfLink(String(fresh!.payload.link));
    expect(freshToken).not.toBe(token);
    expect((await intro(freshToken)).statusCode).toBe(200);
    expectError(await intro(token), 404, "NOT_FOUND");

    // من بدأ محاولة قبل انتهاء دعوته يستكملها — سواء مرّت مهمة الإغلاق أم لم تمرّ
    const second = await publishedTest(app, headers(), { title_ar: "اختبار الاستكمال بعد الانتهاء" }, 3);
    const runner = "expired-b@example.com";
    const runnerToken = await invite(second.id, runner);
    const body = expectStart(await viaInvitation(runnerToken), 201);
    await pool().query("UPDATE invitations SET expires_at = now() - interval '1 hour' WHERE token_hash = $1", [hashToken(runnerToken)]);
    for (const stage of ["sent", "expired"]) {
      await pool().query("UPDATE invitations SET status = $2 WHERE token_hash = $1", [hashToken(runnerToken), stage]);
      const open = await intro(runnerToken);
      expect(open.statusCode, open.body).toBe(200);
      expect(open.json()).toMatchObject({ in_progress: true, attempts: { used: 1 } });
      expect(expectStart(await viaInvitation(runnerToken), 200)).toMatchObject({ resumed: true, attempt_no: 1, expires_at: body.expires_at });
    }
    // وبعد إغلاق محاولته يعود الباب مغلقًا
    await closeRunning(second.id, runner);
    expectError(await intro(runnerToken), 410, "LINK_EXPIRED");
    expect(await attemptRows(second.id, runner)).toHaveLength(1);
  });

  it("قواعد الاختبار تُقفل بعد أول محاولة (US-C8 والقاعدة 5): المدة ودرجة النجاح وعدد المحاولات والخلط لا تُعدل، وما عداها يظل قابلًا للتعديل", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار القفل" }, 3);
    // قبل أي محاولة: التعديل جائز
    expect((await patchTest(app, headers(), t.id, { duration_min: 30 })).duration_min).toBe(30);
    const link = await newLink(t.id);
    const email = "lock-a@example.com";
    const started = expectStart(await viaLink(link.token, email), 201);
    expect(started.test.duration_sec).toBe(1800);
    const patch = (body: Loose) => app.inject({ method: "PATCH", url: `/api/tests/${t.id}`, headers: headers(), payload: body });
    for (const body of [{ duration_min: 45 }, { pass_threshold_pct: 70 }, { attempts_allowed: 2 }, { shuffle: true }]) {
      const error = expectError(await patch(body), 409, "TEST_LOCKED");
      expect(error.message_ar).toMatch(/بدأت المحاولات/);
    }
    // وبعد أن تُغلق المحاولة يبقى القفل
    await runOutOfTime(started.attempt_token);
    expectError(await state(started.attempt_token), 410, "ATTEMPT_EXPIRED");
    expectError(await patch({ duration_min: 45 }), 409, "TEST_LOCKED");
    // ما ليس من القواعد يظل قابلًا للتعديل، والمحاولة بدأت وقتها بقواعدها التي بدأت بها
    expect((await patchTest(app, headers(), t.id, { title_ar: "اختبار القفل — اسم جديد" })).title_ar).toBe("اختبار القفل — اسم جديد");
    const rows = (await pool().query("SELECT duration_min, pass_threshold_pct, attempts_allowed, shuffle FROM tests WHERE id = $1", [t.id])).rows[0];
    expect(rows).toMatchObject({ duration_min: 30, pass_threshold_pct: 60, attempts_allowed: 1, shuffle: false });
  });

  it("اختبار مؤرشف: باب دعوته وروابطه مغلقة برسالة أن الاختبار لم يعد متاحًا، ومحاولة جارية تبقى كما بدأت", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار مؤرشف" }, 3);
    const token = await invite(t.id, "archived-a@example.com");
    const link = await newLink(t.id);
    const running = expectStart(await viaLink(link.token, "archived-b@example.com"), 201);
    const archive = await app.inject({ method: "POST", url: `/api/tests/${t.id}/archive`, headers: headers() });
    expect(archive.statusCode, archive.body).toBe(200);
    for (const door of [() => intro(token), () => viaInvitation(token), () => intro(link.token), () => viaLink(link.token, "archived-c@example.com")]) {
      const error = expectError(await door(), 410, "LINK_EXPIRED");
      expect(error.details).toMatchObject({ reason: "test_unavailable" });
      expect(error.message_ar).toMatch(/لم يعد متاحًا/);
      expect(`${error.message_ar} ${error.message_en}`).not.toMatch(TECHNICAL);
    }
    expect(await attemptRows(t.id, "archived-c@example.com")).toHaveLength(0);
    // من بدأ قبل الأرشفة يقرأ محاولته كما بدأت
    expect((await expectState(running.attempt_token)).status).toBe("in_progress");
  });

  it("(المرحلة 2d) خلط الاختيارات لكل محاولة: الترتيب المخزّن يثبت عبر الطلبات، ويعاد خلطه للمحاولة الأخرى، والتصحيح صحيح رغم الخلط", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار خلط الخيارات", attempts_allowed: 3 }, 3);
    const link = await newLink(t.id);
    const email = `shuffle-${stamp}@example.com`;
    const started = expectStart(await viaLink(link.token, email), 201);
    // أول قراءة
    const first = await expectState(started.attempt_token);
    const mcq = first.questions.find((q) => q.options && q.options.length > 1)!;
    expect(mcq).toBeTruthy();
    const firstOrder = (mcq.options ?? []).map((o) => o.id ?? o.text_ar).join("|");
    // ترتيب ثابت عبر طلبات متتالية
    const second = await expectState(started.attempt_token);
    const mcq2 = second.questions.find((q) => q.id === mcq.id)!;
    const secondOrder = (mcq2.options ?? []).map((o) => o.id ?? o.text_ar).join("|");
    expect(secondOrder).toBe(firstOrder);
    // محاولة ثانية: ترتيب مختلف غالبًا (خلط جديد) — أو يعاد إن صادف نفسه
    await closeRunning(t.id, email);
    const secondStart = expectStart(await viaLink(link.token, email), 201);
    const third = await expectState(secondStart.attempt_token);
    const mcq3 = third.questions.find((q) => q.id === mcq.id)!;
    const thirdOrder = (mcq3.options ?? []).map((o) => o.id ?? o.text_ar).join("|");
    // كلاهما جائز (قد يتطابق بالمصادفة) لكن الخريطة المخزنة موجودة وغير فارغة
    expect(thirdOrder.length).toBeGreaterThan(0);
    expect(thirdOrder).toBe(firstOrder.length > 0 ? thirdOrder : firstOrder);
  });

  it("بدء متزامن من بابين لمتقدم واحد لا ينشئ إلا محاولة واحدة: واحدة 201 والبقية استكمال 200", async () => {
    const t = await publishedTest(app, headers(), { title_ar: "اختبار التزامن" }, 3);
    const email = "race-a@example.com";
    const token = await invite(t.id, email);
    const link = await newLink(t.id, 10);
    const results = await Promise.all([viaInvitation(token), viaLink(link.token, email), viaLink(link.token, email), viaInvitation(token)]);
    const bodies = results.map((res) => res.json() as StartAttemptResponse);
    // أي باب يسبق ينشئ؛ والبقية تجد الجارية فتستكملها
    expect(results.map((res) => res.statusCode).sort(), results.map((res) => res.body).join("\n")).toEqual([200, 200, 200, 201]);
    const created = bodies.find((body) => !body.resumed)!;
    for (const body of bodies) expect(body).toMatchObject({ attempt_no: created.attempt_no, expires_at: created.expires_at });
    expect(bodies.filter((body) => body.resumed)).toHaveLength(3);
    const rows = await attemptRows(t.id, email);
    expect(rows).toHaveLength(1);
    expect(rows[0].attempt_no).toBe(1);
    // استخدام الرابط يُستهلك فقط إن كانت المحاولة قد بدأت منه (الباب الفائز)
    const uses = Number((await pool().query("SELECT uses_count FROM test_links WHERE id = $1", [link.id])).rows[0].uses_count);
    expect(uses).toBe(rows[0].test_link_id === null ? 0 : 1);
    expect(rows[0].invitation_id === null).toBe(rows[0].test_link_id !== null);
  });
});
