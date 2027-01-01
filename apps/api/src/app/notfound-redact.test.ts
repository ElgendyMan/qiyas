/** (P1-01 من مراجعة الإنتاج) رمز الرابط لا يصل السجل عند 404: معالج المسار غير الموجود كان يكتب
 * الحقل المخصص url برابط خام لا يمر عبر serializer الطلب، فطلب غير مطابق لمسار رمزي كان يضع الرمز
 * في السجل. الآن يُقنَّع المسار قبل التسجيل؛ يُفحص كل سطر كتبه السجل أثناء الطلب. */
import { describe, expect, it } from "vitest";
import { createApp } from "./createApp.js";
import { buildLogger } from "./logger.js";

describe("تقنيع رمز الرابط في سجل 404", () => {
  it("طلب لمسار غير موجود تحت رمز رابط عام: لا يظهر الرمز في أي سطر، ويظهر قالب المسار المقنَّع", async () => {
    const lines: unknown[] = [];
    const stream = { write: (line: string) => lines.push(JSON.parse(line)) };
    const logger = buildLogger("info", stream as never);
    const app = await createApp({ config: { databaseUrl: undefined }, logger });
    const token = "SECRET-TOKEN-7f3a9c";
    const res = await app.inject({ method: "GET", url: `/api/apply/${token}/no-such-step?x=1` });
    expect(res.statusCode).toBe(404);

    const logged = JSON.stringify(lines);
    expect(logged).not.toContain(token);
    expect(logged).not.toContain("x=1");
    const notFound = lines.find((l) => (l as { msg?: string }).msg === "not found") as { url?: string };
    expect(notFound?.url).toBe("/api/apply/:token/no-such-step");
    await app.close();
  });
});
