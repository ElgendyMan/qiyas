/**
 * أدوات تعريف بذور البنك: صفوف مختصرة تتحول إلى أسئلة كاملة بمعرفات ثابتة (UUIDv5 من المفتاح).
 * أي صف لا يطابق شكل نوعه يرمي خطأً وقت التحميل، فلا يصل سؤال فاسد إلى القاعدة أبدًا.
 */

import type { QuestionOption, QuestionRationale, QuestionSectionName, QuestionShape, SpecialityName } from "@qiyas/contracts";
import { bankQuestionId, validateQuestionShape } from "@qiyas/core";

export interface BankQuestion {
  id: string;
  /** speciality:key — المفتاح الذي تشير إليه القوالب. */
  key: string;
  shape: QuestionShape;
}

/** [نص عربي, نص إنجليزي] */
type Pair = readonly [string, string];
type CorrectOption = "a" | "b" | "c" | "d" | "e";
type ChoiceRow = readonly [key: string, difficulty: number, title_ar: string, title_en: string, options: readonly Pair[], correct: CorrectOption];
type BoolRow = readonly [key: string, difficulty: number, title_ar: string, title_en: string, answer: boolean];
type EssayRow = readonly [key: string, difficulty: number, title_ar: string, title_en: string];

const OPTION_IDS = ["a", "b", "c", "d", "e"] as const;

/** يبني سؤال بنك من شكله بعد التحقق — تُستخدمه أدوات التعريف ومولّد الحزم. */
export function buildQuestion(speciality: SpecialityName, key: string, shape: QuestionShape): BankQuestion {
  const issues = validateQuestionShape({ ...shape });
  if (issues.length > 0) {
    throw new Error(`سؤال بنك غير صالح (${speciality}:${key}): ${issues.map((item) => item.field).join(", ")}`);
  }
  return { id: bankQuestionId(`${speciality}:${key}`), key: `${speciality}:${key}`, shape };
}

function optionsOf(pairs: readonly Pair[]): QuestionOption[] {
  return pairs.map((pair, index) => ({ id: OPTION_IDS[index], text_ar: pair[0], text_en: pair[1] }));
}

/** اختيار من متعدد أو سيناريو عمل: 2–5 اختيارات وإجابة صحيحة واحدة بمعرّفها. */
export function choice(
  speciality: SpecialityName,
  section: QuestionSectionName,
  type: "multiple_choice" | "work_scenario",
  rows: ChoiceRow[],
): BankQuestion[] {
  return rows.map(([key, difficulty, title_ar, title_en, options, correct]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type,
      title_ar,
      title_en,
      difficulty,
      options: optionsOf(options),
      correct_answer: correct,
    }),
  );
}

/** صواب/خطأ: بلا اختيارات، والإجابة قيمة منطقية. */
export function trueFalse(speciality: SpecialityName, section: QuestionSectionName, rows: BoolRow[]): BankQuestion[] {
  return rows.map(([key, difficulty, title_ar, title_en, answer]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type: "true_false",
      title_ar,
      title_en,
      difficulty,
      options: null,
      correct_answer: answer,
    }),
  );
}

/** مقال قصير: بلا إجابة صحيحة؛ الدرجة تُمنح بالتصحيح اليدوي (الحد 500 حرف). */
export function essay(speciality: SpecialityName, section: QuestionSectionName, rows: EssayRow[]): BankQuestion[] {
  return rows.map(([key, difficulty, title_ar, title_en]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type: "short_essay",
      title_ar,
      title_en,
      difficulty,
      options: null,
      correct_answer: null,
    }),
  );
}

/** (المرحلة 0 من خطة التنفيذ — 7.1 و8.2) صفوف الحزم الجديدة: وسم موضوع، وشرح كل اختيار باللغتين،
 *  وللمقال إجابة نموذجية ومعايير تصحيح. الشكل المخزَّن rationale = {right_ar, right_en, wrong_ar:{id}, wrong_en:{id}}. */
export type Rubric = readonly { readonly key: string; readonly label_ar: string; readonly label_en: string; readonly max_points: number }[];
/** [مفتاح، صعوبة، موضوع، عنوان ع، عنوان إن، 4 اختيارات (ع/إن)، الصحيح، شرح الاختيارات الأربعة (ع/إن) بالترتيب] */
export type RichRow = readonly [string, number, string, string, string, readonly Pair[], CorrectOption, readonly Pair[]];
/** [مفتاح، صعوبة، موضوع، عنوان ع، عنوان إن، الإجابة، شرح لماذا هذه الإجابة صحيحة (ع/إن)] */
export type RichBoolRow = readonly [string, number, string, string, string, boolean, Pair];
/** [مفتاح، صعوبة، موضوع، عنوان ع، عنوان إن، الإجابة النموذجية (ع/إن)، المعايير] */
export type RichEssayRow = readonly [string, number, string, string, string, Pair, Rubric];

const rationaleOf = (options: readonly Pair[], correct: CorrectOption, why: readonly Pair[]): QuestionRationale => {
  const at = options.findIndex((_, index) => OPTION_IDS[index] === correct);
  if (at < 0 || why.length !== options.length) throw new Error("شرح الاختيارات لا يطابق عددها");
  const wrong_ar: Record<string, string> = {};
  const wrong_en: Record<string, string> = {};
  options.forEach((_, index) => {
    if (index === at) return;
    wrong_ar[OPTION_IDS[index]] = why[index][0];
    wrong_en[OPTION_IDS[index]] = why[index][1];
  });
  return { right_ar: why[at][0], right_en: why[at][1], wrong_ar, wrong_en };
};

/** اختيار من متعدد أو سيناريو بشرح كل اختيار (الحزم الجديدة). */
export function richChoice(speciality: SpecialityName, section: QuestionSectionName, type: "multiple_choice" | "work_scenario", rows: RichRow[]): BankQuestion[] {
  return rows.map(([key, difficulty, topic, title_ar, title_en, options, correct, why]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type,
      title_ar,
      title_en,
      difficulty,
      options: optionsOf(options),
      correct_answer: correct,
      topic,
      rationale: rationaleOf(options, correct, why),
    }),
  );
}

/** صواب/خطأ بشرح الإجابة الصحيحة (الحزم الجديدة). */
export function richTrueFalse(speciality: SpecialityName, section: QuestionSectionName, rows: RichBoolRow[]): BankQuestion[] {
  return rows.map(([key, difficulty, topic, title_ar, title_en, answer, why]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type: "true_false",
      title_ar,
      title_en,
      difficulty,
      options: null,
      correct_answer: answer,
      topic,
      rationale: { right_ar: why[0], right_en: why[1], wrong_ar: {}, wrong_en: {} },
    }),
  );
}

/** مقال قصير بإجابة نموذجية (ع/إن) ومعايير تصحيح إلزامية (الحزم الجديدة). */
export function richEssay(speciality: SpecialityName, section: QuestionSectionName, rows: RichEssayRow[]): BankQuestion[] {
  return rows.map(([key, difficulty, topic, title_ar, title_en, model, rubric]) =>
    buildQuestion(speciality, key, {
      speciality,
      section,
      type: "short_essay",
      title_ar,
      title_en,
      difficulty,
      options: null,
      correct_answer: null,
      topic,
      model_answer: `${model[0]}\n\n${model[1]}`,
      rubric: rubric.map((item) => ({ ...item })),
    }),
  );
}
