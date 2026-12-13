// @vitest-environment jsdom
/** اختبارات صفحة المحاولة (US-R4 إلى R8 والقاعدة 1 والقاعدة 9): لغة المحاولة من الخادم، سؤال واحد مع تنقّل وقفز وإجابة، الحفظ التلقائي وإعادة المحاولته والاستكمال، إشارات الجلسة، والمراجعة والتسليم المؤكد. */

import type { AttemptState } from "@qiyas/contracts";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attemptState, nextId } from "../../testing/fixtures.js";
import { type ApiCall, type ApiReply, alerts, buttonNamed, choose, click, errorReply, mockApi, render, setValue, tick } from "../../testing/render.js";
import { AttemptPage } from "./AttemptPage.js";

const TOKEN = "att_0123456789abcdef0123456789abcdef";
/** ساعة الخادم في الحالة الافتراضية: محاولة بدأت 10:00 وتنتهي 10:30. */
const START = Date.parse("2026-12-11T10:00:00.000Z");
const EVENT: ApiReply = { status: 201, body: { recorded: true, at: "2026-12-11T10:00:05.000Z" } };
const SAVED: ApiReply = { status: 200, body: { saved: true, saved_at: "2026-12-11T10:00:06.000Z" } };
const SUBMITTED: ApiReply = {
  status: 200,
  body: { submitted_at: "2026-12-11T10:20:00.000Z", status: "graded", score_pct: 50, passed: false, reply_promise_days: 7 },
};
const EXPIRED_TEXT = "انتهت مهلة هذه المحاولة وأُغلقت تلقائيًا بما أُجيب عنه.";
const SAVE_BAR = "تعذّر حفظ بعض إجاباتك؛ ما كتبته باقٍ في الصفحة ولن يضيع. سنعيد المحاولة تلقائيًا — لا تغلق الصفحة.";

interface Script {
  /** قراءة المحاولة: حالة ثابتة أو حسب النداء. */
  load?: AttemptState | ((call: ApiCall) => ApiReply);
  /** حفظ الإجابة: بعدم الإرجاع يفشل كأن الشبكة قطعت؛ والعدد لترتيب محاولات السؤال الواحد؛ ووعد لم يُحل يُبقي الحفظ معلقًا. */
  save?: (call: ApiCall, count: number) => ApiReply | undefined | Promise<ApiReply | undefined>;
  submit?: ApiReply;
}

/** عميل واجهة: قراءة المحاولة وحفظ الإجابات والتسليم وإشارات الجلسة، وكل نداء يُسجَّل. يُمرَّر سيناريو أو حالة محاولة مباشرة. */
function api(script: Script | AttemptState = {}) {
  const options: Script = "status" in script ? { load: script } : script;
  const calls: ApiCall[] = [];
  const attempts = new Map<string, number>();
  mockApi((call) => {
    calls.push(call);
    if (call.method === "POST" && call.path.endsWith("/events")) return EVENT;
    if (call.method === "POST" && call.path.endsWith("/submit")) return options.submit ?? SUBMITTED;
    if (call.method === "PUT" && call.path.includes("/answers/")) {
      const count = (attempts.get(call.path) ?? 0) + 1;
      attempts.set(call.path, count);
      return options.save ? options.save(call, count) : SAVED;
    }
    if (call.method === "GET" && call.path === `/attempts/${TOKEN}`) {
      return typeof options.load === "function" ? options.load(call) : { body: options.load ?? attemptState() };
    }
    return undefined;
  });
  return calls;
}
const loads = (calls: ApiCall[]) => calls.filter((call) => call.method === "GET");
const saves = (calls: ApiCall[]) => calls.filter((call) => call.method === "PUT");
const submits = (calls: ApiCall[]) => calls.filter((call) => call.method === "POST" && call.path.endsWith("/submit"));
const events = (calls: ApiCall[]) => calls.filter((call) => call.method === "POST" && call.path.endsWith("/events"));

