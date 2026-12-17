// @vitest-environment jsdom
/** اختبارات صفحة إعدادات الشركة: رفض الشعار غير الصالح برسالة محلية بلغة الواجهة وبلا طلب، ورفع الشعار السليم، وحفظ الحقول. */

import type { CompanySettings } from "@qiyas/contracts";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { type ApiCall, alerts, fieldLabeled, mockApi, render, setValue, submit, tick } from "../../testing/render.js";
import { SettingsPage } from "./SettingsPage.js";

const LOGO_INVALID_AR = "الشعار يجب أن يكون PNG أو SVG وبحد أقصى ميجابايت واحد.";
const LOGO_INVALID_EN = "Logo must be PNG or SVG, at most 1MB.";
const SETTINGS: CompanySettings = {
  id: "c-1111-4111-8111-111111111111",
  name: "شركة الاختبار",
  slug: "review-company",
  status: "active",
  default_locale: "ar",
  reply_promise_days: 7,
  // الحقلان في العقد ويردهما الخادم؛ الصفحة الحية لا تعرضهما ولا ترسلهما (الحفظ جزئي الحقول) فيثبتان على الافتراض
  show_score_to_candidate: false,
  public_links_disabled: false,
  logo_url: null,
};

/** عميل واجهة يرد إعدادات الشركة (برابط شعار بعد الرفع)، ويسجل النداءات. يجب تنصيبه قبل تركيب الصفحة (تحميل الإعدادات يبدأ في مؤثر التركيب). */
function api() {
  const calls: ApiCall[] = [];
  let settings: CompanySettings = { ...SETTINGS };
  mockApi((call) => {
    calls.push(call);
    if (call.path === "/companies/me") {
      if (call.method === "PATCH") settings = { ...settings, ...(call.body as object) };
      return { body: settings };
    }
    if (call.path === "/companies/me/logo") {
      settings = { ...settings, logo_url: "/api/files/f-1" };
      return { status: 201, body: { logo_url: "/api/files/f-1" } };
    }
    return undefined;
  });
  return calls;
}

/** يختار ملفًا في حقل الرفع كما يفعل المتصفح (jsdom لا يملأ files من تلق نفسه). */
async function chooseLogo(host: HTMLElement, file: File) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("حقل رفع الشعار غير موجود");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await tick();
}

/** يركّب الصفحة بعد تنصيب العميل ويرد النداءات معها. */
async function mount(lang: "ar" | "en" = "ar") {
  const calls = api();
  const { host } = await render(<SettingsPage />, lang);
  await tick();
  return { host, calls };
}

describe("SettingsPage", () => {
  it("شعار بنوع غير صالح: رسالة عربية واضحة (لا رسالة الخطأ العامة) وبلا أي طلب رفع", async () => {
    const { host, calls } = await mount();
    await chooseLogo(host, new File(["hello"], "logo.txt", { type: "text/plain" }));
    expect(alerts(host)).toEqual([LOGO_INVALID_AR]);
    expect(host.textContent).not.toContain("حدث خطأ؛ حاول مرة أخرى.");
    expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("ملف PNG أكبر من ميجابايت يُرفض محليًا كذلك", async () => {
    const { host, calls } = await mount();
    await chooseLogo(host, new File([new Uint8Array(1024 * 1024 + 1)], "big.png", { type: "image/png" }));
    expect(alerts(host)).toEqual([LOGO_INVALID_AR]);
    expect(calls.filter((call) => call.method !== "GET")).toEqual([]);
  });

  it("بالإنجليزية: رسالة رفض الشعار إنجليزية", async () => {
    const { host } = await mount("en");
    await chooseLogo(host, new File(["hello"], "logo.txt", { type: "text/plain" }));
    expect(alerts(host)).toEqual([LOGO_INVALID_EN]);
  });

  it("شعار PNG سليم: رسالة الرفض القديمة تختفي ويُرسل طلب الرفع ثم يظهر الشعار", async () => {
    const { host, calls } = await mount();
    await chooseLogo(host, new File(["hello"], "logo.txt", { type: "text/plain" }));
    expect(alerts(host)).toEqual([LOGO_INVALID_AR]);
    await chooseLogo(host, new File(["png"], "logo.png", { type: "image/png" }));
    expect(alerts(host)).toEqual([]);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual(["GET /companies/me", "POST /companies/me/logo", "GET /companies/me"]);
    expect(host.querySelector("img")?.getAttribute("src")).toBe("/api/files/f-1");
  });

  it("حفظ الحقول يرسل PATCH بقيم النموذج، ثم رسالة الحفظ تظهر وتخفي رسالة الشعار", async () => {
    const { host, calls } = await mount();
    await chooseLogo(host, new File(["hello"], "logo.txt", { type: "text/plain" }));
    await setValue(fieldLabeled(host, "اسم الشركة"), "شركة الاختبار الجديدة");
    await setValue(fieldLabeled(host, "وعد الرد (أيام)"), "5");
    await submit(host.querySelector("form"));
    await tick();
    const update = calls.find((call) => call.method === "PATCH");
    expect(update?.body).toEqual({ name: "شركة الاختبار الجديدة", default_locale: "ar", reply_promise_days: 5 });
    expect(host.textContent).toContain("حُفظت الإعدادات.");
    expect(alerts(host)).toEqual([]);
  });
});
