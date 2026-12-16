import type { ApplyIdentity, ApplyIntro, AttemptQuestion } from "@qiyas/contracts";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../shared/api.js";
import { charsLeft, closedDetails, confirmRequired, entryOfSaved, essayTextOf, formatCountdown, isAnswered, optionMark, optionText, questionText, remainingMs, saveBodyOf, startBody, stepOf } from "./candidate-logic.js";

const STEP = { candidate: { name: "Sara", email: "sara@x.com" }, attempts: { used: 1, allowed: 3, remaining: 2 }, inProgress: false, trialNeeded: false };

const INTRO: ApplyIntro = {
  via: "invitation",
  company: { name: "شركة", logo_url: null },
  job_title: "مهندس",
  job_title_en: "Engineer",
  test: { title_ar: "اختبار", title_en: "Test", duration_min: 20, questions_count: 3, attempts_allowed: 3, shuffle: true },
  locale: "ar",
  candidate: { name: "Ali", email: "ali@x.com" },
  attempts: { used: 0, allowed: 3, remaining: 3 },
  in_progress: false,
  trial_needed: true,
  reply_promise_days: 7,
  consent: { ar: "نص", en: "text" },
  trial_question: { id: "trial", title_ar: "س", title_en: "q", options: [], correct_option_id: "b" },
};

const IDENTITY: ApplyIdentity = { candidate: { name: "Sara", email: "sara@x.com" }, attempts: { used: 1, allowed: 3, remaining: 2 }, in_progress: true, trial_needed: false };

describe("ما يعرفه الباب عن الداخل", () => {
  it("خطوة التعرف أولًا، وإلا بيانات الدعوة، وإلا لا شيء (رابط عام قبل التعرف)", () => {
    expect(stepOf(INTRO, IDENTITY)).toEqual({ candidate: IDENTITY.candidate, attempts: IDENTITY.attempts, inProgress: true, trialNeeded: false });
    expect(stepOf(INTRO, null)).toEqual({ candidate: INTRO.candidate, attempts: INTRO.attempts, inProgress: false, trialNeeded: true });
    expect(stepOf({ ...INTRO, candidate: null }, null)).toBeNull();
    expect(stepOf(null, IDENTITY)).toEqual({ candidate: IDENTITY.candidate, attempts: IDENTITY.attempts, inProgress: true, trialNeeded: false });
  });
});

describe("جسم البدء", () => {
  it("مع الدعوة: رمزها والموافقة واللغة فقط — الهوية تُقرأ من الدعوة", () => {
    expect(startBody("invitation", "inv_token", STEP, "ar", "Sara")).toEqual({ invitation_token: "inv_token", public_link_token: null, consent: true, locale: "ar" });
  });

  it("مع الرابط العام: رمزه وبريد المتقدم واسمه المكتوب", () => {
    expect(startBody("public_link", "link_token", STEP, "en", "Sara Ali")).toEqual({
      invitation_token: null,
      public_link_token: "link_token",
      candidate_name: "Sara Ali",
      candidate_email: "sara@x.com",
      consent: true,
      locale: "en",
    });
    // بلا اسم مكتوب (استكمال ببريد فقط): null لا اسم افتراضي من الواجهة
    expect(startBody("public_link", "link_token", STEP, "ar", null).candidate_name).toBeNull();
  });

  it("تذكرة تأكيد البريد (المرحلة 2): مع الرابط العام تُرسل بعد التحقق، وبلا تذكرة لا مفتاح لها؛ والدعوة لا تحتاجها", () => {
    expect(startBody("public_link", "link_token", STEP, "ar", "Sara", "ctk_verified")).toEqual({ invitation_token: null, public_link_token: "link_token", candidate_name: "Sara", candidate_email: "sara@x.com", consent: true, locale: "ar", confirm_ticket: "ctk_verified" });
    for (const without of [undefined, null, ""]) {
      const body = startBody("public_link", "link_token", STEP, "ar", "Sara", without);
      expect(body).toEqual({ invitation_token: null, public_link_token: "link_token", candidate_name: "Sara", candidate_email: "sara@x.com", consent: true, locale: "ar" });
      expect("confirm_ticket" in body).toBe(false);
    }
    expect("confirm_ticket" in startBody("invitation", "inv_token", STEP, "ar", "Sara", "ctk_verified")).toBe(false);
  });

  it("رفض البدء لغياب تذكرة التأكيد: خطأ حقول باسم confirm_ticket — لا غيره من أخطاء الحقول ولا الأكواد الأخرى", () => {
    const shape = (code: string, details: unknown) => new ApiClientError({ code, message_ar: "ع", message_en: "en", details });
    expect(confirmRequired(shape("VALIDATION", { fields: ["confirm_ticket", "code"], field_errors: [{ field: "confirm_ticket", message_ar: "أكّد بريدك", message_en: "Confirm" }, { field: "code", message_ar: "أكّد بريدك", message_en: "Confirm" }] }))).toBe(true);
    expect(confirmRequired(shape("VALIDATION", { fields: ["confirm_ticket"] }))).toBe(true);
    // كود خاطئ في شاشة التحقق ليس رفض بدء
    expect(confirmRequired(shape("VALIDATION", { fields: ["code"], field_errors: [{ field: "code", message_ar: "ع", message_en: "en" }] }))).toBe(false);
    expect(confirmRequired(shape("VALIDATION", { fields: ["candidate_email"] }))).toBe(false);
    expect(confirmRequired(shape("ATTEMPTS_EXCEEDED", { fields: ["confirm_ticket"] }))).toBe(false);
    expect(confirmRequired(new Error("network"))).toBe(false);
    expect(confirmRequired(null)).toBe(false);
  });
});

