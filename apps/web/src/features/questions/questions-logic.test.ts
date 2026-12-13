import { describe, expect, it } from "vitest";
import { snapshotOfShape } from "../../testing/fixtures.js";
import { draftIssues, emptyOption, fromQuestion, missingTitle, newDraft, previewSnapshot, type QuestionDraft, toPayload, withType } from "./question-form-logic.js";
import { EMPTY_FILTERS, filtersFromUrl, filterValue, listQuery, listUrl, pageFromUrl } from "./questions-logic.js";

const fields = (issues: { field: string }[]) => issues.map((issue) => issue.field);

describe("فلاتر قائمة الأسئلة", () => {
  it("القيمة خارج التعدادات تسقط، والبحث يُقص عند 200 حرف", () => {
    expect(filterValue("speciality", "frontend")).toBe("frontend");
    expect(filterValue("speciality", "back")).toBe("");
    expect(filterValue("section", "logical")).toBe("logical");
    expect(filterValue("type", "short_essay")).toBe("short_essay");
    expect(filterValue("difficulty", 2)).toBe("");
    expect(filterValue("difficulty", "3")).toBe("3");
    expect(filterValue("lang", "both")).toBe("both");
    expect(filterValue("q", "x".repeat(250))).toHaveLength(200);
    expect(filterValue("q", 42)).toBe("");
  });

  it("الاستعلام يسقط الفراغات ويقص البحث ويحوّل الصعوبة إلى رقم، وصفحات من 20", () => {
    expect(listQuery(EMPTY_FILTERS, 3)).toEqual({ page: 3, page_size: 20 });
    expect(listQuery({ ...EMPTY_FILTERS, speciality: "sales", difficulty: "1", q: "  نص  ", lang: "ar" }, 2)).toEqual({
      page: 2,
      page_size: 20,
      speciality: "sales",
      difficulty: 1,
      q: "نص",
      lang: "ar",
    });
  });

  it("من الرابط: ما ليس صالحًا يعود للقيمة الافتراضية", () => {
    const filters = filtersFromUrl(new URLSearchParams("type=short_essay&difficulty=7&q=بحث&page=9"));
    expect(filters).toEqual({ speciality: "", section: "", type: "short_essay", difficulty: "", lang: "", q: "بحث" });
    expect(pageFromUrl(new URLSearchParams("page=9"))).toBe(9);
    expect(pageFromUrl(new URLSearchParams("page=0"))).toBe(1);
    expect(pageFromUrl(new URLSearchParams("page=abc"))).toBe(1);
    expect(pageFromUrl(new URLSearchParams("page=999999"))).toBe(1);
  });

  it("رابط القائمة يحفظ المصدر والفلاتر ورقم الصفحة (بلا حجم الصفحة)", () => {
    const url = listUrl("company", listQuery({ ...EMPTY_FILTERS, speciality: "support", q: "عميل" }, 2));
    const params = new URL(url, "http://qiyas.test").searchParams;
    expect(params.get("source")).toBe("company");
    expect(params.get("speciality")).toBe("support");
    expect(params.get("q")).toBe("عميل");
    expect(params.get("page")).toBe("2");
    expect(params.has("page_size")).toBe(false);
  });
});

