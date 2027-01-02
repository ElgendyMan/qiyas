import type { FieldIssue, QuestionShape } from "@qiyas/contracts";
import { describe, expect, it } from "vitest";
import {
  CHOICE_TYPES,
  ESSAY_MAX_ANSWER_CHARS,
  MAX_DIFFICULTY,
  MAX_OPTIONS,
  MIN_OPTIONS,
  missingField,
  normalizeQuestion,
  OPTION_ID_PATTERN,
  questionView,
  sectionCounts,
  snapshotOf,
  TITLE_MAX_CHARS,
  validateQuestionShape,
} from "./questions.js";

/** سؤال اختيار من متعدد صحيح؛ الكائن الممرَّر يعدّل أي حقل (يُوضع آخرًا). */
function choice(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    speciality: "frontend",
    section: "technical",
    type: "multiple_choice",
    difficulty: 2,
    title_ar: "ما عناصر HTML الدلالية؟",
    title_en: "What are semantic HTML elements?",
    options: [
      { id: "a", text_ar: "عناصر تصف معناها", text_en: "Elements that describe their meaning" },
      { id: "b", text_ar: "عناصر شكلية فقط", text_en: "Presentational elements only" },
    ],
    correct_answer: "a",
    ...overrides,
  };
}

const fields = (issues: FieldIssue[]) => issues.map((item) => item.field);
const issueAt = (issues: FieldIssue[], field: string) => issues.find((item) => item.field === field);

/** كل رسالة خطأ حقل يجب أن تكون بلغتين؛ رسالة بلا نص لا تُعرض في الواجهة. */
function expectBilingual(issues: FieldIssue[]): void {
  for (const item of issues) {
    expect(item.message_ar.trim().length).toBeGreaterThan(0);
    expect(item.message_en.trim().length).toBeGreaterThan(0);
  }
}

