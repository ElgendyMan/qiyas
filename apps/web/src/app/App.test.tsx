// @vitest-environment jsdom
/** اختبارات التوجيه على مستوى التطبيق (US-R1 والقاعدة 9 وUS-C9 وUS-C10): صفحات المتقدم بلا جلسة ولا قائمة موظفين، ومبدّل اللغة يغيب عن المحاولة، والدعوات والروابط من صفحة الاختبار. */
import { act } from "react";
import { describe, expect, it } from "vitest";
import { applyIntro, attemptState, invitationList, meResponse, testDetail } from "../testing/fixtures.js";
import { type ApiCall, buttonNamed, buttonsNamed, click, errorReply, mockApi, render, tick } from "../testing/render.js";
import { App } from "./App.js";

const INVITE = "inv_a1b2c3d4";
const ATTEMPT = "att_0123456789abcdef0123456789abcdef";
const TEST_ID = "11111111-2222-4333-8444-555555555555";
const PREVIEW = { locale: "ar", subject: "دعوة إلى اختبار", body: "نص المعاينة" };
const paths = (calls: ApiCall[]) => calls.map((call) => call.path);

/** عميل واجهة التطبيق: جلسة (صالحة أو مرفوضة) واختبار ببيانات صفحة الدعوات والروابط. */
function api(options: { signedOut?: boolean; status?: "draft" | "published" } = {}) {
  const calls: ApiCall[] = [];
  const test = testDetail({ id: TEST_ID, status: options.status ?? "published" });
  mockApi((call) => {
    calls.push(call);
    if (call.path === `/apply/${INVITE}`) return { body: applyIntro() };
    if (call.path === `/attempts/${ATTEMPT}`) return { body: attemptState() };
    if (call.path === "/auth/me") return options.signedOut ? errorReply(401, "UNAUTHORIZED", "لا جلسة.", "No session.") : { body: meResponse() };
    if (call.method === "GET" && call.path === `/tests/${TEST_ID}`) return { body: test };
    if (call.method === "GET" && call.path === `/tests/${TEST_ID}/links`) return { body: [] };
    if (call.method === "GET" && call.path === `/tests/${TEST_ID}/invitations`) return { body: invitationList([]) };
    if (call.path === `/tests/${TEST_ID}/invitations/preview`) return { body: PREVIEW };
    return undefined;
  });
  return calls;
}