const countdown = (host: HTMLElement): string | undefined => host.querySelector<HTMLElement>('span[dir="ltr"]')?.textContent;
const radios = (host: HTMLElement): HTMLInputElement[] => [...host.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const essayBox = (host: HTMLElement): HTMLTextAreaElement => {
  const found = host.querySelector("textarea");
  if (!found) throw new Error("حقل المقال غير موجود");
  return found;
};
/** حالة كل سؤال في قائمة القفز. */
const jumpStates = (host: HTMLElement): (string | null)[] => [...host.querySelectorAll("nav button")].map((button) => button.getAttribute("data-state"));
const saveState = (host: HTMLElement): string | null | undefined => host.querySelector("[data-save-state]")?.getAttribute("data-save-state");
/** زر بتسميته التي تبدأ بالنص المطلوب (أزرار القفز والمراجعة). */
function buttonLabeled(host: HTMLElement, label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((button) => button.getAttribute("aria-label")?.startsWith(label));
  if (!(found instanceof HTMLButtonElement)) throw new Error(`زر غير موجود بالتسمية: ${label}`);
  return found;
}

/** ساعة الجهاز ومؤقّت العد تحت سيطرة الاختبار — ووقت الخادم في الحالة لا يتأثر بها. */
const deviceClock = (now = START) => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"], now });
/** يمضي الوقت على الساعة والمؤقّت معًا (تقدّم المؤقّتات الوهمية يحرك الساعة الوهمية كذلك) داخل نطاق تأثيرات React. */
async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}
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
    // سؤال مقالي: نص السؤال وعدد المحارف المتبقية، وبلا اختيارات
    await click(buttonNamed(host, "Next"));
    expect(host.textContent).toContain("Question 2 of 2");
    expect(host.querySelector("section h2")?.textContent).toBe("Essay question");
    expect(host.textContent).toContain("500 of 500 characters left");
    expect(radios(host)).toHaveLength(0);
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
    expect(buttonNamed(host, "السابق").disabled).toBe(true);
    await click(buttonNamed(host, "التالي"));
    expect(host.textContent).toContain("سؤال 2 من 2");
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال مقالي");
    expect(host.textContent).toContain("بقي 500 حرفًا من 500");
    expect(host.textContent).not.toContain("الخيار الأول");
    expect(buttonNamed(host, "التالي").disabled).toBe(true);
    await click(buttonNamed(host, "السابق"));
    expect(host.textContent).toContain("سؤال 1 من 2");
    // التنقل داخل الشاشة لا يقرأ من الخادم شيئًا
    expect(loads(calls)).toHaveLength(1);
    expect(saves(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("نص بلا صيغة اللغة الأخرى: سؤال إنجليزي فقط في محاولة عربية يظهر بالإنجليزية", async () => {
    const state = attemptState();
    api({ load: { ...state, questions: [{ ...state.questions[0]!, title_ar: null, title_en: "Only in English" }, { ...state.questions[1]!, title_en: null }] } });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.querySelector("section h2")?.textContent).toBe("Only in English");
    await click(buttonNamed(host, "التالي"));
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال مقالي");
    expect(errors).toEqual([]);
  });
});