describe("التحقق من شكل السؤال (US-C4)", () => {
  it("الأنواع الأربعة بصياغتها الصحيحة تُقبل بلا أخطاء", () => {
    const essay = { speciality: "sales", section: "behavioral", type: "short_essay", difficulty: 1, title_ar: "صف موقفًا...", title_en: "Describe...", options: null, correct_answer: null };
    const boolean = { ...essay, speciality: "support" as const, section: "logical" as const, type: "true_false" as const, correct_answer: true };
    const scenario = choice({ speciality: "sales", section: "behavioral", type: "work_scenario" });
    for (const input of [choice(), scenario, boolean, essay]) {
      expect(validateQuestionShape(input)).toEqual([]);
    }
    expect(CHOICE_TYPES).toEqual(["multiple_choice", "work_scenario"]);
  });

  it("الصياغة بلغة واحدة مسموحة (وسم «ينقص حقل» لاحقًا)، واللغتان معًا فارغتان مرفوضتان", () => {
    expect(validateQuestionShape(choice({ title_en: null }))).toEqual([]);
    expect(fields(validateQuestionShape(choice({ title_ar: "   ", title_en: "" })))).toEqual(["title_ar", "title_en"]);
  });

  it("اختيار من متعدد: من 2 إلى 5 خيارات", () => {
    for (const count of [0, 1, 6]) {
      const options = Array.from({ length: count }, (_value, index) => ({ id: `o${index}`, text_ar: `اختيار ${index}`, text_en: `Option ${index}` }));
      expect(fields(validateQuestionShape(choice({ options, correct_answer: "o0" })))).toContain("options");
    }
    expect(MIN_OPTIONS).toBe(2);
    expect(MAX_OPTIONS).toBe(5);
    const five = Array.from({ length: 5 }, (_value, index) => ({ id: `o${index}`, text_ar: `اختيار ${index}`, text_en: `Option ${index}` }));
    expect(validateQuestionShape(choice({ options: five, correct_answer: "o4" }))).toEqual([]);
  });

  it("الإجابة الصحيحة إلزامية ومن الاختيارات", () => {
    expect(issueAt(validateQuestionShape(choice({ correct_answer: undefined })), "correct_answer")).toBeTruthy();
    expect(issueAt(validateQuestionShape(choice({ correct_answer: "z" })), "correct_answer")?.message_en).toMatch(/exactly one option/i);
    expect(issueAt(validateQuestionShape(choice({ correct_answer: true })), "correct_answer")).toBeTruthy();
  });

  it("معرّفات الاختيارات فريدة وصيغتها معيارية", () => {
    const duplicate = [
      { id: "a", text_ar: "أول", text_en: "first" },
      { id: "a", text_ar: "ثانٍ", text_en: "second" },
    ];
    expect(issueAt(validateQuestionShape(choice({ options: duplicate })), "options.1.id")?.message_en).toMatch(/duplicate/i);
    // حرف كبير خارج النمط: يُبلَّغ عنه في موضع الاختيار
    expect(fields(validateQuestionShape(choice({ options: [{ id: "A", text_ar: "حرف كبير", text_en: "capital" }, { id: "b", text_ar: "ثانٍ", text_en: "second" }], correct_answer: "b" })))).toEqual(["options.0.id"]);
    expect(OPTION_ID_PATTERN.test("a")).toBe(true);
    expect(OPTION_ID_PATTERN.test("a-b_2")).toBe(true);
    expect(OPTION_ID_PATTERN.test("a".repeat(13))).toBe(false);
  });

  it("نص الاختيار بلغة واحدة على الأقل", () => {
    const options = [
      { id: "a", text_ar: "أول", text_en: "first" },
      { id: "b", text_ar: "", text_en: " " },
    ];
    expect(fields(validateQuestionShape(choice({ options })))).toEqual(["options.1.text_ar"]);
  });

  it("صح/خطأ: إجابة منطقية واحدة", () => {
    const base = { speciality: "support", section: "logical", type: "true_false", difficulty: 3, title_ar: "…", title_en: "…" };
    expect(validateQuestionShape({ ...base, correct_answer: false })).toEqual([]);
    expect(fields(validateQuestionShape({ ...base, correct_answer: "true" }))).toEqual(["correct_answer"]);
    expect(fields(validateQuestionShape({ ...base }))).toEqual(["correct_answer"]);
  });

  it("مقالي قصير: بلا إجابة صحيحة ولا اختيارات، وحد الإجابة 500 حرف", () => {
    const essay = { speciality: "sales", section: "language", type: "short_essay", difficulty: 1, title_ar: "اكتب...", title_en: "Write...", correct_answer: null };
    expect(validateQuestionShape(essay)).toEqual([]);
    expect(ESSAY_MAX_ANSWER_CHARS).toBe(500);
    expect(snapshotOf(normalizeQuestion(essay)).max_answer_chars).toBe(500);
  });

  it("الصعوبة رقم صحيح من 1 إلى 3، والتخصص والقسم والنوع من القوائم", () => {
    for (const difficulty of [0, 4, 2.5, "2", null]) {
      expect(issueAt(validateQuestionShape(choice({ difficulty })), "difficulty")?.message_en).toMatch(/from 1 to 3/i);
    }
    expect(MAX_DIFFICULTY).toBe(3);
    expect(fields(validateQuestionShape(choice({ speciality: "design" })))).toEqual(["speciality"]);
    expect(fields(validateQuestionShape(choice({ section: "math" })))).toEqual(["section"]);
    expect(fields(validateQuestionShape(choice({ type: "fill_blank" })))).toEqual(["type"]);
  });

  it("النصوص الطويلة تتخطى الحد المسموح", () => {
    expect(fields(validateQuestionShape(choice({ title_ar: "أ".repeat(TITLE_MAX_CHARS + 1) })))).toEqual(["title_ar"]);
    expect(validateQuestionShape(choice({ title_ar: "أ".repeat(TITLE_MAX_CHARS) }))).toEqual([]);
    expect(TITLE_MAX_CHARS).toBe(2000);
  });

  it("كل رسالة خطأ بلغتين", () => {
    const issues = validateQuestionShape(choice({ difficulty: 9, options: [{ id: "A", text_ar: "", text_en: "" }], correct_answer: "x", title_ar: "", title_en: "" }));
    expect(issues.length).toBeGreaterThan(0);
    expectBilingual(issues);
  });
});

