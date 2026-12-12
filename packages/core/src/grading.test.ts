import { describe, expect, it } from "vitest";
import { gradeAttempt, isCorrectAnswer, type GradeQuestion } from "./grading.js";

const option = (id: string) => ({ id, text_ar: null, text_en: null });
/** سؤال اختيار من خيارين؛ correct معرّف الخيار الصحيح. */
const choice = (id: string, correct: string, points = 1, type: "multiple_choice" | "work_scenario" = "multiple_choice"): GradeQuestion => ({
  id,
  type,
  options: [option("a"), option("b")],
  correct_answer: correct,
  points,
});
const essay = (id: string, points: number): GradeQuestion => ({ id, type: "short_essay", options: null, correct_answer: null, points });
const bool = (id: string, correct: boolean, points = 1): GradeQuestion => ({ id, type: "true_false", options: null, correct_answer: correct, points });

describe("isCorrectAnswer", () => {
  it("الاختيار بمعرّف الخيار، والصواب/الخطأ بقيمة منطقية، وما لا يطابق فخطأ", () => {
    expect(isCorrectAnswer(choice("q", "b"), "b")).toBe(true);
    expect(isCorrectAnswer(choice("q", "b"), "a")).toBe(false);
    // رقم الخيار أو قيمة منطقية في سؤال اختيار ليست إجابة صحيحة أبدًا
    expect(isCorrectAnswer(choice("q", "b"), 2)).toBe(false);
    expect(isCorrectAnswer(choice("q", "b"), true)).toBe(false);
    expect(isCorrectAnswer(bool("q", true), true)).toBe(true);
    expect(isCorrectAnswer(bool("q", true), false)).toBe(false);
    expect(isCorrectAnswer(bool("q", false), "a")).toBe(false);
  });

  it("سيناريو عملي سؤال اختيار، والمقال لا يُصحح آليًا", () => {
    expect(isCorrectAnswer(choice("q", "a", 1, "work_scenario"), "a")).toBe(true);
    expect(isCorrectAnswer(essay("q", 5), "نص الإجابة")).toBe(false);
  });
});

describe("gradeAttempt", () => {
  it("كل الإجابات صحيحة: مئة من مئة، وكل سؤال بنقاطه", () => {
    const result = gradeAttempt([choice("q1", "a", 1), choice("q2", "b", 2), bool("q3", false, 1)], new Map<string, unknown>([["q1", "a"], ["q2", "b"], ["q3", false]]));
    expect(result).toMatchObject({ total: 4, objective_earned: 4, pending_essays: 0, score_pct: 100, auto_score_pct: 100 });
    expect(result.answers).toEqual({
      q1: { is_correct: true, points_earned: 1, needs_manual_review: false },
      q2: { is_correct: true, points_earned: 2, needs_manual_review: false },
      q3: { is_correct: true, points_earned: 1, needs_manual_review: false },
    });
  });

  it("بلا إجابة وبإجابة خاطئة: صفر من نقاط السؤال، والدرجة بنسب النقاط لا بعدد الأسئلة — بدرجتين عشريتين", () => {
    // صحيح: 1 و3 نقاط (4 من 10)؛ الخاطئ والترك يأخذان صفرًا — سؤالان صحيحان من أربعة لا 50%
    const result = gradeAttempt([choice("q1", "a", 1), choice("q2", "b", 2), choice("q3", "a", 3), choice("q4", "a", 4)], new Map([["q1", "a"], ["q2", "a"], ["q3", "a"]]));
    expect(result).toMatchObject({ total: 10, objective_earned: 4, pending_essays: 0, score_pct: 40, auto_score_pct: 40 });
    expect(result.answers.q2).toEqual({ is_correct: false, points_earned: 0, needs_manual_review: false });
    // السؤال الترك لا يدخل النتائج أصلًا
    expect(result.answers.q4).toBeUndefined();
    // ما من أسئلة فلا درجة
    expect(gradeAttempt([], new Map()).score_pct).toBeNull();
  });

  it("مع مقالي مُجاب: الدرجة النهائية معلّقة، والمكتسب من الموضوعي من أصل الدرجة كلها هو المبدئي (القاعدة 6)", () => {
    const result = gradeAttempt([choice("q1", "a", 1), essay("q2", 5)], new Map([["q1", "a"], ["q2", "خطة الإجابة"]]));
    expect(result).toMatchObject({ total: 6, objective_earned: 1, pending_essays: 1, score_pct: null, auto_score_pct: 16.67 });
    // المقال: منتظر مراجعة، بلا حكم ولا نقاط إلى حينها
    expect(result.answers.q2).toEqual({ is_correct: null, points_earned: 0, needs_manual_review: true });
  });

  it("مقال تُرك بلا إجابة لا ينتظر مراجعة: الدرجة نهائية ونقاطه محسوبة في المقام", () => {
    const result = gradeAttempt([choice("q1", "a", 1), choice("q2", "b", 1), essay("q3", 5)], new Map([["q1", "a"], ["q2", "b"]]));
    expect(result).toMatchObject({ total: 7, objective_earned: 2, pending_essays: 0, score_pct: 28.57, auto_score_pct: 28.57 });
    expect(result.answers.q3).toBeUndefined();
  });
});
