import { describe, expect, it } from "vitest";
import { createApp } from "./createApp.js";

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
  });
});
