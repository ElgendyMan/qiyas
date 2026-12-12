import { describe, expect, it } from "vitest";
import { readConfig } from "./config.js";
import { createApp } from "./createApp.js";

/** حد صغير لكل عنوان حتى يُختبر العدّ بثلاثة طلبات بدل أربع مئة. */
const LIMIT = { rateLimit: { max: 3, timeWindowMs: 60_000 } };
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
