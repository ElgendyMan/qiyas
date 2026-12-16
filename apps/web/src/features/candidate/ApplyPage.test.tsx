// @vitest-environment jsdom
/** اختبارات صفحة التعريف ودخول المتقدم (US-R1 إلى US-R3): لغة الدعوة، خطوة التعرف مع الرابط العام، الموافقة الإلزامية، السؤال التجريبي، البدء بجسم صحيح، والباب المغلق مع استكمال الجاري. */

import type { ApplyIdentity, ApplyIdentityRequest, ApplyIntro } from "@qiyas/contracts";
import { CONSENT_TEXT } from "@qiyas/core/consent";
import { describe, expect, it } from "vitest";
import { applyIntro, startResponse } from "../../testing/fixtures.js";
import { type ApiCall, type ApiReply, alerts, buttonNamed, buttonsNamed, choose, click, errorReply, fieldLabeled, mockApi, render, setValue, submit } from "../../testing/render.js";
import { ApplyPage } from "./ApplyPage.js";

const INVITATION = "inv_a1b2c3d4";
const LINK = "plk_link0001";
const CLOSED = { reason: "paused", via: "public_link", company_name: "شركة الأفق", job_title: "مطوّر واجهات أمامية", logo_url: null };
const POLITE_AR = "هذا الرابط موقوف مؤقتًا؛ تواصل مع الشركة المرسلة لطلب رابط جديد.";
const POLITE_EN = "This link is paused; contact the sending company for a new link.";
const KNOWN: ApplyIdentity = { candidate: { name: "سارة العلي", email: "sara@example.com" }, attempts: { used: 0, allowed: 3, remaining: 3 }, in_progress: false, trial_needed: true };
const PUBLIC_LINK_INTRO = applyIntro({ via: "public_link", candidate: null });
/** تذكرة تأكيد البريد التي يمنحها الخادم بعد التحقق (تبدأ 15 دقيقة وتُستهلك عند البدء). */
const TICKET = "ctk_test_ticket01";
/** تفاصيل الاختبار في صفحة التعريف (عدد الأسئلة والمدة والخلط) — تُستبدل ككتلة. */
const INTRO_TEST = applyIntro().test;

/** معالج مسارات المتقدم (تعريف، تعرف، كود التأكيد، بدء) — كل رد ثابت أو دالة بالنداء. */
function api(
  options: {
    token?: string;
    intro?: ApplyIntro | ((call: ApiCall) => ApiReply);
    identity?: ApplyIdentity | ((call: ApiCall) => ApiReply);
    start?: (call: ApiCall) => ApiReply;
    code?: (call: ApiCall) => ApiReply;
    verify?: (call: ApiCall) => ApiReply;
  } = {},
) {
  const calls: ApiCall[] = [];
  const token = options.token ?? INVITATION;
  const of = (value: ApplyIntro | ApplyIdentity | ((call: ApiCall) => ApiReply) | undefined, fallback: ApplyIntro | ApplyIdentity) =>
    typeof value === "function" ? value : () => ({ body: value ?? fallback });
  const intro = of(options.intro, applyIntro());
  const identity = of(options.identity, KNOWN);
  mockApi((call) => {
    calls.push(call);
    if (call.path === `/apply/${token}` && call.method === "GET") return intro(call);
    if (call.method === "POST" && call.path.endsWith("/identity")) return identity(call);
    if (call.path === "/attempts/start") return options.start ? options.start(call) : { status: 201, body: startResponse() };
    // كود التأكيد: الطلب ينجح، والتحقق يمنح التذكرة — ما لم يحدد الاختبار غير ذلك
    if (call.path.endsWith("/confirm-code")) return options.code ? options.code(call) : { body: { status: "ok" } };
    if (call.path.endsWith("/verify-code")) return options.verify ? options.verify(call) : { body: { status: "ok", ticket: TICKET } };
    return undefined;
  });
  return calls;
}