describe("التنقل والقفز والإجابة (US-R4)", () => {
  const trueFalse = () => ({ id: nextId(), position: 1, type: "true_false" as const, title_ar: "الرياض عاصمة السعودية.", title_en: "Riyadh is the capital of Saudi Arabia.", options: null, max_answer_chars: null, points: 1 });

  it("سؤال صواب/خطأ: زرّان بنصّيهما الثابتين بلغة المحاولة، والاختيار يُحفظ قيمة منطقية", async () => {
    const arabic = attemptState({ questions: [trueFalse()] });
    const calls = api({ load: arabic });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain("صواب");
    expect(host.textContent).toContain("خطأ");
    expect(radios(host).map((radio) => radio.value)).toEqual(["true", "false"]);
    await choose(radios(host)[0]!, "true");
    await tick();
    expect(saves(calls).map((call) => [call.path, call.body])).toEqual([[`/attempts/${TOKEN}/answers/${arabic.questions[0]!.id}`, { answer: true }]]);
    await choose(radios(host)[1]!, "false");
    await tick();
    expect(saves(calls)[1]?.body).toEqual({ answer: false });
    expect(radios(host)[1]?.checked).toBe(true);
    expect(errors).toEqual([]);

    api({ load: attemptState({ locale: "en", questions: [trueFalse()] }) });
    const english = await render(<AttemptPage token={TOKEN} />);
    expect(english.host.textContent).toContain("True");
    expect(english.host.textContent).toContain("False");
    expect(english.errors).toEqual([]);
  });

  it("اختيار ثم تغييره: كل نسخة تُحفظ لحظة اختيارها برقم خيارها، والمؤشر «محفوظ» بعد رد الخادم", async () => {
    const state = attemptState();
    // الخادم لا يرد على الحفظ إلا بإشرار الاختبار: فترى الحالة «جارٍ الحفظ» كما هي
    let release: (reply: ApiReply) => void = () => {};
    const calls = api({ load: state, save: () => new Promise<ApiReply | undefined>((resolve) => {
      release = resolve;
    }) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    // بلا إجابة: لا مؤشر ولا طلب
    expect(saveState(host)).toBeUndefined();
    expect(saves(calls)).toHaveLength(0);
    await choose(radios(host)[1]!, "2");
    expect(saves(calls)).toMatchObject([{ method: "PUT", path: `/attempts/${TOKEN}/answers/${state.questions[0]!.id}`, body: { answer: 2 } }]);
    expect(saveState(host)).toBe("saving");
    expect(host.querySelector("[data-save-state]")?.textContent).toBe("جارٍ الحفظ…");
    release(SAVED);
    await tick();
    expect(saveState(host)).toBe("saved");
    expect(host.querySelector("[data-save-state]")?.textContent).toBe("محفوظ");
    // تغيير الإجابة متاح في أي وقت قبل التسليم: نسخة جديدة تحل القديمة
    await choose(radios(host)[0]!, "1");
    expect(saves(calls)).toHaveLength(2);
    expect(saves(calls)[1]?.body).toEqual({ answer: 1 });
    release(SAVED);
    await tick();
    expect(saveState(host)).toBe("saved");
    expect(radios(host).map((radio) => radio.checked)).toEqual([true, false]);
    // المحاولة ما زالت جارية: لا تسليم ولا درجة
    expect(submits(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("قائمة القفز: حالة كل سؤال (الحالي/مجاب/غير مجاب) والنقر ينقل إليه مع بقاء اختياره", async () => {
    const base = attemptState();
    const state = attemptState({ questions: [base.questions[0]!, base.questions[1]!, { ...base.questions[0]!, id: nextId(), position: 3, title_ar: "سؤال ثالث", title_en: "Third question" }] });
    const calls = api({ load: state });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(jumpStates(host)).toEqual(["current", "unanswered", "unanswered"]);
    await choose(radios(host)[1]!, "2");
    await tick();
    // السؤال الحالي يُعرض «الحالي» وإن أُجيب، والباقيان بحالتهما
    expect(jumpStates(host)).toEqual(["current", "unanswered", "unanswered"]);
    expect(buttonLabeled(host, "السؤال 2").getAttribute("aria-label")).toBe("السؤال 2 — غير مجاب");
    await click(buttonLabeled(host, "السؤال 3"));
    expect(host.textContent).toContain("سؤال 3 من 3");
    expect(host.querySelector("section h2")?.textContent).toBe("سؤال ثالث");
    expect(jumpStates(host)).toEqual(["answered", "unanswered", "current"]);
    await click(buttonLabeled(host, "السؤال 1"));
    expect(radios(host).map((radio) => radio.checked)).toEqual([false, true]);
    expect(buttonNamed(host, "السابق").disabled).toBe(true);
    // القفز لا يقرأ من الخادم شيئًا ولا يعيد حفظ ما حفظ
    expect(loads(calls)).toHaveLength(1);
    expect(saves(calls)).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("المقال: يُحفظ بعد وقفة الكتابة، وعدد المحارف المتبقية ظاهر حتى حده، وتفريغه يلغي الإجابة على الخادم", async () => {
    const state = attemptState();
    const calls = api({ load: state });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "التالي"));
    const box = essayBox(host);
    expect(box.maxLength).toBe(500);
    expect(host.textContent).toContain("بقي 500 حرفًا من 500");
    const text = "خطة الإجابة";
    await setValue(box, text);
    // لم يُرسل بعد: وقفة الكتابة؛ والمؤشر «لم يُحفظ بعد»
    expect(saves(calls)).toHaveLength(0);
    expect(saveState(host)).toBe("pending");
    expect(host.textContent).toContain(`بقي ${500 - text.length} حرفًا من 500`);
    await tick(650);
    expect(saves(calls)).toMatchObject([{ path: `/attempts/${TOKEN}/answers/${state.questions[1]!.id}`, body: { answer_text: text } }]);
    await tick();
    expect(saveState(host)).toBe("saved");
    await setValue(essayBox(host), "");
    await tick(650);
    expect(saves(calls)[1]?.body).toEqual({ answer_text: "" });
    expect(jumpStates(host)).toEqual(["unanswered", "current"]);
    expect(errors).toEqual([]);
  });

  it("نص مقالي فارغ بلا إجابة محفوظة قبله لا يُرسل", async () => {
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "التالي"));
    await setValue(essayBox(host), "   ");
    await tick(650);
    expect(saves(calls)).toHaveLength(0);
    expect(saveState(host)).toBeUndefined();
    expect(errors).toEqual([]);
  });

  it("الاستكمال: الإجابات المحفوظة على الخادم تُعرض كما اختيرت بلا إعادة حفظ (US-R6)", async () => {
    const state = attemptState();
    const [first, second] = state.questions as [AttemptState["questions"][number], AttemptState["questions"][number]];
    const text = "نص محفوظ";
    const calls = api({
      load: {
        ...state,
        answers: [
          { question_id: first.id, answer: "b", saved_at: "2026-12-11T10:00:10.000Z" },
          { question_id: second.id, answer: text, saved_at: "2026-12-11T10:00:11.000Z" },
        ],
      },
    });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(radios(host).map((radio) => radio.checked)).toEqual([false, true]);
    expect(saveState(host)).toBe("saved");
    expect(jumpStates(host)).toEqual(["current", "answered"]);
    await click(buttonNamed(host, "التالي"));
    expect(essayBox(host).value).toBe(text);
    expect(host.textContent).toContain(`بقي ${500 - text.length} حرفًا من 500`);
    expect(saves(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });
});

describe("الحفظ التلقائي وإعادة المحاولة (US-R6)", () => {
  it("فشل الشبكة مرتين: إعادة محاولة تلقائية متباعدة ثم حفظ، والاختيار باقٍ طوال ذلك", async () => {
    let failing = 2;
    const calls = api({ save: () => (failing-- > 0 ? undefined : SAVED) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await choose(radios(host)[1]!, "2");
    expect(saves(calls)).toHaveLength(1);
    expect(saveState(host)).toBe("saving");
    await tick(350);
    expect(saves(calls)).toHaveLength(2);
    expect(alerts(host)).toEqual([]);
    await tick(950);
    expect(saves(calls)).toHaveLength(3);
    // كل محاولة تحمل الإجابة نفسها كما اختارها المتقدم
    expect(saves(calls).map((call) => call.body)).toEqual([{ answer: 2 }, { answer: 2 }, { answer: 2 }]);
    expect(saveState(host)).toBe("saved");
    expect(radios(host)[1]?.checked).toBe(true);
    expect(alerts(host)).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("استمرار الفشل: شريط تحذير ثابت والنص المكتوب باقٍ، وزر إعادة الحفظ يحفظ عند عودة الاتصال", async () => {
    let online = false;
    const calls = api({ save: () => (online ? SAVED : undefined) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "التالي"));
    const text = "إجابة طويلة كتبتها والاتصال مقطوع";
    await setValue(essayBox(host), text);
    // وقفة الكتابة ثم محاولتان متباعدتان تفشان
    await tick(1900);
    expect(saves(calls).length).toBeGreaterThanOrEqual(3);
    expect(saveState(host)).toBe("error");
    expect(alerts(host)[0]).toContain(SAVE_BAR);
    expect(alerts(host)[0]).toContain("إعادة الحفظ الآن");
    // دون فقدان المكتوب
    expect(essayBox(host).value).toBe(text);
    online = true;
    await click(buttonNamed(host, "إعادة الحفظ الآن"));
    await tick();
    expect(saves(calls).at(-1)?.body).toEqual({ answer_text: text });
    expect(alerts(host)).toEqual([]);
    expect(saveState(host)).toBe("saved");
    expect(essayBox(host).value).toBe(text);
    expect(errors).toEqual([]);
  });

  it("تحذير مغادرة الصفحة الأصلي يُطلق فقط وفيها ما لم يُحفظ بعد", async () => {
    api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "التالي"));
    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    await setValue(essayBox(host), "غير محفوظ بعد");
    expect(unload()).toBe(true);
    await tick(650);
    await tick();
    expect(unload()).toBe(false);
    expect(errors).toEqual([]);
  });
});

describe("الاستكمال والوقت من الخادم (US-R6 والقاعدة 1)", () => {
  it("كل ثلاثين ثانية يُصحح العد من وقت الخادم، وتُعتمد إجابة أحدث من جهاز آخر، ويبقى ما لم يُحفظ محليًا", async () => {
    deviceClock();
    const base = attemptState();
    const [first, second] = base.questions as [AttemptState["questions"][number], AttemptState["questions"][number]];
    const replies: AttemptState[] = [
      base,
      // على الخادم مضى 20 ثانية فقط (ساعة الجهاز كانت أسرع)، وجهاز آخر اختار الخيار الأول — والأسئلة هي هي
      { ...base, server_time: "2026-12-11T10:00:20.000Z", answers: [{ question_id: first.id, answer: "a", saved_at: "2026-12-11T10:00:15.000Z" }] },
    ];
    let reads = 0;
    const calls = api({ load: () => ({ body: replies[reads++]! }) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await choose(radios(host)[1]!, "2");
    await tick();
    expect(saveState(host)).toBe("saved");
    await click(buttonNamed(host, "التالي"));
    const text = "نص محلي لم يُحفظ بعد";
    await setValue(essayBox(host), text);
    expect(countdown(host)).toBe("00:30:00");
    await advance(30_000);
    expect(loads(calls)).toHaveLength(2);
    // تقدير الواجهة كان 00:29:30؛ فقول الخادم يُصححه
    expect(countdown(host)).toBe("00:29:40");
    // ما كُتب محليًا ولم يُحفظ لا يُستبدل
    expect(essayBox(host).value).toBe(text);
    await click(buttonNamed(host, "السابق"));
    expect(radios(host).map((radio) => radio.checked)).toEqual([true, false]);
    expect(jumpStates(host)).toEqual(["current", "answered"]);
    expect(errors).toEqual([]);
  });
});

describe("العد التنازلي من وقت الخادم (US-R5 والقاعدة 1)", () => {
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
    // إلى القراءة الدورية التالية لا قراءة جديدة من الخادم
    expect(loads(calls)).toHaveLength(1);
    expect(host.textContent).not.toContain("بقي أقل من خمس دقائق.");
    expect(errors).toEqual([]);
  });

  it("تحذير آخر خمس دقائق: لون تحذيري ونبضة خفيفة على العداد ونص التحذير", async () => {
    const first = api(attemptState());
    const far = await render(<AttemptPage token={TOKEN} />);
    expect(far.host.textContent).not.toContain("بقي أقل من خمس دقائق.");
    expect(countdown(far.host)).toBe("00:30:00");
    const farDigits = far.host.querySelector<HTMLElement>('span[dir="ltr"]')!;
    expect(farDigits.hasAttribute("data-low")).toBe(false);
    expect(farDigits.className).not.toContain("text-red-700");
    expect(farDigits.className).not.toContain("animate-pulse");

    const second = api(attemptState({ expires_at: "2026-12-11T10:04:30.000Z" }));
    const near = await render(<AttemptPage token={TOKEN} />);
    expect(countdown(near.host)).toBe("00:04:30");
    expect(near.host.textContent).toContain("بقي أقل من خمس دقائق.");
    const nearDigits = near.host.querySelector<HTMLElement>('span[dir="ltr"]')!;
    expect(nearDigits.getAttribute("data-low")).toBe("true");
    expect(nearDigits.className).toContain("text-red-700");
    expect(nearDigits.className).toContain("animate-pulse");
    expect(loads(first)).toHaveLength(1);
    expect(loads(second)).toHaveLength(1);
    expect([...far.errors, ...near.errors]).toEqual([]);
  });

  it("انتهاء تقدير الواجهة: تُقرأ الحالة مرة أخرى فيغلق الخادم المحاولة بما أُجيب عنه، ووعد الرد ظاهر", async () => {
    deviceClock();
    const replies: ApiReply[] = [{ body: attemptState({ expires_at: "2026-12-11T10:00:03.000Z" }) }, errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired.")];
    let reads = 0;
    const calls = api({ load: () => replies[reads++]! });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(countdown(host)).toBe("00:00:03");
    await advance(2_000);
    expect(countdown(host)).toBe("00:00:01");
    expect(loads(calls)).toHaveLength(1);
    // عند الصفر: قراءة واحدة إضافية، وردّها هو النهاية لا نص الواجهة
    await advance(1_000);
    expect(host.textContent).toContain(EXPIRED_TEXT);
    expect(host.textContent).toContain("انتهى وقت الاختبار");
    expect(host.textContent).toContain("وتعدك الشركة بالرد خلال 7 يومًا");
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
    const calls = api({ load: () => replies[reads++]! });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await advance(3_000);
    // الخادم قال إن بقي ثانية: العد يعود بتقديرها ولا تتعطل الصفحة
    expect(countdown(host)).toBe("00:00:01");
    expect(host.textContent).toContain("سؤال 1 من 2");
    expect(loads(calls)).toHaveLength(2);
    await advance(1_000);
    expect(host.textContent).toContain(EXPIRED_TEXT);
    expect(loads(calls)).toHaveLength(3);
    expect(errors).toEqual([]);
  });
});

describe("إشارات الجلسة (US-R7)", () => {
  it("مغادرة التبويب تُسجَّل عند كل وقوعها، والتحذير يظهر عند أول مغادرة فقط، وبعد مغادرة الصفحة لا مستمع", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get");
    const calls = api(attemptState());
    const { host, unmount, errors } = await render(<AttemptPage token={TOKEN} />);
    const WARNING = "سجّل النظام مغادرتك لصفحة الاختبار؛ كل مغادرة تُعدّ وتظهر للشركة.";
    expect(host.textContent).not.toContain(WARNING);
    visibility.mockReturnValue("hidden");
    await visibilityChange();
    expect(events(calls).map((call) => [call.path, call.body])).toEqual([[`/attempts/${TOKEN}/events`, { type: "tab_switch" }]]);
    expect(host.textContent).toContain(WARNING);
    await click(buttonNamed(host, "فهمت"));
    expect(host.textContent).not.toContain(WARNING);
    // مغادرة ثانية: تُسجَّل ولا يعود التحذير
    visibility.mockReturnValue("visible");
    await visibilityChange();
    visibility.mockReturnValue("hidden");
    await visibilityChange();
    expect(events(calls)).toHaveLength(2);
    expect(host.textContent).not.toContain(WARNING);
    // من مغادرة الصفحة لا يبقى مستمع
    await unmount();
    expect(host.childElementCount).toBe(0);
    await visibilityChange();
    expect(events(calls)).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document.documentElement, "requestFullscreen");
  });

  it("الخروج من ملء الشاشة يُحذَّر ويُسجَّل بتوقيت الخادم، والعودة إليه تُطلب بزر؛ ويُطلب عند البدء لا عند الاستكمال", async () => {
    let fullscreen: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreen });
    const request = vi.fn(async () => {});
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: request });
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    // المحاولة بدأت للتو (بدأت 10:00 ووقت الخادم 10:00): ملء الشاشة مطلوب
    expect(request).toHaveBeenCalledTimes(1);
    const change = async () => {
      await act(async () => {
        document.dispatchEvent(new Event("fullscreenchange"));
      });
    };
    const WARNING = "خرجت من ملء الشاشة، وسجّل النظام ذلك. عُد إلى ملء الشاشة لتكمل الاختبار.";
    fullscreen = document.documentElement;
    await change();
    expect(host.textContent).not.toContain(WARNING);
    expect(events(calls)).toHaveLength(0);
    fullscreen = null;
    await change();
    expect(host.textContent).toContain(WARNING);
    expect(events(calls).map((call) => call.body)).toEqual([{ type: "fullscreen_exit" }]);
    await click(buttonNamed(host, "العودة إلى ملء الشاشة"));
    expect(request).toHaveBeenCalledTimes(2);

    // استكمال محاولة بدأت قبل نصف ساعة لا يطلب ملء الشاشة (لا ينجح الطلب بلا ملامسة جديدة)
    request.mockClear();
    api(attemptState({ started_at: "2026-12-11T09:30:00.000Z" }));
    const resumed = await render(<AttemptPage token={TOKEN} />);
    expect(request).not.toHaveBeenCalled();
    expect(resumed.errors).toEqual([]);
    expect(errors).toEqual([]);
  });

  it("النسخ واللصق معطلان في نص السؤال والاختيارات مع إخبار المتقدم، وحقل المقال ليس من نصوص الأسئلة", async () => {
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    // أحداث الحافظة الثلاثة على نص السؤال ثم على نص اختيار: كلها ممنوعة
    const blockedOn = async (target: Element) => {
      const prevented: boolean[] = [];
      for (const name of ["copy", "cut", "paste"]) {
        await act(async () => {
          const fired = new Event(name, { bubbles: true, cancelable: true });
          target.dispatchEvent(fired);
          prevented.push(fired.defaultPrevented);
        });
      }
      return prevented;
    };
    expect(await blockedOn(host.querySelector("section h2")!)).toEqual([true, true, true]);
    expect(await blockedOn(host.querySelector("label")!)).toEqual([true, true, true]);
    expect(host.textContent).toContain("النسخ واللصق معطلان أثناء الاختبار.");
    await click(buttonNamed(host, "فهمت"));
    expect(host.textContent).not.toContain("النسخ واللصق معطلان أثناء الاختبار.");
    await click(buttonNamed(host, "التالي"));
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    essayBox(host).dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(false);
    // الإشارات هنا لإشارات الجلسة وحدها
    expect(saves(calls)).toHaveLength(0);
    expect(events(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });
});

describe("المراجعة النهائية والتسليم المؤكد (US-R8)", () => {
  /** إلى شاشة التأكيد: إجابة أول سؤال بخياره الثاني، ثم مراجعة ثم طلب التسليم. */
  async function toConfirm() {
    const state = attemptState();
    const calls = api({ load: state });
    const rendered = await render(<AttemptPage token={TOKEN} />);
    await choose(radios(rendered.host)[1]!, "2");
    await tick();
    await click(buttonNamed(rendered.host, "المراجعة والتسليم"));
    await click(buttonNamed(rendered.host, "سلّم الاختبار"));
    return { ...rendered, calls, state };
  }

  it("شاشة المراجعة تعرض الأسئلة بحالاتها مع قفز مباشر، والتسليم يطلب تأكيدًا صريحًا يوضح عدد المجاب وغير المجاب", async () => {
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await choose(radios(host)[1]!, "2");
    await tick();
    await click(buttonNamed(host, "المراجعة والتسليم"));
    expect(host.textContent).toContain("المراجعة النهائية");
    expect(host.textContent).toContain("أجبت 1 من 2، وتركت 1 بلا إجابة.");
    expect(host.textContent).toContain("الخيار الثاني");
    expect(host.textContent).toContain("غير مجاب");
    expect(buttonLabeled(host, "السؤال 2").textContent).toContain("سؤال مقالي");
    // القفز من المراجعة إلى سؤال، ثم العودة إليها
    await click(buttonLabeled(host, "السؤال 2"));
    expect(host.textContent).toContain("سؤال 2 من 2");
    await click(buttonNamed(host, "المراجعة والتسليم"));
    await click(buttonNamed(host, "سلّم الاختبار"));
    // لا تسليم قبل تأكيد صريح، والعددان في نص التأكيد
    expect(submits(calls)).toHaveLength(0);
    expect(host.textContent).toContain("تسليم الاختبار نهائيًا؟");
    expect(host.textContent).toContain("أجبت 1 وتركت 1 بلا إجابة.");
    await click(buttonNamed(host, "لا، سأراجع إجاباتي"));
    expect(host.textContent).toContain("المراجعة النهائية");
    expect(submits(calls)).toHaveLength(0);
    await click(buttonNamed(host, "العودة إلى الأسئلة"));
    expect(host.textContent).toContain("سؤال 2 من 2");
    expect(errors).toEqual([]);
  });

  it("التسليم المؤكد: صفحة تأكيد بلا رجوع ولا أزرار ولا درجة، ووعد الرد بالمدة ظاهر", async () => {
    const { host, calls, errors } = await toConfirm();
    await click(buttonNamed(host, "نعم، سلّم الاختبار"));
    expect(submits(calls)).toMatchObject([{ method: "POST", path: `/attempts/${TOKEN}/submit` }]);
    expect(host.textContent).toContain("تم إرسال اختبارك");
    expect(host.textContent).toContain("لا يمكن تعديل إجاباتك بعد الآن.");
    expect(host.textContent).toContain("وتعدك الشركة بالرد خلال 7 يومًا على بريدك، سواء جاء القبول أم لا.");
    // الدرجة وقرار النجاح لا يصلان المتقدم
    expect(host.textContent).not.toContain("50");
    expect(host.textContent).not.toContain("passed");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).not.toContain("سؤال 1 من 2");
    expect(host.textContent).not.toContain("الوقت المتبقي");
    expect(errors).toEqual([]);

    // ومع مقال بانتظار التصحيح: التأكيد نفسه، ولا درجة مبدئية ولا ملاحظة داخلية
    api({ submit: { status: 200, body: { submitted_at: "2026-12-11T10:20:00.000Z", status: "pending_review", auto_score_pct: 33.33, note_ar: "بانتظار تصحيح الإجابات المقالية", note_en: "Waiting", reply_promise_days: 7 } } });
    const pending = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(pending.host, "المراجعة والتسليم"));
    await click(buttonNamed(pending.host, "سلّم الاختبار"));
    await click(buttonNamed(pending.host, "نعم، سلّم الاختبار"));
    expect(pending.host.textContent).toContain("تم إرسال اختبارك");
    expect(pending.host.textContent).not.toContain("33");
    expect(pending.host.textContent).not.toContain("بانتظار");
    expect(pending.errors).toEqual([]);
  });

  it("وإجابة لم تُحفظ: التسليم يُمنع برسالة ولا يُسأل الخادم، حتى يُحفظ ما كُتب", async () => {
    let online = false;
    const calls = api({ save: () => (online ? SAVED : undefined) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await choose(radios(host)[1]!, "2");
    await click(buttonNamed(host, "المراجعة والتسليم"));
    await click(buttonNamed(host, "سلّم الاختبار"));
    await click(buttonNamed(host, "نعم، سلّم الاختبار"));
    // قائمة الحفظ تُستكمل أولًا (محاولتان متباعدتان) ثم يظهر المنع
    await tick(1900);
    expect(submits(calls)).toHaveLength(0);
    expect(host.textContent).toContain("تسليم الاختبار نهائيًا؟");
    expect(alerts(host)).toContain("بعض الإجابات لم تُحفظ بعد؛ لا يمكن التسليم قبل حفظها.");
    // عودة الاتصال وزر إعادة الحفظ: الشريط يختفي إلى أن يُحفظ، ثم التسليم يمر
    online = true;
    await click(buttonNamed(host, "إعادة الحفظ الآن"));
    await tick();
    expect(saves(calls).at(-1)?.body).toEqual({ answer: 2 });
    expect(alerts(host).some((text) => text?.includes("إعادة الحفظ الآن"))).toBe(false);
    await click(buttonNamed(host, "نعم، سلّم الاختبار"));
    expect(submits(calls)).toHaveLength(1);
    expect(host.textContent).toContain("تم إرسال اختبارك");
    expect(errors).toEqual([]);
  });

  it("مقال يُكتب ثم يُسلَّم فورًا: يُحفظ قبل أن يُغلق الاختبار", async () => {
    const calls = api(attemptState());
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "التالي"));
    await setValue(essayBox(host), "إجابة أخيرة");
    await click(buttonNamed(host, "المراجعة والتسليم"));
    await click(buttonNamed(host, "سلّم الاختبار"));
    await click(buttonNamed(host, "نعم، سلّم الاختبار"));
    await tick(50);
    expect(saves(calls)).toMatchObject([{ body: { answer_text: "إجابة أخيرة" } }]);
    expect(submits(calls)).toHaveLength(1);
    const order = calls.filter((call) => call.method === "PUT" || call.path.endsWith("/submit"));
    expect(order.map((call) => call.method)).toEqual(["PUT", "POST"]);
    expect(host.textContent).toContain("تم إرسال اختبارك");
    expect(errors).toEqual([]);
  });

  it("انتهى الوقت لحظة التسليم: الخادم يغلقه (410) فتُعرض نهاية الوقت لا تأكيد التسليم", async () => {
    let reads = 0;
    const replies: AttemptState[] = [attemptState(), attemptState({ status: "expired", submitted_at: "2026-12-11T10:30:00.000Z", closure: { via: "system", outcome: "graded", submitted_at: "2026-12-11T10:30:00.000Z" } })];
    const calls = api({ load: () => ({ body: replies[reads++]! }), submit: errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired.") });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    await click(buttonNamed(host, "المراجعة والتسليم"));
    await click(buttonNamed(host, "سلّم الاختبار"));
    await click(buttonNamed(host, "نعم، سلّم الاختبار"));
    await tick();
    expect(submits(calls)).toHaveLength(1);
    expect(loads(calls)).toHaveLength(2);
    expect(host.textContent).toContain(EXPIRED_TEXT);
    expect(host.textContent).not.toContain("تم إرسال اختبارك");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(errors).toEqual([]);
  });
});

describe("نهاية المحاولة وأخطاؤها", () => {
  it("محاولة أغلقها النظام: نص النهاية ووعد الرد، بلا عد ولا أسئلة ولا تسجيل إشارات", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const calls = api({ load: attemptState({ status: "expired", submitted_at: "2026-12-11T10:30:00.000Z", closure: { via: "system", outcome: "graded", submitted_at: "2026-12-11T10:30:00.000Z" } }) });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain(EXPIRED_TEXT);
    expect(host.textContent).toContain("وتعدك الشركة بالرد خلال 7 يومًا");
    expect(host.textContent).not.toContain("الوقت المتبقي");
    expect(host.textContent).not.toContain("سؤال 1 من 2");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    await visibilityChange();
    expect(events(calls)).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("محاولة سُلّمت من المتقدم أو في جهاز آخر: صفحة التأكيد ووعد الرد، بلا أزرار", async () => {
    const closed = { via: "candidate" as const, outcome: "graded" as const, submitted_at: "2026-12-11T10:20:00.000Z" };
    api({ load: attemptState({ status: "submitted", submitted_at: "2026-12-11T10:20:00.000Z", closure: { ...closed, outcome: "pending_review" as const } }) });
    const submitted = await render(<AttemptPage token={TOKEN} />);
    api({ load: attemptState({ status: "graded", submitted_at: "2026-12-11T10:20:00.000Z", closure: closed }) });
    const graded = await render(<AttemptPage token={TOKEN} />);
    for (const { host } of [submitted, graded]) {
      expect(host.textContent).toContain("تم إرسال اختبارك");
      expect(host.textContent).toContain("وتعدك الشركة بالرد خلال 7 يومًا");
      expect(host.textContent).not.toContain("الوقت المتبقي");
      expect(host.querySelectorAll("button")).toHaveLength(0);
    }
    expect([...submitted.errors, ...graded.errors]).toEqual([]);
  });

  it("الخادم أغلق المحاولة لانتهاء وقتها (410): نص النهاية المهذب لا رسالة تقنية ولا أزرار", async () => {
    api({ load: () => errorReply(410, "ATTEMPT_EXPIRED", "انتهت صلاحية الرمز.", "The token has expired.") });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain(EXPIRED_TEXT);
    expect(host.textContent).not.toContain("ATTEMPT_EXPIRED");
    expect(host.textContent).not.toContain("انتهت صلاحية الرمز.");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  it("رمز محاولة مجهول: نص يعيد المتقدم إلى رابط الدخول من بريده", async () => {
    api({ load: () => errorReply(404, "NOT_FOUND", "لا يوجد.", "Not found.") });
    const { host, errors } = await render(<AttemptPage token={TOKEN} />);
    expect(host.textContent).toContain("رابط المحاولة غير صالح؛ افتح رابط الدخول من بريدك من جديد.");
    expect(host.textContent).not.toContain("NOT_FOUND");
    expect(errors).toEqual([]);
  });

  it("خطأ آخر: شريط برسالة الخادم وزر إعادة المحاولة يعيد التحميل", async () => {
    let failing = true;
    const calls = api({ load: () => (failing ? errorReply(500, "INTERNAL", "خطأ مؤقت.", "Temporary error.") : { body: attemptState() }) });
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