/** غيّر الهاش داخل التطبيق: حدث hashchange يصل من المتصفح في مهمة لاحقة. */
async function open(path: string) {
  await act(async () => {
    window.location.hash = path;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  // (المرحلة 6) التنقل يحمّل صفحة كسولة: انتظار حل حزمتها قبل فحص المحتوى
  for (let i = 0; i < 20 && document.body.textContent?.includes("جارٍ التحميل"); i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

describe("صفحات المتقدم بلا جلسة (US-R1)", () => {
  it("صفحة التعريف: لا سؤال عن الجلسة، ولا قائمة موظفين ولا شعار «سري»، ومبدّل اللغة يعمل بلا طلبات جديدة", async () => {
    const calls = api({ signedOut: true });
    window.location.hash = `/apply/${INVITE}`;
    const { host, errors } = await render(<App />);
    expect(host.textContent).toContain("شركة الأفق");
    expect(host.textContent).toContain("الوظيفة: مطوّر واجهات أمامية");
    expect(paths(calls)).toEqual([`/apply/${INVITE}`]);
    for (const name of ["الأسئلة", "الاختبارات", "خروج"]) expect(buttonsNamed(host, name)).toHaveLength(0);
    expect(host.textContent).not.toContain("سري — للاستخدام الداخلي");

    await click(buttonNamed(host, "English"));
    expect(document.documentElement.dir).toBe("ltr");
    expect(host.textContent).toContain("Job: Front-End Developer");
    expect(paths(calls)).toEqual([`/apply/${INVITE}`]);
    for (const name of ["Questions", "Tests", "Log out"]) expect(buttonsNamed(host, name)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("صفحة المحاولة: لغتها ثابتة منذ البدء (القاعدة 9) فلا مبدّل لغة فيها، ولا قائمة ولا شعار ولا سؤال عن الجلسة", async () => {
    const calls = api();
    window.location.hash = `/attempt/${ATTEMPT}`;
    const { host, errors } = await render(<App />);
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(host.textContent).toContain("قياس");
    expect(buttonsNamed(host, "English")).toHaveLength(0);
    expect(buttonsNamed(host, "العربية")).toHaveLength(0);
    for (const name of ["الأسئلة", "الاختبارات", "خروج"]) expect(buttonsNamed(host, name)).toHaveLength(0);
    expect(host.textContent).not.toContain("سري — للاستخدام الداخلي");
    expect(paths(calls)).toEqual([`/attempts/${ATTEMPT}`]);
    expect(errors).toEqual([]);
  });

  it("من صفحة المتقدم إلى صفحة موظف في الوثيقة نفسها: الجلسة تُسأل حينها فقط، فلا تعليق على «جارٍ التحميل»", async () => {
    const calls = api({ signedOut: true });
    window.location.hash = `/apply/${INVITE}`;
    const { host, errors } = await render(<App />);
    expect(host.textContent).toContain("شركة الأفق");
    await open("/app");
    expect(paths(calls)).toEqual([`/apply/${INVITE}`, "/auth/me"]);
    expect(host.textContent).toContain("تسجيل الدخول");
    expect(host.textContent).not.toContain("شركة الأفق");
    expect(errors).toEqual([]);
  });

  it("وبجلسة صالحة: لوحة الموظف وقائمتها وشعار السرية يظهرون بعد أول صفحة متقدم", async () => {
    const calls = api();
    window.location.hash = `/apply/${INVITE}`;
    const { host, errors } = await render(<App />);
    await open("/app");
    expect(paths(calls)).toEqual([`/apply/${INVITE}`, "/auth/me"]);
    expect(host.textContent).toContain("مرحبًا مالك الأفق");
    expect(buttonsNamed(host, "الاختبارات")).toHaveLength(1);
    expect(host.textContent).toContain("سري — للاستخدام الداخلي");
    expect(errors).toEqual([]);
  });
});

describe("الدعوات والروابط من صفحة الاختبار (US-C9 وUS-C10)", () => {
  it("اختبار منشور: زر «الدعوات والروابط» ينقل إلى صفحتها، وفيها قائمة الموظفين وشعار السرية وزر إنشاء رابط", async () => {
    const calls = api();
    window.location.hash = `/tests/${TEST_ID}`;
    const { host, errors } = await render(<App />);
    await click(buttonNamed(host, "الدعوات والروابط"));
    await tick(20);
    expect(window.location.hash).toBe(`#/tests/${TEST_ID}/share`);
    expect(host.textContent).toContain("الدعوات والروابط — اختبار التجربة");
    expect(host.textContent).toContain("نص المعاينة");
    expect(buttonNamed(host, "إنشاء رابط")).toBeDefined();
    expect(buttonsNamed(host, "الاختبارات")).toHaveLength(1);
    expect(host.textContent).toContain("سري — للاستخدام الداخلي");
    // بيانات الصفحة كلها محمّلة: الاختبار، فالروابط، فمعاينة الدعوات وقائمتها، فالمعاينة بلغة الشركة التي تثبتها القائمة
    expect(paths(calls)).toEqual([
      "/auth/me",
      `/tests/${TEST_ID}`,
      `/tests/${TEST_ID}`,
      `/tests/${TEST_ID}/links`,
      `/tests/${TEST_ID}/invitations/preview`,
      `/tests/${TEST_ID}/invitations`,
      `/tests/${TEST_ID}/invitations/preview`,
    ]);
    expect(calls[6]?.query.toString()).toBe("locale=ar");

    await click(buttonNamed(host, "العودة إلى الاختبار"));
    await tick(20);
    expect(window.location.hash).toBe(`#/tests/${TEST_ID}`);
    expect(buttonNamed(host, "الدعوات والروابط")).toBeDefined();
    expect(errors).toEqual([]);
  });

  it("اختبار مسودة: لا زر «الدعوات والروابط» — لا دعوات ولا روابط لمسودة", async () => {
    api({ status: "draft" });
    window.location.hash = `/tests/${TEST_ID}`;
    const { host, errors } = await render(<App />);
    expect(buttonsNamed(host, "الدعوات والروابط")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("صفحة الدعوات والروابط بلا جلسة: تُسأل الجلسة فتظهر صفحة الدخول، ولا تُحمَّل بيانات الشركة", async () => {
    const calls = api({ signedOut: true });
    window.location.hash = `/tests/${TEST_ID}/share`;
    const { host, errors } = await render(<App />);
    expect(host.textContent).toContain("تسجيل الدخول");
    expect(paths(calls)).toEqual(["/auth/me"]);
    expect(errors).toEqual([]);
  });
});
