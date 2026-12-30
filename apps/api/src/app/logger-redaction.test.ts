/** (P1-09 من تدقيق الإنتاج) رموز الروابط العامة والمحاولات في مسارات الطلب لا تصل السجلات أبدًا:
 * بعد التوجيه يُسجَّل قالب المسار، وقبله (الطلب الوارد و404) يُقنَّع مقطع الرمز ويُقص الاستعلام. */
import { describe, expect, it } from "vitest";
import { buildLogger, redactPath } from "./logger.js";

describe("تقنيع رموز المسارات في السجل (P1-09)", () => {
  it("redactPath: مقطع الرمز يُستبدل والاستعلام يُقص", () => {
    expect(redactPath("/api/apply/SECRET_TOKEN_123/identity?next=1")).toBe("/api/apply/:token/identity");
    expect(redactPath("/api/attempts/abcDEF456/answers/q9")).toBe("/api/attempts/:token/answers/q9");
    expect(redactPath("/api/attempts/TOKEN123/submit")).toBe("/api/attempts/:token/submit");
    expect(redactPath("/api/auth/login")).toBe("/api/auth/login");
    expect(redactPath("/healthz")).toBe("/healthz");
  });

  it("طلب غير موجه (وارد): الرمز لا يظهر والاستعلام لا يظهر", () => {
    const lines: string[] = [];
    const logger = buildLogger("info", { write: (chunk: string) => { lines.push(chunk); } });
    logger.info({ req: { method: "POST", url: "/api/apply/SECRETCODE123/confirm-code?x=1" } }, "incoming request");
    const parsed = lines.map((line) => JSON.parse(line));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].req.url).toBe("/api/apply/:token/confirm-code");
    expect(lines.join("\n")).not.toContain("SECRETCODE123");
    expect(lines.join("\n")).not.toContain("x=1");
  });

  it("طلب موجه (مكتمل): يُسجَّل قالب المسار لا الرابط الفعلي — فلا يظهر الرمز في أي سطر", () => {
    const lines: string[] = [];
    const logger = buildLogger("info", { write: (chunk: string) => { lines.push(chunk); } });
    logger.info({ req: { method: "PUT", url: "/api/attempts/SECRETCODE123/answers/q-77", routeOptions: { url: "/api/attempts/:token/answers/:questionId" } }, res: { statusCode: 204 }, responseTime: 12 }, "request completed");
    const parsed = lines.map((line) => JSON.parse(line));
    expect(parsed[0].req.url).toBe("/api/attempts/:token/answers/:questionId");
    expect(lines.join("\n")).not.toContain("SECRETCODE123");
  });

  it("قاعدة المراقبة تبقى تعمل على القالب: نمط حفظ الإجابة ما يزال يُطابَق", () => {
    // monitor-lib يطابق /\/answers\/[^/]+$/ على عنوان الطلب المكتمل — القالب يطابق النمط نفسه
    expect(/\/answers\/[^/]+$/.test("/api/attempts/:token/answers/:questionId")).toBe(true);
  });
});
