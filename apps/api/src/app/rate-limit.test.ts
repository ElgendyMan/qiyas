import { describe, expect, it } from "vitest";
import { readConfig } from "./config.js";
import { createApp } from "./createApp.js";
import { buildLogger } from "./logger.js";
import { SESSION_COOKIE } from "./plugins/auth.js";

/** حد صغير لكل عنوان حتى يُختبر العدّ بثلاثة طلبات بدل أربعمئة. */
const LIMIT = { rateLimit: { max: 3, timeWindowMs: 60_000 } };
type App = Awaited<ReturnType<typeof createApp>>;
/** بلا قاعدة يفشل معالج الدخول والمسارات الأخرى (500): سجل صامت حتى لا يملأ المخرجات بمكدس الخطأ نفسه. */
const silent = { logger: buildLogger("silent") };
/** حد الجلسة الموثقة في createApp: 240 في الدقيقة، أو الحد العام إن كان أوسع. */
const SESSION_MAX = 240;
const SUB_A = "11111111-1111-4111-8111-111111111111";
const SUB_B = "33333333-3333-4333-8333-333333333333";
/** رمز دخول شكله صحيح (32 بايت base64url) لمحاولة غير موجودة — المسارات تُرفض بعد الحد لا قبله. */
const UNKNOWN = "Zm9vYmFyLWJhei1xdWl5YXMtbm90LWEtdG9rZW4";

/** كوكي جلسة موثق التوقيع لعضو: خطاف الحد يتحقق من التوقيع وحده بلا قاعدة، والعضوية تُفحص بعد ذلك كما هي. */
async function staffCookie(app: App, sub: string, signOptions: object = {}): Promise<string> {
  await app.ready();
  return app.jwt.sign({ sub, cid: "22222222-2222-4222-8222-222222222222", sv: 1 }, signOptions);
}
const asStaff = (app: App, cookie: string) => app.inject({ method: "GET", url: "/healthz", cookies: { [SESSION_COOKIE]: cookie } });
const anonymous = (app: App) => app.inject({ method: "GET", url: "/healthz" });
/** طلب من وراء وكيل: عنوان المقبس هو عنوان الوكيل (10.0.0.1)، وعنوان المتقدم في X-Forwarded-For كما يضيفه nginx. */
const behind = (app: Awaited<ReturnType<typeof createApp>>, forwarded: string | null, proxy = "10.0.0.1") =>
  app.inject({ method: "GET", url: "/healthz", remoteAddress: proxy, headers: forwarded === null ? {} : { "x-forwarded-for": forwarded } });
const codes = async (app: Awaited<ReturnType<typeof createApp>>, forwarded: string[]) => {
  const out: number[] = [];
  for (const value of forwarded) out.push((await behind(app, value)).statusCode);
  return out;
};

describe("حد المعدل على المسارات العامة", () => {
  it("الطلب الحادي والثلاثون في الدقيقة من عنوان واحد يُرفض بالصيغة الموحدة", async () => {
    const app = await createApp({ config: { rateLimit: { max: 30, timeWindowMs: 60_000 } } });
    let last = 0;
    for (let i = 1; i <= 31; i += 1) {
      const res = await app.inject({ method: "GET", url: "/healthz" });
      last = res.statusCode;
      if (i <= 30) expect(res.statusCode).toBe(200);
    }
    expect(last).toBe(429);
    const res31 = await app.inject({ method: "GET", url: "/healthz" });
    const body = res31.json();
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.message_ar).toMatch(/الحد/);
    expect(body.error.message_en).toMatch(/rate/i);
    expect(body.error.details.retryAfterSec).toBeGreaterThan(0);
    await app.close();
  });
});