describe("بيانات الباب المغلق", () => {
  it("يستخرج السبب والباب والشركة والوظيفة من تفاصيل الخطأ", () => {
    const details = { reason: "exhausted", via: "public_link", company_name: "شركة", job_title: "مهندس", logo_url: null };
    const caught = new ApiClientError({ code: "LINK_EXHAUSTED", message_ar: "ع", message_en: "en", details });
    expect(closedDetails(caught)).toEqual(details);
    // باب الدعوة إن ذُكر، وإلا فالرابط العام
    expect(closedDetails(new ApiClientError({ code: "LINK_EXPIRED", message_ar: "a", message_en: "b", details: { ...details, via: "invitation" } }))?.via).toBe("invitation");
    expect(closedDetails(new ApiClientError({ code: "LINK_EXPIRED", message_ar: "a", message_en: "b", details: { reason: "expired" } }))).toEqual({
      reason: "expired",
      via: "public_link",
      company_name: "",
      job_title: "",
      logo_url: null,
    });
  });

  it("خطأ بلا تفاصيل إغلاق أو بسب غير معروف ليس بابًا مغلقًا", () => {
    expect(closedDetails(new Error("network"))).toBeNull();
    expect(closedDetails(new ApiClientError({ code: "NOT_FOUND", message_ar: "a", message_en: "b" }))).toBeNull();
    expect(closedDetails(new ApiClientError({ code: "LINK_EXPIRED", message_ar: "a", message_en: "b", details: { reason: "weird" } }))).toBeNull();
  });
});

describe("العد التنازلي", () => {
  it("المتبقي من فرق انتهاء المحاولة ووقت الخادم ناقص ما مضى منذ وصول الرد", () => {
    // 20 دقيقة بين وقت الخادم والانتهاء، ووصل الرد قبل 30 ثانية
    expect(remainingMs("2026-12-11T10:20:00.000Z", "2026-12-11T10:00:00.000Z", 1_000_000, 1_030_000)).toBe(1_200_000 - 30_000);
    // ساعة جهاز المتقدم متقدمة ساعة كاملة: لا أثر لها (القاعدة 1)
    expect(remainingMs("2026-12-11T10:20:00.000Z", "2026-12-11T10:00:00.000Z", 3_600_000, 3_630_000)).toBe(1_200_000 - 30_000);
    // نبضة العد قبل لحظة وصول الرد (ساعة معلّقة): لا يُضاف وقت
    expect(remainingMs("2026-12-11T10:20:00.000Z", "2026-12-11T10:00:00.000Z", 2_000_000, 1_999_000)).toBe(1_200_000);
  });

  it("صيغة ساعة:دقيقة:ثانية، وثوانٍ مقرَّبة لأعلى، وما دون الصفر صفر", () => {
    expect(formatCountdown(1_200_000)).toBe("00:20:00");
    expect(formatCountdown(3_600_000 + 1_000)).toBe("01:00:01");
    expect(formatCountdown(999)).toBe("00:00:01");
    expect(formatCountdown(0)).toBe("00:00:00");
    expect(formatCountdown(-5_000)).toBe("00:00:00");
  });
});