/** كالخادم: خطوة التعرف تعيد البريد المكتوب بعد تنقيحه، والاسم المكتوب وإلا اسم المتقدم المعروف. */
const echoIdentity = (call: ApiCall): ApiReply => {
  const body = call.body as ApplyIdentityRequest;
  return { body: { ...KNOWN, trial_needed: false, candidate: { name: body.candidate_name ?? KNOWN.candidate?.name, email: body.candidate_email } } };
};
const identityBodies = (calls: ApiCall[]) => calls.filter((call) => call.path.endsWith("/identity")).map((call) => call.body);
const consentBox = (host: HTMLElement): HTMLInputElement | null => host.querySelector<HTMLInputElement>('input[type="checkbox"]');
const startCalls = (calls: ApiCall[]) => calls.filter((call) => call.path === "/attempts/start");
const codeCalls = (calls: ApiCall[]) => calls.filter((call) => call.path.endsWith("/confirm-code"));
const verifyCalls = (calls: ApiCall[]) => calls.filter((call) => call.path.endsWith("/verify-code"));
/** رفض الخادم بدءًا جديدًا من الرابط العام بلا تذكرة تأكيد صالحة (حقلان لرسالة واحدة). */
const ticketRequired = () =>
  errorReply(400, "VALIDATION", "قيمة غير مقبولة.", "Invalid value.", {
    field_errors: [
      { field: "confirm_ticket", message_ar: "أكّد بريدك بالكود المرسل إليك قبل بدء الاختبار.", message_en: "Confirm your email with the code sent to you before starting." },
      { field: "code", message_ar: "أكّد بريدك بالكود المرسل إليك قبل بدء الاختبار.", message_en: "Confirm your email with the code sent to you before starting." },
    ],
  });
const trialRadio = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[name="trial"]')!;

