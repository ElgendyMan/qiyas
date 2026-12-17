// @vitest-environment jsdom
/** اختبارات صفحة إنشاء الحساب: عدم تطابق كلمتي المرور يظهر رسالة محلية بلغة الواجهة وبلا طلب شبكة، ثم يُرسل الطلب بعد التصحيح. */
import { describe, expect, it } from "vitest";
import { type ApiCall, alerts, fieldLabeled, mockApi, render, setValue, submit, tick } from "../../testing/render.js";
import { RegisterPage } from "./RegisterPage.js";

const MISMATCH_AR = "كلمتا المرور غير متطابقتين.";
const MISMATCH_EN = "Passwords do not match.";
const COMPANY_ID = "c-1111-4111-8111-111111111111";

/** تركّب الصفحة بلغة مع عميل واجهة يسجل النداءات ويرد نجاح التسجيل. */
async function mount(lang: "ar" | "en") {
  const calls: ApiCall[] = [];
  mockApi((call) => {
    calls.push(call);
    return { status: 201, body: { company_id: COMPANY_ID, status: "pending_activation" } };
  });
  const { host } = await render(<RegisterPage />, lang);
  return { host, calls };
}

/** يملأ النموذج بالقيم المعطاة. */
async function fill(host: HTMLElement, lang: "ar" | "en", confirm: string) {
  const label = lang === "ar" ? "اسم الشركة" : "Company name";
  const email = lang === "ar" ? "البريد الإلكتروني" : "Email";
  const password = lang === "ar" ? "كلمة المرور" : "Password";
  await setValue(fieldLabeled(host, label), "شركة الاختبار");
  await setValue(fieldLabeled(host, email), "owner@example.test");
  await setValue(fieldLabeled(host, password), "password-123");
  await setValue(fieldLabeled(host, lang === "ar" ? "تأكيد كلمة المرور" : "Confirm password"), confirm);
}

describe("RegisterPage", () => {
  it("كلمتا مرور غير متطابقتين: رسالة عربية واضحة (لا رسالة الخطأ العامة) وبلا أي طلب شبكة", async () => {
    const { host, calls } = await mount("ar");
    await fill(host, "ar", "password-456");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual([MISMATCH_AR]);
    expect(host.textContent).not.toContain("حدث خطأ؛ حاول مرة أخرى.");
    expect(calls).toEqual([]);
  });

  it("بالإنجليزية: رسالة عدم التطابق إنجليزية", async () => {
    const { host, calls } = await mount("en");
    await fill(host, "en", "password-456");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual([MISMATCH_EN]);
    expect(calls).toEqual([]);
  });

  it("بعد تصحيح التأكيد: الرسالة تختفي ويُرسل طلب التسجيل مرة واحدة ثم شاشة «استلمنا طلبك»", async () => {
    const { host, calls } = await mount("ar");
    await fill(host, "ar", "password-456");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual([MISMATCH_AR]);
    await setValue(fieldLabeled(host, "تأكيد كلمة المرور"), "password-123");
    await submit(host.querySelector("form"));
    await tick();
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(["POST /auth/register"]);
    expect(calls[0].body).toEqual({ company_name: "شركة الاختبار", email: "owner@example.test", password: "password-123" });
    expect(host.textContent).toContain("استلمنا طلبك");
    expect(alerts(host)).toEqual([]);
  });

  it("خطأ من الخدمة بعد إرسال الطلب: رسالته الموحدة تظهر لا رسالة التحقق المحلية", async () => {
    mockApi(() => ({ status: 409, body: { error: { code: "EMAIL_TAKEN", message_ar: "البريد مستعمل", message_en: "Email taken" } } }));
    const { host } = await render(<RegisterPage />);
    await fill(host, "ar", "password-123");
    await submit(host.querySelector("form"));
    await tick();
    expect(alerts(host)).toEqual(["البريد مستعمل"]);
    expect(host.textContent).not.toContain(MISMATCH_AR);
  });
});
