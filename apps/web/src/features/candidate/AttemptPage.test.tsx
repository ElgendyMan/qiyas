// @vitest-environment jsdom
/** اختبارات صفحة المحاولة (القاعدة 1 والقاعدة 9 وUS-R7): لغة المحاولة من الخادم، العد من وقت الخادم لا من ساعة الجهاز، السؤال والتنقل، إشارة مغادرة التبويب، ونهايات المحاولة. */
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttemptState } from "@qiyas/contracts";
import { attemptState } from "../../testing/fixtures.js";
import { alerts, buttonNamed, click, errorReply, mockApi, render, type ApiCall, type ApiReply } from "../../testing/render.js";
import { AttemptPage } from "./AttemptPage.js";

const TOKEN = "att_0123456789abcdef0123456789abcdef";
/** ساعة الخادم في الحالة الافتراضية: محاولة بدأت 10:00 وتنتهي 10:30. */
const START = Date.parse("2026-12-11T10:00:00.000Z");
const EVENT: ApiReply = { status: 201, body: { recorded: true, at: "2026-12-11T10:00:05.000Z" } };

/** عميل واجهة: قراءة المحاولة ثابتة أو حسب النداء، وتسجيل الإشارة ينجح دائمًا. */
function api(load: AttemptState | ((call: ApiCall) => ApiReply)) {
  const calls: ApiCall[] = [];
  const reply = typeof load === "function" ? load : () => ({ body: load });
  mockApi((call) => {
    calls.push(call);
    if (call.method === "POST" && call.path.endsWith("/events")) return EVENT;
    if (call.method === "GET" && call.path === `/attempts/${TOKEN}`) return reply(call);
    return undefined;
  });
  return calls;
}
const loads = (calls: ApiCall[]) => calls.filter((call) => call.method === "GET");
const events = (calls: ApiCall[]) => calls.filter((call) => call.method === "POST");

