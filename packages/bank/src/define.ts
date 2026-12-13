/**
 * أدوات تعريف بذور البنك: صفوف مختصرة تتحول إلى أسئلة كاملة بمعرفات ثابتة (UUIDv5 من المفتاح).
 * أي صف لا يطابق شكل نوعه يرمي خطأً وقت التحميل، فلا يصل سؤال فاسد إلى القاعدة أبدًا.
 */

import type { QuestionOption, QuestionSectionName, QuestionShape, SpecialityName } from "@qiyas/contracts";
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

function toQuestion(speciality: SpecialityName, key: string, shape: QuestionShape): BankQuestion {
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
    toQuestion(speciality, key, {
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
    toQuestion(speciality, key, {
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
    toQuestion(speciality, key, {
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
