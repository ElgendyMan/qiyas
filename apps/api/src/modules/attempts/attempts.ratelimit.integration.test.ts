import { tmpdir } from "node:os";
import type { CreatedLink, TestDetail } from "@qiyas/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app/createApp.js";
import { setupCompany, type TestCompany } from "../../testing/company.js";
import { publishedTest, tokenOfLink } from "../../testing/m3.js";
import { seedBank } from "../questions/bank-seed.js";

/**
 * حد دخول المتقدم (P7 من تدقيق المراجعة): /apply/:token محدود بـ120 طلبًا في الدقيقة لكل عنوان
 * (attempts.routes.ts: ENTRY_LIMIT) لأن مكتبًا أو حرمًا كاملًا قد يتقاسم عنوانًا واحدًا. الاختبار
 * في تطبيق مستقل بمخزن حدّه الخاص فلا يستهلك حصة اختبارات الدخول الأخرى، ويضغط 121 طلبًا:
 * المئة والعشرون تمر والواحد بعد الحد يُرد 429 — قبل هذا الاختبار كان الحد بلا اختبار يثبته.
 */
const url = process.env.DATABASE_URL;
const stamp = Date.now();

describe.skipIf(!url)("حد دخول المتقدم: 120 طلبًا في الدقيقة على /apply/:token", () => {
  let app: FastifyInstance;
  let company: TestCompany;
  let token: string;

  beforeAll(async () => {
    app = await createApp({
      config: {
        databaseUrl: url!,
        jwtSecret: "test-secret",
        cookieSecure: false,
        storageDir: `${tmpdir()}/qiyas-ratelimit-storage-${stamp}`,
        webBaseUrl: "http://test.local",
        // حد المنصة العام واسع عمدًا: ما يُختبر هنا حد المسار نفسه لا حد المنصة
        rateLimit: { max: 5000, timeWindowMs: 60_000 },
      },
    });
    await seedBank(app.pgPool!);
    company = await setupCompany(app, stamp, "rate");
    const test = (await publishedTest(app, company.ownerJar.header(), { title_ar: "اختبار الحد", title_en: "Rate limit test" }, 2)) as TestDetail;
    const res = await app.inject({
      method: "POST",
      url: `/api/tests/${test.id}/links`,
      headers: company.ownerJar.header(),
      payload: { max_uses: 500, expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() },
    });
    expect(res.statusCode, res.body).toBe(201);
    token = tokenOfLink((res.json() as CreatedLink).url);
  });

  afterAll(async () => {
    await app?.close();
  });

  it("المئة والعشرون طلبًا الأولى تمر، والطلب 121 يُرد 429", async () => {
    let last: Awaited<ReturnType<FastifyInstance["inject"]>> | undefined;
    for (let i = 1; i <= 121; i++) {
      last = await app.inject({ method: "GET", url: `/api/apply/${token}` });
      if (i <= 120) expect(last.statusCode, `الطلب ${i} مرّ فجأة بـ${last.statusCode}`).toBe(200);
    }
    expect(last!.statusCode).toBe(429);
  });
});