describe("عنوان الطالب خلف الوكيل: حد المعدل لكل متقدم وحده", () => {
  it("بلا وكيل موثوق: كل من خلف الوكيل عنوانه عنوان المقبس، فيشاركون حدًا واحدًا مهما كتبوا في X-Forwarded-For", async () => {
    const app = await createApp({ config: LIMIT });
    expect(await codes(app, ["198.51.100.1", "198.51.100.1", "198.51.100.1"])).toEqual([200, 200, 200]);
    // متقدم آخر من خلف الوكيل نفسه: الحد قد استُنفد باسم الوكيل لا باسم المتقدم الأول
    expect((await behind(app, "198.51.100.2")).statusCode).toBe(429);
    // وعنوان المقبس نفسه: لا ترويسة ولا فرق
    expect((await behind(app, null)).statusCode).toBe(429);
    // توصيل من عنوان آخر: حد مستقل
    expect((await behind(app, "198.51.100.3", "10.0.0.2")).statusCode).toBe(200);
    await app.close();
  });

  it("بوكيل موثوق بعنوانه: لكل عنوان في X-Forwarded-For حد مستقل، والقفزة الأولى التي ليست وكيلا هي عنوان الطالب", async () => {
    const app = await createApp({ config: { ...LIMIT, trustProxy: "10.0.0.1" } });
    expect(await codes(app, ["198.51.100.1", "198.51.100.1", "198.51.100.1"])).toEqual([200, 200, 200]);
    expect((await behind(app, "198.51.100.2")).statusCode).toBe(200);
    expect((await behind(app, "198.51.100.1")).statusCode).toBe(429);
    expect((await behind(app, "198.51.100.2")).statusCode).toBe(200);
    // وكيل بلا ترويسة: عنوان المقبس هو عنوان الطالب
    expect((await behind(app, null)).statusCode).toBe(200);
    // سلسلة وراء الوكيل: يُصدَّق الوكيل وحده، وأول عنوان بعده هو الطالب مهما كُتب قبله
    const chain = ["198.51.100.7, 203.0.113.5", "198.51.100.8, 203.0.113.5", "198.51.100.9, 203.0.113.5", "198.51.100.7, 203.0.113.5"];
    expect(await codes(app, chain)).toEqual([200, 200, 200, 429]);
    // توصيل مباشر من عنوان ليس وكيلًا: عنوان المقبس عنوان الطالب وترويسته لا تُصدَّق فيبقى في حد المقبس نفسه
    const direct = (forwarded: string | null) => app.inject({ method: "GET", url: "/healthz", remoteAddress: "10.0.0.2", headers: forwarded === null ? {} : { "x-forwarded-for": forwarded } });
    const directCodes: number[] = [];
    for (let i = 0; i < 3; i += 1) directCodes.push((await direct(null)).statusCode);
    directCodes.push((await direct("192.0.2.44")).statusCode);
    expect(directCodes).toEqual([200, 200, 200, 429]);
    await app.close();
  });

  it("حد معروف: عميل من نطاق موثوق كتب ترويسة باسم آخر تُصدَّق — لهذا تُكتب عناوين الوكلاء وحدهم لا نطاق يشمل العملاء", async () => {
    const app = await createApp({ config: { ...LIMIT, trustProxy: "10.0.0.0/8" } });
    // العميل 10.9.9.9 (من النطاق الموثوق) كتب ترويسة باسم آخر، والوكيل أضاف عنوانه الحقيقي بعدها
    expect(await codes(app, ["192.0.2.7, 10.9.9.9", "192.0.2.7, 10.9.9.9", "192.0.2.7, 10.9.9.9"])).toEqual([200, 200, 200]);
    expect((await behind(app, "192.0.2.7, 10.9.9.9")).statusCode).toBe(429);
    // وبغيّر الاسم في ترويسته يبدأ حدًا جديدًا
    expect((await behind(app, "192.0.2.8, 10.9.9.9")).statusCode).toBe(200);
    await app.close();
  });

  it("قراءة TRUST_PROXY من البيئة: غائب أو false أو 0 بلا وكيل، true كل القفزات، وما عداهن عناوين الوكلاء كما هي", () => {
    const trust = (value?: string) => readConfig({ JWT_SECRET: "s", ...(value === undefined ? {} : { TRUST_PROXY: value }) }).trustProxy;
    expect(trust(undefined)).toBe(false);
    expect(trust("false")).toBe(false);
    expect(trust("0")).toBe(false);
    expect(trust(" true ")).toBe(true);
    expect(trust("10.0.0.0/8, uniquelocal")).toBe("10.0.0.0/8, uniquelocal");
  });
});

