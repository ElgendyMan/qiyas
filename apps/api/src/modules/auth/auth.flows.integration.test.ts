import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { tmpdir } from "node:os";
import { activateCompany } from "../companies/company.service.js";
import { createApp } from "../../app/createApp.js";
import { jar } from "../../testing/jar.js";
import { hashParam } from "../../testing/links.js";

/** حلقة الهوية كاملة على قاعدة حقيقية بعد الهجرة (تعمل عند تحديد DATABASE_URL كما في خط التكامل). */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

describe.skipIf(!url)("حلقة الهوية: تسجيل وتفعيل ودخول ودعوة وتعطيل (US-C1 وUS-C2 وUS-C17)", () => {
  let app: FastifyInstance;
  const ownerJar = jar();
  const hrJar = jar();
  const companyName = "شركة ميدان";
  const ownerEmail = `owner-${stamp}@m1.test`;
  const hrEmail = `hr-${stamp}@m1.test`;
  const password = "password-12345";

  function pool() {
    return app.pgPool!;
  }

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-m1-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("التسجيل ينشئ شركة قيد التفعيل مع مالك وبريد تحقق وسطر تدقيق", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: companyName, email: ownerEmail, password } });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.status).toBe("pending_activation");
    expect(body.company_id).toBeTruthy();
    const mail = (await pool().query("SELECT to_email FROM email_log WHERE template = 'verify-email' ORDER BY created_at DESC LIMIT 1")).rows[0];
    expect(mail.to_email).toBe(ownerEmail);
    expect((await pool().query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'company.register'")).rows[0].n).toBeGreaterThanOrEqual(1);
  });

  it("البريد المستخدم مسبقًا يُرفض بالكود الموحد", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: "شركة أخرى", email: ownerEmail, password } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("EMAIL_TAKEN");
  });

  it("كلمة مرور أقصر من ثمانية محارف تُرفض بالتحقق المدمج", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/register", payload: { company_name: "شركة", email: `x-${stamp}@m1.test`, password: "short" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("VALIDATION");
  });

  it("الدخول الخاطئ يرفض برسالة عامة واحدة لا تكشف الحقل الخاطئ", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: ownerEmail, password: "wrong-password" } });
    expect(res.statusCode).toBe(401);
    const body = res.json();
    expect(body.error.code).toBe("INVALID_CREDENTIALS");
    // رسالة عامة واحدة: لا تكشف أيّ الحقلين الخطأ
    expect(JSON.stringify(body)).not.toMatch(/كلمة المرور غير صحيحة|البريد غير مسجل|wrong password|user not found|unknown user/i);
  });

  it("الدخول الصحيح يضع كوكي HttpOnly ويعيد الشركة قيد التفعيل", async () => {
    const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: ownerEmail, password } });
    expect(res.statusCode).toBe(200);
    ownerJar.store(res);
    const session = res.cookies.find((c) => c.name === "qiyas_session");
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite?.toLowerCase()).toBe("lax");
    const body = res.json();
    expect(body.role).toBe("owner");
    expect(body.company.status).toBe("pending_activation");
  });

  it("الجلسة تعمل على /me", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/me", headers: ownerJar.header() });
    expect(res.statusCode).toBe(200);
    expect(res.json().email).toBe(ownerEmail);
  });

  it("قبل التفعيل: دعوة عضو محجوبة بشاشة الانتظار (403 company_pending)", async () => {
    const res = await app.inject({ method: "POST", url: "/api/companies/me/users", headers: ownerJar.header(), payload: { email: hrEmail } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.details.reason).toBe("company_pending");
  });

  it("أمر المشغّل يفعّل الشركة ويسجل سطر تدقيق بفاعل operator", async () => {
    const slug = (await pool().query("SELECT c.slug FROM companies c JOIN staff_users su ON su.company_id = c.id WHERE su.email = $1", [ownerEmail])).rows[0].slug;
    const result = await activateCompany(pool(), slug);
    expect(result).not.toBeNull();
    const row = (await pool().query("SELECT actor_type, action FROM audit_log WHERE action = 'company.activate' ORDER BY created_at DESC LIMIT 1")).rows[0];
    expect(row.actor_type).toBe("operator");
  });

  it("بعد التفعيل: /me يعرض الشركة نشطة", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/me", headers: ownerJar.header() });
    expect(res.json().company.status).toBe("active");
  });

  it("دعوة عضو برابط لمرة واحدة ثم قبولها بكلمة مروره (US-C17)", async () => {
    const invite = await app.inject({ method: "POST", url: "/api/companies/me/users", headers: ownerJar.header(), payload: { email: hrEmail, name: "زينة فريق" } });
    expect(invite.statusCode).toBe(201);
    expect((invite.json().expires_at)).toBeTruthy();

    const link = (await pool().query("SELECT payload->>'link' AS link FROM email_log WHERE template = 'staff-invite' ORDER BY created_at DESC LIMIT 1")).rows[0].link;
    const token = hashParam(link, "token")!;

    const accept = await app.inject({ method: "POST", url: "/api/auth/accept-invite", payload: { token, password: "hr-password-123", name: "زينة فريق" } });
    expect(accept.statusCode).toBe(200);

    const hrLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "hr-password-123" } });
    expect(hrLogin.statusCode).toBe(200);
    expect(hrLogin.json().role).toBe("hr");
    hrJar.store(hrLogin);
  });

  it("hr لا يصل إلى إعدادات الشركة (owner فقط) ولا يدعو أعضاء", async () => {
    expect((await app.inject({ method: "GET", url: "/api/companies/me", headers: hrJar.header() })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/companies/me/users", headers: hrJar.header(), payload: { email: `x-${stamp}@m1.test` } })).statusCode).toBe(403);
  });

  it("تعطيل العضو يمنع دخوله فورًا: جلسته القديمة 401 ودخوله التالي 403", async () => {
    const members = (await app.inject({ method: "GET", url: "/api/companies/me/users", headers: ownerJar.header() })).json() as Array<{ id: string; email: string; status: string }>;
    const hrMember = members.find((m) => m.email === hrEmail)!;
    expect(hrMember.status).toBe("active");

    const disable = await app.inject({ method: "PATCH", url: `/api/users/${hrMember.id}`, headers: ownerJar.header(), payload: { status: "disabled" } });
    expect(disable.statusCode).toBe(200);

    expect((await app.inject({ method: "GET", url: "/api/auth/me", headers: hrJar.header() })).statusCode).toBe(401);
    const hrLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "hr-password-123" } });
    expect(hrLogin.statusCode).toBe(403);
    expect(hrLogin.json().error.code).toBe("ACCOUNT_DISABLED");
  });

  it("إعادة التفعيل تعيد الدخول (وسطرا تدقيق للتعطيل وإعادة التفعيل)", async () => {
    const members = (await app.inject({ method: "GET", url: "/api/companies/me/users", headers: ownerJar.header() })).json() as Array<{ id: string; email: string }>;
    const hrMember = members.find((m) => m.email === hrEmail)!;
    expect((await app.inject({ method: "PATCH", url: `/api/users/${hrMember.id}`, headers: ownerJar.header(), payload: { status: "active" } })).statusCode).toBe(200);
    const hrLogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "hr-password-123" } });
    expect(hrLogin.statusCode).toBe(200);
    const actions = (await pool().query("SELECT action FROM audit_log WHERE action IN ('member.disable','member.enable')")).rows.map((r) => r.action);
    expect(actions).toContain("member.disable");
    expect(actions).toContain("member.enable");
  });

  it("استعادة كلمة المرور: رابط لمرة واحدة صالح 60 دقيقة (US-C2)", async () => {
    const forgot = await app.inject({ method: "POST", url: "/api/auth/forgot-password", payload: { email: hrEmail } });
    expect(forgot.statusCode).toBe(200);
    // بريد غير موجود يعيد الرد نفسه (لا كشف للتسجيل)
    expect((await app.inject({ method: "POST", url: "/api/auth/forgot-password", payload: { email: `ghost-${stamp}@m1.test` } })).statusCode).toBe(200);

    const link = (await pool().query("SELECT payload->>'link' AS link FROM email_log WHERE template = 'password-reset' ORDER BY created_at DESC LIMIT 1")).rows[0].link;
    const token = hashParam(link, "token")!;

    const reset = await app.inject({ method: "POST", url: "/api/auth/reset-password", payload: { token, new_password: "new-password-999" } });
    expect(reset.statusCode).toBe(200);

    // الرابط لمرة واحدة: إعادة استخدامه مرفوضة
    const reuse = await app.inject({ method: "POST", url: "/api/auth/reset-password", payload: { token, new_password: "another-password-9" } });
    expect(reuse.statusCode).toBe(410);
    expect(reuse.json().error.code).toBe("LINK_EXPIRED");

    const loginNew = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "new-password-999" } });
    expect(loginNew.statusCode).toBe(200);
  });

  it("بعد خمس محاولات فاشلة في 15 دقيقة يُطبق تأخير تصاعدي على التالية", async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "definitely-wrong-1" } });
      expect(res.statusCode).toBe(401);
    }
    const blocked = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "new-password-999" } });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("LOGIN_DELAYED");
    expect(blocked.json().error.details.retryAfterSec).toBeGreaterThan(0);

    // بعد مضي النافذة يعود السماح
    await pool().query("UPDATE staff_users SET failed_login_count = 0, failed_login_window_started_at = NULL WHERE email = $1", [hrEmail]);
    const after = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: hrEmail, password: "new-password-999" } });
    expect(after.statusCode).toBe(200);
  });

  it("إعدادات الشركة: قراءة وتعديل مع سطر تدقيق (US-C18)", async () => {
    const before = await app.inject({ method: "GET", url: "/api/companies/me", headers: ownerJar.header() });
    expect(before.statusCode).toBe(200);
    const slug = before.json().slug;

    const patch = await app.inject({ method: "PATCH", url: "/api/companies/me", headers: ownerJar.header(), payload: { name: "شركة ميدان المطورة", reply_promise_days: 3, default_locale: "ar" } });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().reply_promise_days).toBe(3);

    expect((await app.inject({ method: "PATCH", url: "/api/companies/me", headers: ownerJar.header(), payload: { reply_promise_days: 0 } })).statusCode).toBe(400);
    const auditRow = (await pool().query("SELECT meta FROM audit_log WHERE action = 'company.update' ORDER BY created_at DESC LIMIT 1")).rows[0];
    expect(auditRow.meta.fields).toContain("reply_promise_days");

    // الشعار: رفع png ثم جلبه عامًا برابط الشركة
    const logoBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const upload = await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...ownerJar.header(), "content-type": "image/png" }, payload: logoBytes });
    expect(upload.statusCode).toBe(201);
    expect(upload.json().logo_url).toBe(`/api/companies/${slug}/logo`);

    const publicGet = await app.inject({ method: "GET", url: `/api/companies/${slug}/logo` });
    expect(publicGet.statusCode).toBe(200);
    expect(publicGet.headers["content-type"]).toBe("image/png");
    expect(publicGet.rawPayload.length).toBe(logoBytes.length);

    // (المرحلة 3) SVG مرفوض كليًا (مستند نشط)، وPNG المزوّر التوقيع مرفوض
    // SVG بلا محلل أصلا: يرد 415 (نوع غير مدعوم) — رفض صارم كذلك
    expect([400, 415]).toContain((await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...ownerJar.header(), "content-type": "image/svg+xml" }, payload: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`) })).statusCode);
    expect((await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...ownerJar.header(), "content-type": "image/png" }, payload: Buffer.from("PNG????not-really") })).statusCode).toBe(400);
    // نوع غير مسموح وحمم أكبر من ميجابايت مرفوضان
    expect((await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...ownerJar.header(), "content-type": "text/plain" }, payload: "hello" })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/companies/me/logo", headers: { ...ownerJar.header(), "content-type": "image/png" }, payload: Buffer.alloc(1024 * 1024 + 10, 1) })).statusCode).toBe(413);
  });

  it("(المرحلة 3) الخروج يبطل الجلسة على الخادم: الكوكي القديم لا يعمل بعد الخروج", async () => {
    // جار مستقل حتى لا يبطل اختبارُ الخروج جلسةَ الاختبارات التالية
    const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: ownerEmail, password } });
    expect(login.statusCode, login.body).toBe(200);
    // جار مستقل يمسك الكوكي (لا يمس جار ownerJar فلا تُبطل جلسة الاختبارات التالية)
    const logoutJar = jar();
    logoutJar.store(login);
    const header = logoutJar.header();
    // كوكي صالح قبل الخروج
    const before = await app.inject({ method: "GET", url: "/api/auth/me", headers: header });
    expect(before.statusCode).toBe(200);
    // الخروج
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers: header });
    expect(out.statusCode).toBe(200);
    // الكوكي نفسه بعد الخروج: 401 (بطل على الخادم لا بمسح المتصفح فقط)
    const after = await app.inject({ method: "GET", url: "/api/auth/me", headers: header });
    expect(after.statusCode, after.body).toBe(401);
    // استعادة جلسة ownerJar للاختبارات التالية (الرفع أسقط الجلسة القديمة نفسها كذلك)
    const relogin = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: ownerEmail, password } });
    ownerJar.store(relogin);
    expect(relogin.statusCode, relogin.body).toBe(200);
  });

  it("(المرحلة 2e) إعدادا الشركة الجديدان: إظهار الدرجة للمتقدم وتعطيل الروابط العامة — قراءة وتعديل وتدقيق", async () => {
    const beforeRes = await app.inject({ method: "GET", url: "/api/companies/me", headers: ownerJar.header() });
    const before = beforeRes.json();
    expect(before.show_score_to_candidate).toBe(false);
    expect(before.public_links_disabled).toBe(false);

    const patch = await app.inject({ method: "PATCH", url: "/api/companies/me", headers: ownerJar.header(), payload: { show_score_to_candidate: true, public_links_disabled: true } });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().show_score_to_candidate).toBe(true);
    expect(patch.json().public_links_disabled).toBe(true);

    // التدقيق يسجل الحقلين
    const auditRow = (await pool().query("SELECT meta FROM audit_log WHERE action = 'company.update' ORDER BY created_at DESC LIMIT 1")).rows[0];
    expect(auditRow.meta.fields).toEqual(expect.arrayContaining(["show_score_to_candidate", "public_links_disabled"]));

  });

  it("دعوة بريد مستخدم مسبقًا تُرفض، والعضو لا يعطّل نفسه", async () => {
    expect((await app.inject({ method: "POST", url: "/api/companies/me/users", headers: ownerJar.header(), payload: { email: ownerEmail } })).statusCode).toBe(409);
    const me = (await app.inject({ method: "GET", url: "/api/auth/me", headers: ownerJar.header() })).json();
    expect((await app.inject({ method: "PATCH", url: `/api/users/${me.user_id}`, headers: ownerJar.header(), payload: { status: "disabled" } })).statusCode).toBe(403);
  });

  it("(المرحلة 3-ب) حد صارم منفصل للدخول: 16 محاولة فاشلة في 5 دقائق توقف بالـ429 (15/5د)", async () => {
    // 15 محاولة فاشلة تمر (بريد وهمي) ثم السادسة عشرة تُحظر بالحد الصارم
    for (let i = 0; i < 15; i++) {
      await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "nobody@x.test", password: "wrong-1" } });
    }
    const blocked = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "nobody@x.test", password: "wrong-2" } });
    expect(blocked.statusCode, blocked.body).toBe(429);
    expect(blocked.json().error.code).toBe("RATE_LIMITED");
  });
});