describe("نموذج السؤال الخاص", () => {
  it("سؤال جديد: اختيار من متعدد بخيارين فارغين (a وb)", () => {
    const draft = newDraft();
    expect(draft.type).toBe("multiple_choice");
    expect(draft.options.map((option) => option.id)).toEqual(["a", "b"]);
    expect(fields(draftIssues(draft))).toEqual(["title_ar", "title_en", "options.0.text_ar", "options.1.text_ar", "correct_answer"]);
    // نسخة جديدة كل مرة: تعديل واحدة لا يمس الأخرى
    expect(newDraft().options).not.toBe(draft.options);
  });

  it("الشكل المرسل: الفراغ null، واختيارات سؤال صح/خطأ ومقالي null", () => {
    const draft: QuestionDraft = { ...newDraft(), title_ar: "  سؤال  ", title_en: "   " };
    expect(toPayload(draft)).toMatchObject({ title_ar: "سؤال", title_en: null, options: [{ id: "a", text_ar: null, text_en: null }, { id: "b", text_ar: null, text_en: null }], correct_answer: null, difficulty: 2 });
    expect(toPayload({ ...draft, type: "true_false", correct: true })).toMatchObject({ options: null, correct_answer: true });
    expect(toPayload({ ...draft, type: "short_essay", options: [], correct: true })).toMatchObject({ options: null, correct_answer: null });
  });

  it("تغيير النوع يحافظ على الاختيارات بين اختيار وسيناريو ويسقطها لما عداهما", () => {
    const draft: QuestionDraft = { ...newDraft(), options: [...newDraft().options], correct: "b" };
    const scenario = withType(draft, "work_scenario");
    expect(scenario.options.map((option) => option.id)).toEqual(["a", "b"]);
    expect(scenario.correct).toBe("b");
    const essay = withType(draft, "short_essay");
    expect(essay.options).toEqual([]);
    expect(essay.correct).toBeNull();
    // من مقالي إلى اختيار: خياران جديدان بلا إجابة
    const choice = withType(essay, "multiple_choice");
    expect(choice.options.map((option) => option.id)).toEqual(["a", "b"]);
    expect(choice.correct).toBeNull();
    // الإجابة الصحيحة كانت خيارًا لا يوجد بعد التغيير فتُلغى
    expect(withType({ ...draft, options: draft.options.slice(0, 1), correct: "b" }, "work_scenario").correct).toBeNull();
  });

  it("التحقق قبل الحفظ: الإجابة الصحيحة شرط، وكذا نص خيار وواحد للعنوان", () => {
    const draft: QuestionDraft = { ...newDraft(), title_ar: "سؤال", options: newDraft().options.map((option) => ({ ...option, text_ar: "خيار" })) };
    expect(fields(draftIssues(draft))).toEqual(["correct_answer"]);
    expect(draftIssues({ ...draft, correct: "a" })).toEqual([]);
    // ناقص الإنجليزية فقط: يجتاز الحفظ ويبقى وسم «ينقص حقل»
    expect(draftIssues({ ...draft, correct: "a" })).toEqual([]);
    expect(missingTitle({ ...draft, correct: "a" })).toBe("title_en");
  });

  it("وسم «ينقص حقل»: اللغة التي لم يُكتب بها، ولا شيء باللغتين أو قبل الكتابة", () => {
    expect(missingTitle({ ...newDraft(), title_en: "Question" })).toBe("title_ar");
    expect(missingTitle({ ...newDraft(), title_ar: "س", title_en: "Q" })).toBeNull();
    expect(missingTitle(newDraft())).toBeNull();
  });

  it("معاينة المتقدم من مسودة ناقصة: الإجابة ليست شرطًا، والمقالي حدّه 500 حرف", () => {
    const preview = previewSnapshot({ ...newDraft(), title_ar: "سؤال" });
    expect(preview.title_ar).toBe("سؤال");
    expect(preview.type).toBe("multiple_choice");
    expect(preview.options).toHaveLength(2);
    const essay = previewSnapshot({ ...newDraft(), type: "short_essay", options: [], difficulty: "" });
    expect(essay.max_answer_chars).toBe(500);
    expect(essay.difficulty).toBe(1);
  });

  it("معرّف خيار جديد: أول حرف حر", () => {
    expect(emptyOption([{ id: "a", text_ar: "", text_en: "" }]).id).toBe("b");
    expect(emptyOption(["a", "b", "d"].map((id) => ({ id, text_ar: "", text_en: "" }))).id).toBe("c");
  });

  it("حالة النموذج من سؤال محفوظ ذهابًا وعودة", () => {
    const view = { ...snapshotOfShape({ title_en: null }), id: "q1", source: "company" as const, missing_field: "title_en" as const, is_used_in_published: false };
    const draft = fromQuestion(view);
    expect(draft.title_ar).toBe("سؤال تجريبي");
    expect(draft.title_en).toBe("");
    expect(draft.correct).toBe("a");
    expect(draftIssues(draft)).toEqual([]);
  });
});
