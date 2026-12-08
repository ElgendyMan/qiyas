import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./createApp.js";

/** تكامل الجاهزية مع قاعدة حقيقية (يعمل في خط التكامل حيث DATABASE_URL محدد بعد الهجرة):
 * يمنع رجوع عيب التغليف الذي أخفى التجمع عن المسارات فأعادت الجاهزية 503 والقاعدة سليمة. */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)("الجاهزية مع قاعدة حقيقية", () => {
  it("readyz تعيد 200 وفحص القاعدة ok", async () => {
    const app = await createApp({ config: { databaseUrl: url } });
    const res = await app.inject({ method: "GET", url: "/readyz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", checks: { database: "ok" } });
    await app.close();
  });

  afterAll(async () => {
    // لا شيء: التجمع يُغلق داخل app.close()
  });
});
