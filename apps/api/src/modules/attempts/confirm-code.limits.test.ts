/** (P1-07 وP1-08 من تدقيق الإنتاج) حدود كود تأكيد الرابط العام على قاعدة حقيقية:
 * الإرسال المحسوب هو الرسائل الفعلية (صف لكل إرسال في confirm_code_events) لا صفوف المتقدمين،
 * والعدّ والتحقق تحت قفل صف المتقدم فلا تتجاوز الطلبات المتزامنة الحد،
 * وزيادة محاولات الإدخال الخاطئة ذرّية فلا يتجاوز العداد خمسًا مهما تزامن الطلب. */
import { createPool } from "@qiyas/db";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONFIRM_MAX_INPUT_ATTEMPTS, CONFIRM_PER_EMAIL_HOURLY, CONFIRM_PER_IP_HOURLY, requestConfirmCode, verifyConfirmCode } from "./confirm-code.js";

const url = process.env.DATABASE_URL;
const slug = `confirm-limits-${Date.now()}`;

describe.skipIf(!url)("حدود كود التأكيد: إرسال فعلي وعدّ ذرّي (P1-07 وP1-08)", () => {
  let pool: Pool;
  let companyId: string;
  const codes: string[] = [];
  const sendCode = async (_email: string, code: string) => {
    codes.push(code);
  };
  /** تجاوز مهلة إعادة الإرسال (30ث) فقط — لا يمس نافذة الساعة في جدول الأحداث. */
  const backdate = (email: string) =>
    pool.query("UPDATE candidates SET confirm_sent_at = now() - interval '40 seconds' WHERE company_id = $1 AND lower(email) = $2", [companyId, email]);
  const events = async (email: string) =>
    Number((await pool.query("SELECT count(*)::int AS n FROM confirm_code_events WHERE company_id = $1 AND email = $2", [companyId, email])).rows[0].n);
  const request = (email: string, ip = `198.51.100.${(Date.now() % 200) + 10}`) =>
    requestConfirmCode({ pool, sendCode }, { companyId, email, ip, companyName: "شركة حدود الكود" });

  beforeAll(async () => {
    pool = createPool(url!);
    companyId = (await pool.query("INSERT INTO companies (name, slug) VALUES ('شركة حدود الكود', $1) RETURNING id", [slug])).rows[0].id;
  });
  afterAll(async () => {
    await pool.end();
  });

  it("الإرسال السادس لنفس البريد في الساعة مرفوض — الإرسال الفعلي هو المحسوب لا صف المتقدم (P1-07)", async () => {
    const email = `hourly-${Date.now()}@limits.test`;
    for (let i = 0; i < CONFIRM_PER_EMAIL_HOURLY; i += 1) {
      await expect(request(email), `الإرسال رقم ${i + 1} يمر`).resolves.toHaveProperty("status", "ok");
      await backdate(email);
    }
    await expect(request(email), "الإرسال السادس يُرفض").rejects.toThrow();
    expect(await events(email)).toBe(CONFIRM_PER_EMAIL_HOURLY);
  });

  it("طلبات متوازية لا تتجاوز الحد: بعد أربعة إرسالات، ثلاث متوازية يدخل منها واحدة فقط (P1-07)", async () => {
    const email = `race-${Date.now()}@limits.test`;
    for (let i = 0; i < CONFIRM_PER_EMAIL_HOURLY - 1; i += 1) {
      await expect(request(email)).resolves.toHaveProperty("status", "ok");
      await backdate(email);
    }
    const codesBefore = codes.length;
    const burst = await Promise.allSettled([request(email), request(email), request(email)]);
    // الخاصية الأمنية: إرسال واحد فقط مهما تزامن الطلب — البقية إما مرفوضة بالحد أو مردودة مبكرًا بمهلة إعادة الإرسال
    const sends = burst.filter((r) => r.status === "fulfilled" && !((r.value as { resent_after_sec?: number }).resent_after_sec)).length;
    expect(sends, "إرسال فعلي واحد فقط لا يتجاوز الحد بالتزامن").toBe(1);
    expect(codes.length - codesBefore, "كود واحد فعلًا وصل البريد").toBe(1);
    expect(await events(email)).toBe(CONFIRM_PER_EMAIL_HOURLY);
  });

  it("طلبات متزامنة لبريد جديد تنتج إرسالًا واحدًا: مهلة الإعادة تُفحص تحت القفل أيضًا (P1-02 من مراجعة الإنتاج)", async () => {
    const email = `race-${Date.now()}@limits.test`;
    const ip = `203.0.113.${(Date.now() % 100) + 20}`;
    // قبل الإصلاح: الثلاثة تجتاز فحص المهلة بلا قفل معًا فيُنشئ كلٌّ كودًا ويرسل رسالة (3 رسائل)
    const results = await Promise.all([request(email, ip), request(email, ip), request(email, ip)]);
    const sent = results.filter((r) => r.resent_after_sec === undefined);
    expect(sent).toHaveLength(1);
    expect(await events(email)).toBe(1);
  });

  it("حد الجهاز يعدّ الإرسال عبر بريدات مختلفة من الـIP نفسه (P1-07)", async () => {
    const ip = `203.0.113.${(Date.now() % 200) + 10}`;
    // بذرة نظيفة للجهاز هذا مهما تركت تشغيلات سابقة (أحداثها من نفس الـIP بالصدفة)
    await pool.query("DELETE FROM confirm_code_events WHERE ip = $1", [ip]);
    // سبق للجهاز إرسال حد-1 كودًا خلال الساعة (بذرة مباشرة في جدول الأحداث — مصدر العدّ نفسه)
    for (let i = 0; i < CONFIRM_PER_IP_HOURLY - 1; i += 1) {
      await pool.query("INSERT INTO confirm_code_events (company_id, email, ip) VALUES ($1, $2, $3)", [companyId, `seeded-${i}-${Date.now()}@limits.test`, ip]);
    }
    // الإرسال رقم الحد كاملًا: يمر
    await expect(request(`ip-last-${Date.now()}@limits.test`, ip)).resolves.toHaveProperty("status", "ok");
    // الذي يليه من الجهاز نفسه: مرفوض ولو ببريد جديد كليًا
    await expect(request(`ip-next-${Date.now()}@limits.test`, ip)).rejects.toThrow();
  });

  it("محاولات إدخال خاطئة متوازية لا تتجاوز خمسًا، والكود الصحيح بعدها مرفوض (P1-08)", async () => {
    const email = `attempts-${Date.now()}@limits.test`;
    await expect(request(email)).resolves.toHaveProperty("status", "ok");
    const code = codes.at(-1)!;
    const wrong = code === "000000" ? "000001" : "000000";
    // عشر محاولات خاطئة متوازية: كلها مرفوضة، والعداد لا يتجاوز الخمس (الزيادة ذرّية بشرط الحد)
    const burst = await Promise.allSettled(Array.from({ length: 10 }, () => verifyConfirmCode({ pool }, { companyId, email, code: wrong })));
    expect(burst.every((r) => r.status === "rejected")).toBe(true);
    const row = (await pool.query("SELECT confirm_attempts AS a FROM candidates WHERE company_id = $1 AND lower(email) = $2", [companyId, email])).rows[0];
    expect(Number(row.a), "العداد توقف عند الحد رغم التزامن").toBe(CONFIRM_MAX_INPUT_ATTEMPTS);
    // استُنفدت المحاولات: الكود الصحيح نفسه لا يعود مقبولًا حتى كود جديد
    await expect(verifyConfirmCode({ pool }, { companyId, email, code })).rejects.toThrow();
  });

  it("خمس محاولات خاطئة متتابعة ثم رفض دائم، والكود الجديد يعيد التصفير (السلوك القائم محفوظ)", async () => {
    const email = `sequential-${Date.now()}@limits.test`;
    await expect(request(email)).resolves.toHaveProperty("status", "ok");
    const code = codes.at(-1)!;
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < CONFIRM_MAX_INPUT_ATTEMPTS; i += 1) {
      await expect(verifyConfirmCode({ pool }, { companyId, email, code: wrong })).rejects.toThrow();
    }
    await expect(verifyConfirmCode({ pool }, { companyId, email, code: wrong })).rejects.toThrow();
    await backdate(email);
    await expect(request(email)).resolves.toHaveProperty("status", "ok");
    const fresh = codes.at(-1)!;
    await expect(verifyConfirmCode({ pool }, { companyId, email, code: fresh })).resolves.toHaveProperty("ticket");
  });
});
