/** تصحيح المحاولة الموضوعي (القاعدة 6): الاختيار والصواب/الخطأ تُصحح فورًا، والمقال ينتظر مراجعة بشرية. */
import type { QuestionOption, QuestionType } from "@qiyas/contracts";

export interface GradeQuestion {
  id: string;
  type: QuestionType;
  options: QuestionOption[] | null;
  correct_answer: string | boolean | null;
  points: number;
}

export interface GradeOutcome {
  /** null للمقال: صحته يحكمها المراجع */
  is_correct: boolean | null;
  points_earned: number;
  needs_manual_review: boolean;
}

export interface GradeResult {
  /** نتيجة كل سؤال أُجيب عنه — بمعرّف سؤال الاختبار. */
  answers: Record<string, GradeOutcome>;
  /** مجموع نقاط أسئلة المحاولة. */
  total: number;
  objective_earned: number;
  /** عدد الإجابات المقالية المنتظرة للمراجعة. */
  pending_essays: number;
  /** null ما دام مقالي ينتظر مراجعة — الدرجة مبدئية لا نهائية (القاعدة 6). */
  score_pct: number | null;
  /** المكتسب من الموضوعي من أصل درجة الاختبار كلها. */
  auto_score_pct: number;
}

const CHOICE_TYPES: readonly string[] = ["multiple_choice", "work_scenario"];

/** هل إجابة سؤال موضوعي صحيحة؟ الاختيار معرّف الخيار (نص)، والصواب/الخطأ قيمة منطقية. */
export function isCorrectAnswer(question: Pick<GradeQuestion, "type" | "correct_answer">, answer: unknown): boolean {
  if (question.type === "true_false") return typeof answer === "boolean" && answer === question.correct_answer;
  if (CHOICE_TYPES.includes(question.type)) return typeof answer === "string" && typeof question.correct_answer === "string" && answer === question.correct_answer;
  return false;
}

/** درجتان عشريتان — كعمود final_score_pct. */
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * يحسب نتيجة المحاولة من إجاباتها المحفوظة (بلا إجابة = صفر من نقاطها).
 * الدورة النهائية = 100 × المكتسب ÷ مجموع النقاط، ولا تُحسم إن كان مقالي ينتظر المراجعة.
 */
export function gradeAttempt(questions: GradeQuestion[], answers: Map<string, unknown> | Record<string, unknown>): GradeResult {
  const answerOf = (id: string): unknown => (answers instanceof Map ? answers.get(id) : (answers as Record<string, unknown>)[id]);
  const total = questions.reduce((sum, question) => sum + question.points, 0);
  const outcomes: Record<string, GradeOutcome> = {};
  let objectiveEarned = 0;
  let pending = 0;
  for (const question of questions) {
    const answer = answerOf(question.id);
    if (answer === undefined || answer === null || answer === "") continue;
    if (question.type === "short_essay") {
      outcomes[question.id] = { is_correct: null, points_earned: 0, needs_manual_review: true };
      pending += 1;
      continue;
    }
    const correct = isCorrectAnswer(question, answer);
    outcomes[question.id] = { is_correct: correct, points_earned: correct ? question.points : 0, needs_manual_review: false };
    if (correct) objectiveEarned += question.points;
  }
  const pct = (earned: number) => (total > 0 ? round2((earned / total) * 100) : 0);
  return {
    answers: outcomes,
    total,
    objective_earned: objectiveEarned,
    pending_essays: pending,
    score_pct: pending > 0 || questions.length === 0 ? null : pct(objectiveEarned),
    auto_score_pct: pct(objectiveEarned),
  };
}