describe("تطبيع السؤال وبناء لقطته (القاعدة 5)", () => {
  it("normalizeQuestion يقص النص ويسقط الاختيارات لغير الأنواع الموضوعية", () => {
    const mc = normalizeQuestion(choice({ title_ar: "  عنوان  ", title_en: null })) as QuestionShape;
    expect(mc.title_ar).toBe("عنوان");
    expect(mc.title_en).toBeNull();
    expect(mc.options?.map((o) => o.id)).toEqual(["a", "b"]);
    expect(mc.correct_answer).toBe("a");
    const tf = normalizeQuestion({ speciality: "support", section: "logical", type: "true_false", difficulty: 3, title_ar: "…", title_en: "…", options: null, correct_answer: true });
    expect(tf.correct_answer).toBe(true);
    const essay = normalizeQuestion({ speciality: "sales", section: "language", type: "short_essay", difficulty: 1, title_ar: "…", title_en: null, options: null, correct_answer: null });
    expect(essay.options).toBeNull();
    expect(essay.correct_answer).toBeNull();
  });

  it("snapshotOf نسخة كاملة بحد الإجابة (500 للمقالي فقط)", () => {
    const mc = snapshotOf(normalizeQuestion(choice()) as QuestionShape);
    expect(mc).toEqual({
      type: "multiple_choice",
      speciality: "frontend",
      section: "technical",
      title_ar: "ما عناصر HTML الدلالية؟",
      title_en: "What are semantic HTML elements?",
      options: [
        { id: "a", text_ar: "عناصر تصف معناها", text_en: "Elements that describe their meaning" },
        { id: "b", text_ar: "عناصر شكلية فقط", text_en: "Presentational elements only" },
      ],
      correct_answer: "a",
      difficulty: 2,
      max_answer_chars: null,
      topic: null,
      rationale: null,
      model_answer: null,
      rubric: null,
      language: null,
    });
    const essay = snapshotOf(normalizeQuestion({ speciality: "sales", section: "language", type: "short_essay", difficulty: 1, title_ar: "…", title_en: "…", options: null, correct_answer: null }));
    expect(essay.max_answer_chars).toBe(500);
  });

  it("حقل ناقص واحد على الأكثر، و«مستخدم» تُعرض حيث توفر قيمتها", () => {
    expect(missingField({ title_ar: "أ", title_en: "ب" })).toBe(null);
    expect(missingField({ title_ar: "أ", title_en: null })).toBe("title_en");
    expect(missingField({ title_ar: null, title_en: "b" })).toBe("title_ar");
    expect(questionView({ id: "11111111-1111-5111-8111-111111111111", ...choice() }, "bank")).not.toHaveProperty("is_used_in_published");
    const used = questionView({ id: "11111111-1111-5111-8111-111111111111", is_used_in_published: true, ...choice() }, "company");
    expect(used.is_used_in_published).toBe(true);
    expect(used.source).toBe("company");
    expect(used.missing_field).toBeNull();
    const partial = questionView({ id: "11111111-1111-5111-8111-111111111111", ...choice({ title_en: null }) }, "company");
    expect(partial.missing_field).toBe("title_en");
  });

  it("sectionCounts بترتيب الأقسام ومع الصفر", () => {
    expect(sectionCounts(["technical", "logical", "technical"])).toEqual([
      { section: "logical", count: 1 },
      { section: "language", count: 0 },
      { section: "technical", count: 2 },
      { section: "behavioral", count: 0 },
    ]);
  });
});