/** ساعة الجهاز ومؤقّت العد تحت سيطرة الاختبار — ووقت الخادم في الحالة لا يتأثر بها. */
const deviceClock = (now = START) => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now });
/** يمضي الوقت على الساعة والمؤقّت معًا (تقدّم المؤقّتات الوهمية يحرك الساعة الوهمية كذلك) داخل نطاق تأثيرات React. */
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}
const countdown = (host: HTMLElement): string | undefined => host.querySelector<HTMLElement>('span[dir="ltr"]')?.textContent;
/** حدث رؤية التبويب كما يطلقه المتصفح. */
async function visibilityChange() {
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("لغة المحاولة والسؤال (القاعدة 9)", () => {
  it("محاولة إنجليزية: الواجهة والسؤال والاختيارات بالإنجليزية ولو كانت لغة المتصفح المحفظة عربية", async () => {
    api(attemptState({ locale: "en" }));
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(document.documentElement.dir).toBe("ltr");
    expect(window.localStorage.getItem("qiyas.lang")).toBe("en");
    expect(host.textContent).toContain("Question 1 of 2");
    expect(host.querySelector("section h2")?.textContent).toBe("Sample question");
    expect(host.textContent).toContain("A. First option");
    expect(host.textContent).toContain("B. Second option");
    expect(buttonNamed(host, "Previous").disabled).toBe(true);
    expect(buttonNamed(host, "Next").disabled).toBe(false);
    // سؤال مقالي: نص السؤال وحد الأحرف، وبلا اختيارات
    await click(buttonNamed(host, "Next"));
    expect(host.textContent).toContain("Question 2 of 2");
    expect(host.querySelector("section h2")?.textContent).toBe("Essay question");
    expect(host.textContent).toContain("Essay question — the answer is written as text, up to 500 characters.");
    expect(host.textContent).not.toContain("First option");
    expect(buttonNamed(host, "Next").disabled).toBe(true);
    expect(errors).toEqual([]);
  });

  it("بالعربية: موضع السؤال، والاختيارات بحروف الترقيم العربية، والتنقل ذهابًا وإيابًا بحدّين معطّلين", async () => {
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(document.documentElement.dir).toBe("rtl");
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال تجريبي");
    expect(host.textContent).toContain("أ. الخيار الأول");
    expect(host.textContent).toContain("ب. الخيار الثاني");
    // التنقل داخل الشاشة لا يقرأ من الخادم شيئًا
    expect(buttonNamed(host, "السابق").disabled).toBe(true);
    await click(buttonNamed(host, "التالي"));
    expect(host.textContent).toContain("سؤال 2 من 2");
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال مقالي");
    expect(host.textContent).toContain("سؤال مقالي — تُكتب الإجابة نصًا في حد 500 حرفًا.");
    expect(host.textContent).not.toContain("الخيار الأول");
    expect(buttonNamed(host, "التالي").disabled).toBe(true);
    await click(buttonNamed(host, "السابق"));
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(loads(calls)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("نص بلا صيغة اللغة الأخرى: سؤال إنجليزي فقط في محاولة عربية يظهر بالإنجليزية", async () => {
    const state = attemptState();
    api({ ...state, questions: [{ ...state.questions[0]!, title_ar: null, title_en: "Only in English" }, { ...state.questions[1]!, title_en: null }] });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.querySelector("section h2")?.textContent).toBe("Only in English");
    await click(buttonNamed(host, "التالي"));
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال مقالي");
    expect(errors).toEqual([]);
  });
});

describe("العد التنازلي من وقت الخادم (القاعدة 1)", () => {
  it("ساعة الجهاز في شهر آخر: المتبقي ثلاثون دقيقة من وقت الخادم، وينقص بالمقدار لا بالساعة", async () => {
    deviceClock(Date.parse("2027-06-01T08:15:00.000Z"));
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(countdown(host)).toBe("00:30:00");
    await advance(5_000);
    expect(countdown(host)).toBe("00:29:55");
    // مضى ست ثوانٍ: الثواني تُقرَّب لأعلى حتى لا يظهر الصفر قبل انتهاء الوقت
    await advance(1_000);
    expect(countdown(host)).toBe("00:29:54");
    // أثناء سير المحاولة لا قراءة جديدة من الخادم
    expect(loads(calls)).toHaveLength(1);
    expect(host.textContent).not.toContain("بقي أقل من خمس دقائق.");
    expect(errors).toEqual([]);
  });

  it("تحذير آخر خمس دقائق يظهر قبل الانتهاء بخمس دقائق، والعد التفاعلي باللاتينية في سطر لاتيني الاتجاه", async () => {
    const first = api(attemptState());
    const far = await render(<AttemptPage token={TOKEN} />);
    expect(far.host.textContent).not.toContain("بقي أقل من خمس دقائق.");
    expect(countdown(far.host)).toBe("00:30:00");

    const second = api(attemptState({ expires_at: "2026-12-11T10:04:30.000Z" }));
    const near = await render(<AttemptPage token={TOKEN} />);
    expect(countdown(near.host)).toBe("00:04:30");
    expect(near.host.textContent).toContain("بقي أقل من خمس دقائق.");
    expect(loads(first)).toHaveLength(1);
    expect(loads(second)).toHaveLength(1);
    expect([...far.errors, ...near.errors]).toEqual([]);
  });

  it("انتهاء تقدير الواجهة: تُقرأ الحالة مرة أخرى فيغلق الخادم المحاولة بما أُجيب عنه", async () => {
    deviceClock();
    const replies: ApiReply[] = [{ body: attemptState({ expires_at: "2026-12-11T10:00:03.000Z" }) }, errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired.")];
    let reads = 0;
    const calls = api(() => replies[reads++]);
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(countdown(host)).toBe("00:00:03");
    await advance(2_000);
    expect(countdown(host)).toBe("00:00:01");
    expect(loads(calls)).toHaveLength(1);
    // عند الصفر: قراءة واحدة إضافية، وردّها هو النهاية لا نص الواجهة
    await advance(1_000);
    expect(host.textContent).toContain("انتهت مهلة هذه المحاولة وأُغلقت تلقائيًا بما أُجيب عنه.");
    expect(host.textContent).not.toContain("انتهى وقت المحاولة.");
    expect(host.textContent).not.toContain("الوقت المتبقي");
    // ما دامت النهاية معروضة لا قراءة جديدة
    await advance(10_000);
    expect(loads(calls)).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("انتهى تقدير الواجهة والخادم ما زال يراها جارية: تقدير جديد من قراءته، ثم يُسأل ثانية حين ينتهي فتُغلق", async () => {
    deviceClock();
    const replies: ApiReply[] = [
      { body: attemptState({ expires_at: "2026-12-11T10:00:03.000Z" }) },
      { body: attemptState({ server_time: "2026-12-11T10:00:03.000Z", expires_at: "2026-12-11T10:00:04.000Z" }) },
      errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired."),
    ];
    let reads = 0;
    const calls = api(() => replies[reads++]);
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await advance(3_000);
    // الخادم قال إن بقي ثانية: العد يعود بتقديرها ولا تتعطل الصفحة على نص «انتهى الوقت»
    expect(countdown(host)).toBe("00:00:01");
    expect(host.textContent).not.toContain("انتهى وقت المحاولة.");
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(loads(calls)).toHaveLength(2);
    await advance(1_000);
    expect(host.textContent).toContain("انتهت مهلة هذه المحاولة وأُغلقت تلقائيًا بما أُجيب عنه.");
    expect(loads(calls)).toHaveLength(3);
    expect(errors).toEqual([]);
  });
});

describe("إشارات الجلسة (US-R7)", () => {
  it("تحوّل التبويب إلى خفي يرسل إشارة مغادرة عند كل وقوعها، والعودة إلى الظهور لا ترسل، وبعد مغادرة الصفحة لا مستمع", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const calls = api(attemptState());
    const { host, unmount, errors } = await render(<AttemptPage token={TOKEN} />);
    visibility.mockReturnValue("hidden");
    await visibilityChange();
    visibility.mockReturnValue("visible");
    await visibilityChange();
    // إشارة واحدة حتى الآن: ما قبل التحوّل الخفي لا يُسجَّل
    expect(events(calls).map((call) => [call.path, call.body])).toEqual([[`/attempts/${TOKEN}/events`, { type: "tab_switch" }]]);
    visibility.mockReturnValue("hidden");
    await visibilityChange();
    expect(events(calls)).toHaveLength(2);
    // من مغادرة الصفحة لا يبقى مستمع
    await unmount();
    expect(host.childElementCount).toBe(0);
    await visibilityChange();
    expect(events(calls)).toHaveLength(2);
    expect(errors).toEqual([]);
  });
});

describe("نهاية المحاولة وأخطاؤها", () => {
  it("محاولة منتهية: نص النهاية وحده، بلا عد ولا أسئلة، ولا تسجيل إشارات", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const calls = api(attemptState({ status: "expired", submitted_at: "2026-12-11T10:30:00.000Z" }));
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain("انتهت مهلة هذه المحاولة وأُغلقت تلقائيًا بما أُجيب عنه.");
    expect(host.textContent).not.toContain("الوقت المتبقي");
    expect(host.textContent).not.toContain("سؤال 1 من 2");
    await visibilityChange();
    expect(events(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("محاولة مقدَّمة أو مصحَّحة: نص الشكر وحده في كلتيهما", async () => {
    api(attemptState({ status: "submitted", submitted_at: "2026-12-11T10:20:00.000Z" }));
    const submitted = await render(<AttemptPage token={TOKEN} />);
    api(attemptState({ status: "graded", submitted_at: "2026-12-11T10:20:00.000Z" }));
    const graded = await render(<AttemptPage token={TOKEN} />);
    for (const { host } of [submitted, graded]) {
      expect(host.textContent).toContain("سُلّمت محاولتك؛ شكرًا لتقديمك.");
      expect(host.textContent).not.toContain("الوقت المتبقي");
      expect(host.querySelectorAll("button")).toHaveLength(0);
    }
    expect([...submitted.errors, ...graded.errors]).toEqual([]);
  });

  it("الخادم أغلق المحاولة لانتهاء وقتها (410): نص النهاية المهذب لا رسالة تقنية ولا أزرار", async () => {
    api(() => errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired."));
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain("انتهت مهلة هذه المحاولة وأُغلقت تلقائيًا بما أُجيب عنه.");
    expect(host.textContent).not.toContain("ATTEMPT_EXPIRED");
    expect(host.textContent).not.toContain("انتهت صلاحية الرمز.");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("رمز محاولة مجهول: نص يعيد المتقدم إلى رابط الدخول من بريده", async () => {
    api(() => errorReply(404, "NOT_FOUND", "لا يوجد.", "Not found."));
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain("رابط المحاولة غير صالح؛ افتح رابط الدخول من بريدك من جديد.");
    expect(host.textContent).not.toContain("NOT_FOUND");
    expect(errors).toEqual([]);
  });

  it("خطأ آخر: شريط برسالة الخادم وزر إعادة المحاولة يعيد التحميل", async () => {
    let failing = true;
    const calls = api(() => (failing ? errorReply(500, "INTERNAL", "خطأ مؤقت.", "Temporary error.") : { body: attemptState() }));
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(alerts(host)).toEqual(["خطأ مؤقت."]);
    failing = false;
    await click(buttonNamed(host, "إعادة المحاولة"));
    expect(alerts(host)).toEqual([]);
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(loads(calls)).toHaveLength(2);
    expect(errors).toEqual([]);
  });
});