describe("جلسة الموظف الموثقة: حدّها عضوها لا عنوانها", () => {
  it("نداءات الموظف الموثق لا تُنقص من حد عنوانه، وحد جلسته أوسع من حد العنوان", async () => {
    const app = await createApp({ config: LIMIT, ...silent });
    const cookie = await staffCookie(app, SUB_A);
    // كان النداء بالكوكي يُحسب على عنوان الطالب: الرابع يُرفض وحد العنوان ثلاثة
    for (let i = 1; i <= SESSION_MAX; i += 1) expect((await asStaff(app, cookie)).statusCode, `النداء الموثق ${i}`).toBe(200);
    const over = await asStaff(app, cookie);
    expect(over.statusCode).toBe(429);
    expect(over.json().error.code).toBe("RATE_LIMITED");
    // عنوانه لم يُنقص من حد الجلسة: ثلاثة نداءات مجهولة تمر والرابع يُرفض
    for (let i = 0; i < 3; i += 1) expect((await anonymous(app)).statusCode).toBe(200);
    expect((await anonymous(app)).statusCode).toBe(429);
    await app.close();
  });

  it("موظفان خلف عنوان واحد: لكل جلسة حدّها فلا يُغلق أحدهما على الآخر ولا على زملائه المجهولين", async () => {
    const app = await createApp({ config: LIMIT, ...silent });
    const first = await staffCookie(app, SUB_A);
    const second = await staffCookie(app, SUB_B);
    // عنوان المشترك استُنفد بنداءات مجهولة
    for (let i = 0; i < 3; i += 1) expect((await anonymous(app)).statusCode).toBe(200);
    expect((await anonymous(app)).statusCode).toBe(429);
    // الجلستان لم تُمسّا
    for (let i = 1; i <= SESSION_MAX; i += 1) expect((await asStaff(app, first)).statusCode).toBe(200);
    expect((await asStaff(app, first)).statusCode).toBe(429);
    expect((await asStaff(app, second)).statusCode).toBe(200);
    expect((await anonymous(app)).statusCode).toBe(429);
    await app.close();
  });

  it("كوكي تالف أو منتهي لا يفتح حدًا جديدًا: يبقى في حد العنوان", async () => {
    const app = await createApp({ config: LIMIT, ...silent });
    // عمر س ثانية واحدة (خيار التوقيع يستبدل انتهاء الجسد) ثم ينقضي: عمر الجلسة الحقيقي من خيار الإضافة (24 س)
    const expired = await staffCookie(app, SUB_A, { expiresIn: 1 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    for (let i = 0; i < 3; i += 1) expect((await asStaff(app, "not-a-token")).statusCode).toBe(200);
    // الرابع بالكوكي التالف يُرفض بحد العنوان (حد الأسماء المزورة): ثمن المحاولة بلا سر هو العنوان
    expect((await asStaff(app, "not-a-token")).statusCode).toBe(429);
    expect((await asStaff(app, expired)).statusCode).toBe(429);
    expect((await anonymous(app)).statusCode).toBe(429);
    await app.close();
  });

  it("ترويسة الحد تعلن حد مفتاح الطلب: الجلسة 240 أو الحد العام إن كان أوسع، والمجهول حده العام", async () => {
    const narrow = await createApp({ config: LIMIT, ...silent });
    expect((await anonymous(narrow)).headers["x-ratelimit-limit"]).toBe("3");
    expect((await asStaff(narrow, await staffCookie(narrow, SUB_A))).headers["x-ratelimit-limit"]).toBe(String(SESSION_MAX));
    await narrow.close();
    const wide = await createApp({ config: { rateLimit: { max: 3000, timeWindowMs: 60_000 }, ...silent } });
    expect((await asStaff(wide, await staffCookie(wide, SUB_A))).headers["x-ratelimit-limit"]).toBe("3000");
    await wide.close();
  });
});

describe("مسارات الهوية: الحد الصارم لكل بريد", () => {
  const STRICT = 15;
  const login = (app: App, email: string) => app.inject({ method: "POST", url: "/api/auth/login", payload: { email, password: "wrong-pass-1" } });
  const forgot = (app: App, email: string) => app.inject({ method: "POST", url: "/api/auth/forgot-password", payload: { email } });
  const reset = (app: App, token: string) => app.inject({ method: "POST", url: "/api/auth/reset-password", payload: { token, new_password: "new-password-999" } });

  it("ستة عشر بريدًا مختلفة من عنوان واحد لا يُرفض منها شيء بالحد (لكل بريد حدّه)، والبريد الواحد يُرفض بعد الخامسة عشرة", async () => {
    const app = await createApp({ config: LIMIT, ...silent });
    // كان كل بريد يُحسب على العنوان فكان السادس عشر يُرفض وكل البريدات خلف شبكة واحدة تتوقف معًا
    for (let i = 0; i <= STRICT; i += 1) {
      expect((await login(app, `staff-${i}@limit.test`)).statusCode, `الدخول بالبريد ${i}`).not.toBe(429);
      expect((await forgot(app, `reset-${i}@limit.test`)).statusCode, `الاستعادة بالبريد ${i}`).not.toBe(429);
    }
    // البريد الواحد: خمس عشرة محاولات تمر والسادسة عشرة تُرفض بالحد
    for (let i = 0; i < STRICT; i += 1) expect((await login(app, "repeat@limit.test")).statusCode).not.toBe(429);
    const blocked = await login(app, "repeat@limit.test");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("RATE_LIMITED");
    await app.close();
  });

  it("استعادة كلمة المرور بالرمز لا بريد في جسدها: حدّها لكل عنوان", async () => {
    const app = await createApp({ config: LIMIT, ...silent });
    for (let i = 0; i < STRICT; i += 1) expect((await reset(app, `token-${i}`)).statusCode).not.toBe(429);
    expect((await reset(app, "token-x")).statusCode).toBe(429);
    // ومسار آخر من العنوان نفسه لم يُحسب لهذا المخزن (حد الصارم مخزنه مستقل)
    expect((await login(app, "other@limit.test")).statusCode).not.toBe(429);
    await app.close();
  });
});

describe("حد أوسع لمسارات المحاولة بالرمز (كثيرة النداء بطبيعتها)", () => {
  it("قراءة الحالة والتسليم لا يُحسبان في حد المنصة: ثلاثون نداءً لكل منهما تمر، والواحد بعد المئتين والأربعين يُرفض", async () => {
    const app = await createApp({ config: { rateLimit: { max: 30, timeWindowMs: 60_000 }, ...silent } });
    const read = () => app.inject({ method: "GET", url: `/api/attempts/${UNKNOWN}` });
    const submit = () => app.inject({ method: "POST", url: `/api/attempts/${UNKNOWN}/submit`, payload: {} });
    // كانا يُحسبان في حد المنصة (30/د لكل عنوان): القراءة السادسة عشرة تُرفض وكل متقدم خلف شبكة واحدة معها
    for (let i = 0; i < 30; i += 1) {
      expect((await read()).statusCode, `قراءة الحالة ${i + 1}`).not.toBe(429);
      expect((await submit()).statusCode, `التسليم ${i + 1}`).not.toBe(429);
    }
    for (let i = 30; i < 240; i += 1) await read();
    const readOver = await read();
    expect(readOver.statusCode).toBe(429);
    expect(readOver.json().error.code).toBe("RATE_LIMITED");
    for (let i = 30; i < 240; i += 1) await submit();
    expect((await submit()).statusCode).toBe(429);
    await app.close();
  });
});

describe("مسارات الهوية: حد لكل عنوان", () => {
  it("تبديل البريد مع كل طلب لا يتجاوز الحد", async () => {
    const app = await createApp({ ...silent });
    const statuses: number[] = [];
    for (let i = 0; i < 101; i += 1) {
      const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: `spray${i}@example.com` } });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 100)).not.toContain(429);
    expect(statuses[100]).toBe(429);
    await app.close();
  });
});