describe("صفحة التعريف (US-R1)", () => {
  it("الصفحة تبدأ بلغة الدعوة: بالإنجليزية تعرض الوظيفة وعدد الأسئلة والمدة والقواعد وما يُسجَّل ووعد الرد — بلا طلب بيانات", async () => {
    const calls = api({ intro: applyIntro({ locale: "en" }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />, "ar");
    expect(document.documentElement.dir).toBe("ltr");
    expect(calls.map((call) => call.path)).toEqual([`/apply/${INVITATION}`]);
    const text = host.textContent ?? "";
    for (const part of ["شركة الأفق", "Job: Front-End Developer", "Trial test", "20 questions", "30 min", "3 attempts", "Rules", "One question per screen", "What is recorded during the session", "Leaving the test page or switching to another tab", "Reply promise: every candidate hears back within 14 days."]) {
      expect(text).toContain(part);
    }
    // نص الموافقة من الخادم بلغة الصفحة، معروض كاملًا قبل الموافقة (US-R2)
    expect(text).toContain(CONSENT_TEXT.en);
    expect(errors).toEqual([]);
  });

  it("ترتيب ثابت بدل الخلط، والمسمى بالعربية، ومع الدعوة لا حقل بريد: بيانات المتقدم معروفة", async () => {
    api({ intro: applyIntro({ test: { ...INTRO_TEST, shuffle: false }, trial_needed: false }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    const text = host.textContent ?? "";
    expect(text).toContain("سؤال واحد في كل شاشة بترتيب ثابت.");
    expect(text).not.toContain("سؤال واحد في كل شاشة، وترتيب الأسئلة يختلف");
    expect(text).toContain("الوظيفة: مطوّر واجهات أمامية");
    expect(text).toContain("20 سؤالًا");
    expect(text).toContain("30 دقيقة");
    expect(text).toContain("3 محاولات");
    expect(text).toContain("وعد الرد: نرد على كل متقدم خلال 14 يومًا.");
    expect(text).toContain(CONSENT_TEXT.ar);
    expect(text).not.toContain("من أنت؟");
    // مربع الموافقة هو مدخل الصفحة الوحيد
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("اللغة تُثبت من الخادم لا من خيار المتصفح: دعوة إنجليزية مع لغة محفظة عربية تبدأ إنجليزية", async () => {
    const calls = api({ intro: applyIntro({ locale: "en", trial_needed: false }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />, "ar");
    expect(window.localStorage.getItem("qiyas.lang")).toBe("en");
    expect(host.textContent).toContain("Start the test");
    await click(consentBox(host));
    // الزر بالإنجليزية: طلب البدء بلغة الصفحة الحالية
    await click(buttonNamed(host, "Start the test"));
    expect(startCalls(calls)[0].body).toMatchObject({ locale: "en", invitation_token: INVITATION });
    expect(errors).toEqual([]);
  });
});

describe("الموافقة والسؤال التجريبي والبدء (US-R2 وUS-R3)", () => {
  it("بدون موافقة الزر معطّل مع تفسير السبب؛ وبالموافقة يبدأ السؤال التجريبي أول مرة، و«التالي» بلا اختيار لا يعمل", async () => {
    const calls = api();
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    expect(host.textContent).toContain("استخدمت 0 من 3 محاولات.");
    const start = buttonNamed(host, "ابدأ الاختبار");
    expect(start.disabled).toBe(true);
    expect(host.textContent).toContain("علّم مربع الموافقة أولًا؛ بدونه لا تبدأ المحاولة.");
    await click(start);
    expect(startCalls(calls)).toHaveLength(0);

    await click(consentBox(host));
    expect(buttonNamed(host, "ابدأ الاختبار").disabled).toBe(false);
    expect(host.textContent).not.toContain("علّم مربع الموافقة أولًا؛");
    await click(buttonNamed(host, "ابدأ الاختبار"));
    expect(host.textContent).toContain("سؤال تجريبي — بلا درجة");
    expect(host.textContent).toContain("سؤال تجريبي بلا درجة: ما عاصمة المملكة العربية السعودية؟");
    expect(host.textContent).toContain("جرّب الأزرار والتنقل: اختر إجابة ثم اضغط «التالي».");
    expect(buttonNamed(host, "السابق").disabled).toBe(true);
    await click(buttonNamed(host, "التالي"));
    expect(alerts(host)).toEqual(["اختر إجابة أولًا."]);
    // المرحلة التجريبية بلا إشارات جلسة (القاعدة 7)
    expect(calls.filter((call) => call.path.endsWith("/events"))).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("بعد إجابة السؤال التجريبي تبدأ الأسئلة الحقيقية: جسم البدء برمز الدعوة والموافقة واللغة فقط، والانتقال إلى المحاولة", async () => {
    const calls = api();
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    await click(consentBox(host));
    await click(buttonNamed(host, "ابدأ الاختبار"));
    await choose(trialRadio(host), "b");
    await click(buttonNamed(host, "التالي"));
    expect(host.textContent).toContain("الإجابة الصحيحة: الرياض.");
    expect(host.textContent).toContain("للمعرفة فقط — السؤال التجريبي بلا درجة.");
    expect(host.textContent).toContain("الأسئلة الحقيقية تبدأ الآن، وبدأ العد الفعلي للمحاولة.");
    const start = startCalls(calls);
    expect(start).toHaveLength(1);
    expect(start[0].body).toEqual({ invitation_token: INVITATION, public_link_token: null, consent: true, locale: "ar" });
    expect(window.location.hash).toMatch(/^#\/attempt\/att_/);
    // الدعوة ما زالت ببريدها: مسماها لا يُرسل مع البدء
    expect(calls.map((call) => call.path)).toEqual([`/apply/${INVITATION}`, "/attempts/start"]);
    expect(errors).toEqual([]);
  });

  it("من سبق له التقديم للشركة: لا سؤال تجريبي والبدء مباشر بعد الموافقة", async () => {
    const calls = api({ intro: applyIntro({ trial_needed: false, attempts: { used: 1, allowed: 3, remaining: 2 } }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(host.textContent).toContain("استخدمت 1 من 3 محاولات.");
    await click(consentBox(host));
    await click(buttonNamed(host, "ابدأ الاختبار"));
    expect(host.textContent).not.toContain("سؤال تجريبي — بلا درجة");
    expect(startCalls(calls)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("محاولة جارية: «استئناف المحاولة» يعيد إلى رمزها الجديد ولا يمر بالسؤال التجريبي", async () => {
    const calls = api({ intro: applyIntro({ trial_needed: true, in_progress: true }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(host.textContent).toContain("لديك محاولة جارية؛ «استئناف المحاولة» يعيدك إليها بوقتها المتبقي ولا يبدأ محاولة جديدة.");
    expect(buttonsNamed(host, "ابدأ الاختبار")).toHaveLength(0);
    await click(consentBox(host));
    await click(buttonNamed(host, "استئناف المحاولة"));
    expect(startCalls(calls)).toHaveLength(1);
    expect(window.location.hash).toMatch(/^#\/attempt\/att_/);
    expect(host.textContent).not.toContain("سؤال تجريبي — بلا درجة");
    expect(errors).toEqual([]);
  });

  it("سقف المحاولات: بلا متبقي لا زر بدء، ورسالة الاستنفاد", async () => {
    api({ intro: applyIntro({ attempts: { used: 3, allowed: 3, remaining: 0 } }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(host.textContent).toContain("استنفدت المحاولات المسموحة لهذا الاختبار؛ لا يمكن بدء محاولة جديدة.");
    expect(buttonsNamed(host, "ابدأ الاختبار")).toHaveLength(0);
    expect(buttonsNamed(host, "استئناف المحاولة")).toHaveLength(0);
    expect(consentBox(host)).toBeNull();
    expect(errors).toEqual([]);
  });

  it("رفض البدء من الخادم: رسالته تظهر، وتبقى الصفحة على الموافقة لإعادة المحاولة", async () => {
    const calls = api({ start: () => errorReply(409, "ATTEMPTS_EXCEEDED", "استنفدت المحاولات المسموحة لهذا الاختبار.", "You have used all allowed attempts.") });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    await click(consentBox(host));
    await click(buttonNamed(host, "ابدأ الاختبار"));
    await choose(trialRadio(host), "a");
    await click(buttonNamed(host, "التالي"));
    expect(alerts(host)).toEqual(["استنفدت المحاولات المسموحة لهذا الاختبار."]);
    expect(window.location.hash).toBe("");
    expect(buttonNamed(host, "ابدأ الاختبار").disabled).toBe(false);
    expect(errors).toEqual([]);
  });
});

describe("الرابط العام: خطوة التعرف (US-R1)", () => {
  it("قبل أي بيانات: التعريف ثم الاسم والبريد؛ وخطأ البريد عند حقه؛ ثم الموافقة والبدء ببيانات المتقدم", async () => {
    let invalid = true;
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      identity: () =>
        invalid
          ? errorReply(400, "VALIDATION", "قيمة غير مقبولة.", "Invalid value.", { field_errors: [{ field: "candidate_email", message_ar: "أدخل بريدًا صحيحًا.", message_en: "Enter a valid email." }] })
          : { body: { ...KNOWN, trial_needed: false } },
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    // التعريف ظاهر قبل طلب أي بيانات، وبلا مربع موافقة قبله
    expect(host.textContent).toContain("شركة الأفق");
    expect(host.textContent).toContain("20 سؤالًا");
    expect(host.textContent).toContain("من أنت؟");
    expect(consentBox(host)).toBeNull();

    await setValue(fieldLabeled(host, "الاسم (اختياري)"), "سارة");
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "not-an-email");
    await submit(host.querySelector("form"));
    expect(alerts(host)).toEqual(["أدخل بريدًا صحيحًا.", "صحّح الحقول المعلَّمة ثم أعد المحاولة."]);
    expect(consentBox(host)).toBeNull();

    invalid = false;
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "  sara@example.com ");
    await submit(host.querySelector("form"));
    // جولتا التعرف كلتيهما طلقت: الأولى بالبريد المرفوض كما كُتب، والثانية بالبريد مقصوص الأطراف
    expect(identityBodies(calls)).toEqual([
      { candidate_name: "سارة", candidate_email: "not-an-email" },
      { candidate_name: "سارة", candidate_email: "sara@example.com" },
    ]);
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    await click(consentBox(host));
    await click(buttonNamed(host, "ابدأ الاختبار"));
    expect(startCalls(calls)[0].body).toEqual({ invitation_token: null, public_link_token: LINK, candidate_name: "سارة", candidate_email: "sara@example.com", consent: true, locale: "ar" });
    expect(window.location.hash).toMatch(/^#\/attempt\/att_/);
    expect(errors).toEqual([]);
  });

  it("الاسم اختياري: يُرسل null لا نصًا فارغًا؛ و«ليست بياناتي» تعيد إلى نموذج التعرف بالاسم المكتوب آخرًا", async () => {
    const calls = api({ token: LINK, intro: PUBLIC_LINK_INTRO, identity: echoIdentity });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    expect(fieldLabeled(host, "البريد الإلكتروني")).toHaveProperty("type", "email");
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(host.querySelector("form"));
    expect(identityBodies(calls)).toEqual([{ candidate_name: null, candidate_email: "sara@example.com" }]);
    // بلا اسم مكتوب يُعرض اسم المتقدم المعروف في الشركة
    expect(host.textContent).toContain("مرحبًا سارة العلي");

    await click(buttonNamed(host, "ليست بياناتي — تعديلها"));
    expect(host.textContent).toContain("من أنت؟");
    expect(consentBox(host)).toBeNull();
    await setValue(fieldLabeled(host, "الاسم (اختياري)"), "سارة ب.");
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara.b@example.com");
    await submit(host.querySelector("form"));
    expect(host.textContent).toContain("مرحبًا سارة ب.");
    await click(consentBox(host));
    await click(buttonNamed(host, "ابدأ الاختبار"));
    // ما يُرسل هو الاسم المكتوب في الجولة الأخيرة من نموذج التعرف
    expect(startCalls(calls)[0].body).toEqual({ invitation_token: null, public_link_token: LINK, candidate_name: "سارة ب.", candidate_email: "sara.b@example.com", consent: true, locale: "ar" });
    expect(errors).toEqual([]);
  });
});

describe("تأكيد بريد الرابط العام بكود (المرحلة 2)", () => {
  const identityForm = (host: HTMLElement) => host.querySelector("form")!;
  /** جسم البدء من الرابط العام في هذه الاختبارات: بريد متقدم معروف ولا اسم مكتوب. */
  const publicStart = { invitation_token: null, public_link_token: LINK, candidate_name: null as string | null, candidate_email: "sara@example.com", consent: true, locale: "ar" };

  it("متقدم جديد: بعد التعرف شاشة الكود وحدها (لا نموذج تعرف ولا موافقة) والكود يُطلب تلقائيًا؛ وبتحققه تُرسل تذكرته مع البدء", async () => {
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      identity: () => ({ body: verifyCalls(calls).length ? { ...KNOWN, trial_needed: false } : { confirmation_required: true } }),
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    await setValue(fieldLabeled(host, "الاسم (اختياري)"), "سارة");
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(identityForm(host));
    // شاشة الكود وحدها: لا نموذج تعرف تحتها ولا مربع موافقة، والبريد الذي يصله الكود ظاهر
    expect(host.textContent).toContain("تأكيد بريدك");
    expect(host.textContent).toContain("sara@example.com");
    expect(host.textContent).not.toContain("من أنت؟");
    expect(host.textContent).not.toContain("الاسم (اختياري)");
    expect(consentBox(host)).toBeNull();
    expect(codeCalls(calls)).toHaveLength(1);
    expect(codeCalls(calls)[0].body).toEqual({ public_link_token: LINK, candidate_email: "sara@example.com" });
    expect(host.textContent).toContain("أُرسل الكود إلى بريدك.");
    // «تأكيد» بلا كود كامل لا يعمل: لكل كود 5 محاولات إدخال فقط على الخادم
    expect(buttonNamed(host, "تأكيد").disabled).toBe(true);
    await setValue(fieldLabeled(host, "الكود"), "123456");
    expect(buttonNamed(host, "تأكيد").disabled).toBe(false);
    await submit(host.querySelector("form"));
    expect(verifyCalls(calls)).toHaveLength(1);
    expect(verifyCalls(calls)[0].body).toEqual({ public_link_token: LINK, candidate_email: "sara@example.com", code: "123456" });
    // بعد التحقق: هوية كاملة وموافقة، ولا شاشة كود
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    expect(host.textContent).not.toContain("تأكيد بريدك");
    expect(codeCalls(calls)).toHaveLength(1);
    await click(consentBox(host)!);
    await click(buttonNamed(host, "ابدأ الاختبار"));
    // التذكرة من التحقق هي ما يفتح البدء — تُستهلك عندها فلا تصلح لبدء ثانٍ
    expect(startCalls(calls)).toHaveLength(1);
    expect(startCalls(calls)[0].body).toEqual({ ...publicStart, candidate_name: "سارة", candidate_email: "sara@example.com", confirm_ticket: TICKET });
    expect(window.location.hash).toMatch(/^#\/attempt\/att_/);
    expect(errors).toEqual([]);
  });

  it("كود خاطئ: رسالته عند حقل الكود، والبقاء على شاشته بلا نداء تعرف ولا بدء", async () => {
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      identity: () => ({ body: { confirmation_required: true } }),
      verify: () =>
        errorReply(400, "VALIDATION", "قيمة غير مقبولة.", "Invalid value.", { field_errors: [{ field: "code", message_ar: "الكود غير صحيح أو منتهي؛ اطلب كودًا جديدًا.", message_en: "The code is incorrect or expired; request a new one." }] }),
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(identityForm(host));
    expect(codeCalls(calls)).toHaveLength(1);
    await setValue(fieldLabeled(host, "الكود"), "000000");
    await submit(host.querySelector("form"));
    expect(verifyCalls(calls)).toHaveLength(1);
    // سبب الرفض ظاهر بموضعه (عند الحقل) لا جملة التصحيح وحدها
    expect(alerts(host)).toEqual(["الكود غير صحيح أو منتهي؛ اطلب كودًا جديدًا.", "صحّح الحقول المعلَّمة ثم أعد المحاولة."]);
    expect(host.textContent).toContain("تأكيد بريدك");
    expect(host.textContent).not.toContain("من أنت؟");
    expect(identityBodies(calls)).toHaveLength(1);
    expect(consentBox(host)).toBeNull();
    expect(startCalls(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("«إعادة الإرسال» داخل مهلة 30 ثانية: لا كود جديد على الخادم، ونصّ «الكود السابق ما زال صالحًا»", async () => {
    let sends = 0;
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      identity: () => ({ body: { confirmation_required: true } }),
      code: () => (++sends > 1 ? { body: { status: "ok", resent_after_sec: 30 } } : { body: { status: "ok" } }),
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(identityForm(host));
    expect(codeCalls(calls)).toHaveLength(1);
    expect(host.textContent).toContain("أُرسل الكود إلى بريدك.");
    await click(buttonNamed(host, "إعادة إرسال الكود"));
    expect(codeCalls(calls)).toHaveLength(2);
    expect(codeCalls(calls)[1].body).toEqual({ public_link_token: LINK, candidate_email: "sara@example.com" });
    expect(host.textContent).toContain("الكود السابق ما زال صالحًا: أُرسل قبل أقل من 30 ثانية. إن لم يصلك فانتظر ثم أعد الإرسال.");
    expect(host.textContent).not.toContain("أُرسل الكود إلى بريدك.");
    expect(errors).toEqual([]);
  });

  it("متقدم عائد بلا تذكرة (سبق له المحاولة): البدء مرفوض لغيابها فتأتي شاشة الكود مكان الموافقة، وبالتحقق يُعاد البدء بتذكرة جديدة", async () => {
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      // عدادات تُعاد مباشرة (محاولة سابقة تُغني عن التأكيد لعرضها) — لكن البدء الجديد يشترط التذكرة
      identity: () => ({ body: { ...KNOWN, trial_needed: false } }),
      start: (call) => ((call.body as { confirm_ticket?: string }).confirm_ticket ? { status: 201, body: startResponse() } : ticketRequired()),
      verify: () => ({ body: { status: "ok", ticket: "ctk_test_renewed" } }),
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(identityForm(host));
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    expect(codeCalls(calls)).toHaveLength(0);
    await click(consentBox(host)!);
    await click(buttonNamed(host, "ابدأ الاختبار"));
    // رفض البدء لغياب التذكرة: شاشة الكود مكان الموافقة بلا رسالة رفض تقنية، والكود يُطلب تلقائيًا لبريد المتقدم
    expect(startCalls(calls)).toHaveLength(1);
    // بلا تذكرة لا مفتاح confirm_ticket في الجسم أصلًا
    expect(startCalls(calls)[0].body).toEqual(publicStart);
    expect(startCalls(calls)[0].body).not.toHaveProperty("confirm_ticket");
    expect(host.textContent).toContain("تأكيد بريدك");
    expect(host.textContent).toContain("sara@example.com");
    expect(host.textContent).not.toContain("أكّد بريدك بالكود المرسل إليك قبل بدء الاختبار.");
    expect(consentBox(host)).toBeNull();
    expect(codeCalls(calls)).toHaveLength(1);
    expect(codeCalls(calls)[0].body).toEqual({ public_link_token: LINK, candidate_email: "sara@example.com" });
    expect(window.location.hash).toBe("");
    await setValue(fieldLabeled(host, "الكود"), "654321");
    await submit(host.querySelector("form"));
    expect(verifyCalls(calls)[0].body).toEqual({ public_link_token: LINK, candidate_email: "sara@example.com", code: "654321" });
    // عاد إلى الموافقة وعلمها باقٍ كما كان: لا إعادة لعلم ما وافق عليه في الصفحة نفسها
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    expect(host.textContent).not.toContain("تأكيد بريدك");
    expect(consentBox(host)?.checked).toBe(true);
    await click(buttonNamed(host, "ابدأ الاختبار"));
    expect(startCalls(calls)).toHaveLength(2);
    expect(startCalls(calls)[1].body).toEqual({ ...publicStart, confirm_ticket: "ctk_test_renewed" });
    expect(window.location.hash).toMatch(/^#\/attempt\/att_/);
    expect(errors).toEqual([]);
  });

  it("التذكرة تخص بريدها: بعد «ليست بياناتي» وبريد آخر يُطلب الكود له وحده وتُرسل تذكرته لا تذكرة الأول", async () => {
    const calls = api({
      token: LINK,
      intro: PUBLIC_LINK_INTRO,
      // الخادم: بريد تحقق منه تُعاد هويته وعداداته (باسم يخص بريده)، وما لم يتحقق منه يطلب التأكيد
      identity: (call) => {
        const typed = (call.body as ApplyIdentityRequest).candidate_email;
        if (!verifyCalls(calls).some((done) => (done.body as { candidate_email: string }).candidate_email === typed)) return { body: { confirmation_required: true } };
        return { body: { ...KNOWN, trial_needed: false, candidate: { name: typed === "sara.b@example.com" ? "سارة ب." : KNOWN.candidate!.name, email: typed } } };
      },
      start: (call) => ((call.body as { confirm_ticket?: string }).confirm_ticket ? { status: 201, body: startResponse() } : ticketRequired()),
      verify: (call) => ({ body: { status: "ok", ticket: `ctk_for_${(call.body as { candidate_email: string }).candidate_email}` } }),
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(identityForm(host));
    await setValue(fieldLabeled(host, "الكود"), "111111");
    await submit(host.querySelector("form"));
    expect(host.textContent).toContain("مرحبًا سارة العلي");
    // شاشة الكود تعيد إلى التعرف: الاسم المكتوب آخرًا محفوظ، والكود يُطلب للبريد الجديد فقط
    await click(buttonNamed(host, "ليست بياناتي — تعديلها"));
    expect(codeCalls(calls)).toHaveLength(1);
    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara.b@example.com");
    await submit(identityForm(host));
    expect(host.textContent).toContain("تأكيد بريدك");
    expect(host.textContent).toContain("sara.b@example.com");
    expect(host.textContent).not.toContain("sara@example.com");
    await setValue(fieldLabeled(host, "الكود"), "222222");
    await submit(host.querySelector("form"));
    expect(codeCalls(calls).map((call) => (call.body as { candidate_email: string }).candidate_email)).toEqual(["sara@example.com", "sara.b@example.com"]);
    expect(host.textContent).toContain("مرحبًا سارة ب.");
    await click(consentBox(host)!);
    await click(buttonNamed(host, "ابدأ الاختبار"));
    expect(startCalls(calls)).toHaveLength(1);
    expect(startCalls(calls)[0].body).toEqual({ ...publicStart, candidate_name: null, candidate_email: "sara.b@example.com", confirm_ticket: "ctk_for_sara.b@example.com" });
    expect(errors).toEqual([]);
  });
});

describe("الباب المغلق (القاعدة 8)", () => {
  it("رابط موقوف: الرسالة المهذبة بلا أكواد، واسم الشركة والوظيفة، واستكمال المحاولة الجارية بالبريد", async () => {
    let closed = true;
    const calls: ApiCall[] = [];
    mockApi((call) => {
      calls.push(call);
      if (call.method === "GET") return closed ? errorReply(409, "LINK_PAUSED", POLITE_AR, POLITE_EN, CLOSED) : { body: applyIntro() };
      if (call.path.endsWith("/identity")) {
        closed = false;
        return { body: { ...KNOWN, in_progress: true, trial_needed: true } };
      }
      return { status: 200, body: startResponse({ resumed: true, attempt_token: "att_resumed" }) };
    });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    const text = host.textContent ?? "";
    expect(text).toContain("شركة الأفق");
    expect(text).toContain("الوظيفة: مطوّر واجهات أمامية");
    expect(text).toContain("هذا الرابط غير متاح الآن");
    expect(text).toContain(POLITE_AR);
    expect(text).toContain("للاستفسار تواصل مع الشركة عبر القناة التي وصلك منها الرابط.");
    expect(text).not.toContain("LINK_PAUSED");
    expect(text).not.toContain("الموافقة");
    // بلا تعريف: لا عدادات ولا قواعد
    expect(text).not.toContain("20 سؤالًا");

    await setValue(fieldLabeled(host, "البريد الإلكتروني"), "sara@example.com");
    await submit(host.querySelector("form"));
    expect(calls.find((call) => call.path.endsWith("/identity"))?.body).toEqual({ candidate_name: null, candidate_email: "sara@example.com" });
    // بلا صفحة تعريف بعد إغلاق الباب: نص الموافقة من النص المشترك نفسه الذي يحفظه الخادم
    expect(host.textContent).toContain(CONSENT_TEXT.ar);
    expect(buttonsNamed(host, "ابدأ الاختبار")).toHaveLength(0);
    await click(consentBox(host));
    await click(buttonNamed(host, "استئناف المحاولة"));
    expect(startCalls(calls)[0].body).toEqual({ invitation_token: null, public_link_token: LINK, candidate_name: null, candidate_email: "sara@example.com", consent: true, locale: "ar" });
    expect(window.location.hash).toBe("#/attempt/att_resumed");
    expect(errors).toEqual([]);
  });

  it("بلغة إنجليزية: الرسالة المهذبة الإنجليزية", async () => {
    api({ token: LINK, intro: () => errorReply(409, "LINK_PAUSED", POLITE_AR, POLITE_EN, CLOSED) });
    const { host, errors } = await render(<ApplyPage token={LINK} />, "en");
    expect(document.documentElement.dir).toBe("ltr");
    expect(host.textContent).toContain("This link is not available right now");
    expect(host.textContent).toContain(POLITE_EN);
    expect(host.textContent).not.toContain(POLITE_AR);
    expect(errors).toEqual([]);
  });

  it("رابط مستنفد بباب الرابط: رسالة الخادم، وصندوق استكمال المحاولة الجارية باقٍ (القاعدة 8)", async () => {
    api({ token: LINK, intro: () => errorReply(409, "LINK_EXHAUSTED", "سبب مهذب", "Polite reason", CLOSED) });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    expect(host.textContent).toContain("هذا الرابط غير متاح الآن");
    expect(host.textContent).toContain("سبب مهذب");
    expect(host.textContent).toContain("للاستفسار تواصل مع الشركة عبر القناة التي وصلك منها الرابط.");
    // الإغلاق يمنع الدخول الجديد لا استكمال محاولة بدأت من هذا الرابط
    expect(host.textContent).toContain("بدأت محاولة من هذا الرابط؟");
    expect(errors).toEqual([]);
  });

  it("دعوة منتهية بباب الدعوة: رسالة الخادم وبلا صندوق استكمال (خاص بالرابط العام)", async () => {
    api({ token: INVITATION, intro: () => errorReply(410, "LINK_EXPIRED", "سبب مهذب", "Polite reason", { ...CLOSED, reason: "expired", via: "invitation" }) });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(host.textContent).toContain("سبب مهذب");
    expect(host.textContent).not.toContain("بدأت محاولة من هذا الرابط؟");
    expect(errors).toEqual([]);
  });

  it("اختبار مؤرشف: رسالة الخادم وبلا صندوق استكمال", async () => {
    api({ token: LINK, intro: () => errorReply(410, "TEST_STATE_INVALID", "هذا الاختبار لم يعد متاحًا؛ تواصل مع الشركة المرسلة.", "No longer available.", { ...CLOSED, reason: "test_unavailable" }) });
    const { host, errors } = await render(<ApplyPage token={LINK} />);
    expect(host.textContent).toContain("هذا الاختبار لم يعد متاحًا؛ تواصل مع الشركة المرسلة.");
    expect(host.textContent).not.toContain("بدأت محاولة من هذا الرابط؟");
    expect(errors).toEqual([]);
  });

  it("رمز مجهول: نص الواجهة المهذب لا رسالة الخادم التقنية", async () => {
    api({ token: "inv_unknown", intro: () => errorReply(404, "NOT_FOUND", "المسار غير موجود.", "The requested path does not exist.") });
    const { host, errors } = await render(<ApplyPage token="inv_unknown" />);
    expect(host.textContent).toContain("رابط الدخول غير صالح أو ناقص؛ تأكد من فتحه كاملًا من بريدك، أو تواصل مع الشركة المرسلة.");
    expect(host.textContent).not.toContain("المسار غير موجود.");
    expect(host.textContent).not.toContain("شركة الأفق");
    expect(errors).toEqual([]);
  });

  it("خطأ آخر: شريط وزر إعادة المحاولة يعيد التحميل", async () => {
    let tries = 0;
    const calls = api({
      intro: () => {
        tries += 1;
        return tries === 1 ? errorReply(500, "INTERNAL", "حدث خطأ غير متوقع.", "An unexpected error occurred.") : { body: applyIntro() };
      },
    });
    const { host, errors } = await render(<ApplyPage token={INVITATION} />);
    expect(alerts(host)).toEqual(["حدث خطأ غير متوقع."]);
    await click(buttonNamed(host, "إعادة المحاولة"));
    expect(calls).toHaveLength(2);
    expect(host.textContent).toContain("الموافقة");
    expect(alerts(host)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