describe("نصوص المحاولة بلغتها", () => {
  it("السؤال والاختيار بلغة المحاولة وباللغة الأخرى إن لم يُكتبا بها", () => {
    const question = { title_ar: "سؤال", title_en: null } as AttemptQuestion;
    expect(questionText(question, "ar")).toBe("سؤال");
    expect(questionText({ ...question, title_en: "Question" }, "en")).toBe("Question");
    expect(questionText(question, "en")).toBe("سؤال");
    expect(optionText({ id: "a", text_ar: null, text_en: "First" }, "ar")).toBe("First");
  });

  it("حروف ترقيم الاختيارات بالعربية والإنجليزية", () => {
    expect([0, 1, 2, 3, 4].map((index) => optionMark(index, "ar")).join(" ")).toBe("أ ب ج د هـ");
    expect([0, 1, 2, 3, 4].map((index) => optionMark(index, "en")).join("")).toBe("ABCDE");
    expect(optionMark(40, "en")).toBe("41");
  });
});

describe("إجابات المتقدم وحفظها (US-R4 وUS-R6)", () => {
  const options = [
    { id: "a", text_ar: "الأول", text_en: "First" },
    { id: "b", text_ar: "الثاني", text_en: "Second" },
  ];
  const choice: AttemptQuestion = { id: "q1", position: 1, type: "multiple_choice", title_ar: "س", title_en: "q", options, max_answer_chars: null, points: 1 };
  const bool: AttemptQuestion = { ...choice, id: "q2", type: "true_false", options: null };
  const essay: AttemptQuestion = { ...choice, id: "q3", type: "short_essay", options: null, max_answer_chars: 500 };
  const saved = (answer: string | boolean | null) => ({ question_id: "x", answer, saved_at: "2026-12-11T10:00:05.000Z" });

  it("إجابة الخادم تُقرأ كما اختارها المتقدم: معرّف الخيار رقم خياره، والصواب/الخطأ قيمتهما، والمقال نصه", () => {
    expect(entryOfSaved(choice, saved("b"))).toEqual({ payload: { answer: 2 }, status: "saved", savedAt: "2026-12-11T10:00:05.000Z", confirmedAt: 0, tries: 0, fatal: false });
    expect(entryOfSaved(bool, saved(true))?.payload).toEqual({ answer: true });
    expect(entryOfSaved(essay, saved("نص"))?.payload).toEqual({ answer_text: "نص" });
    // ما لا يطابق نوع السؤال، ولا خيار لم يعد في السؤال، ولا إجابة محذوفة: لا إجابة تُستكمل
    expect(entryOfSaved(choice, saved(true))).toBeNull();
    expect(entryOfSaved(choice, saved("z"))).toBeNull();
    expect(entryOfSaved(choice, saved(null))).toBeNull();
    expect(entryOfSaved(bool, saved("a"))).toBeNull();
    expect(entryOfSaved(essay, saved(""))).toBeNull();
    expect(entryOfSaved(choice, undefined)).toBeNull();
  });

  it("المحفوظة قابلة للإرسال كما هي، والمقال الفارغ ليس إجابة، والمتبقي من حد المحارف لا يقل عن صفر", () => {
    const entry = entryOfSaved(essay, saved("نص"))!;
    expect(saveBodyOf(entry)).toEqual({ answer_text: "نص" });
    expect(saveBodyOf(entryOfSaved(bool, saved(false))!)).toEqual({ answer: false });
    // ما يُرسل جسم الحفظ وحده: لا حالة ولا أوقات معه
    expect(Object.keys(saveBodyOf(entry))).toEqual(["answer_text"]);
    expect(isAnswered(essay, entry)).toBe(true);
    expect(isAnswered(essay, { ...entry, payload: { answer_text: "   " } })).toBe(false);
    expect(isAnswered(essay, undefined)).toBe(false);
    expect(isAnswered(choice, entryOfSaved(choice, saved("a")) ?? undefined)).toBe(true);
    expect(essayTextOf(entry)).toBe("نص");
    expect(essayTextOf(entryOfSaved(choice, saved("a")) ?? undefined)).toBe("");
    expect(essayTextOf(undefined)).toBe("");
    expect(charsLeft(500, "abcd")).toBe(496);
    expect(charsLeft(3, "abcdefgh")).toBe(0);
  });
});
