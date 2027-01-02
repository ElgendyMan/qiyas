/** منطق نموذج السؤال الخاص (US-C4): من حالة النموذج إلى الشكل المُرسل، وتحقق قبل الحفظ بالدالة المشتركة نفسها التي يستخدمها الخادم. */

import type { CodeLanguage, FieldIssue, QuestionOption, QuestionSectionName, QuestionShape, QuestionSnapshot, QuestionType, QuestionView, SpecialityName } from "@qiyas/contracts";
import { CHOICE_TYPES, MAX_DIFFICULTY, MAX_OPTIONS, MIN_OPTIONS, missingField, normalizeQuestion, snapshotOf, validateQuestionShape } from "@qiyas/core/questions";

export interface OptionDraft {
  id: string;
  text_ar: string;
  text_en: string;
}

export interface QuestionDraft {
  speciality: SpecialityName;
  section: QuestionSectionName;
  type: QuestionType;
  /** رقم 1–3، أو نص فارغ إن لم يُختر بعد. */
  difficulty: number | "";
  title_ar: string;
  title_en: string;
  options: OptionDraft[];
  /** معرّف الاختيار الصحيح (اختيار/سيناريو)، أو true/false (صح/خطأ)، أو null. */
  correct: string | boolean | null;
  /** سؤال الكود (خطة التنفيذ 3.7): لغة المحرر والإجابة النموذجية للمراجع. */
  language?: CodeLanguage | null;
  model_answer?: string;
}

const LETTERS = ["a", "b", "c", "d", "e", "f", "g", "h"];
const clean = (value: string): string | null => value.trim() || null;

/** معرّف اختيار جديد: أول حرف حر (a…h)، وإلا معرّف رقمي — بما يطابق نمط معرّفات الاختيارات في الخادم. */
export function emptyOption(existing: OptionDraft[]): OptionDraft {
  const used = new Set(existing.map((option) => option.id));
  const letter = LETTERS.find((candidate) => !used.has(candidate)) ?? `opt${existing.length + 1}`;
  return { id: letter, text_ar: "", text_en: "" };
}

/** سؤال جديد: اختيار من متعدد بخيارين فارغين — نسخة جديدة كل مرة. */
export function newDraft(): QuestionDraft {
  return {
    speciality: "frontend",
    section: "technical",
    type: "multiple_choice",
    difficulty: 2,
    title_ar: "",
    title_en: "",
    options: [emptyOption([]), emptyOption([{ id: "a", text_ar: "", text_en: "" }])],
    correct: null,
  };
}

/** شكل السؤال كما يُرسل إلى الخادم: الفراغ null، والاختيارات والإجابة null لغير الأنواع الموضوعية. */
export function toPayload(draft: QuestionDraft): QuestionShape {
  const choice = CHOICE_TYPES.includes(draft.type);
  return {
    speciality: draft.speciality,
    section: draft.section,
    type: draft.type,
    difficulty: Number(draft.difficulty),
    title_ar: clean(draft.title_ar),
    title_en: clean(draft.title_en),
    options: choice ? draft.options.map((option) => ({ id: option.id, text_ar: clean(option.text_ar), text_en: clean(option.text_en) })) : null,
    correct_answer: choice ? (typeof draft.correct === "string" ? draft.correct : null) : draft.type === "true_false" ? (typeof draft.correct === "boolean" ? draft.correct : null) : null,
    ...(draft.type === "code" ? { language: draft.language ?? null, model_answer: clean(draft.model_answer ?? "") } : {}),
  };
}

/** أخطاء النموذج بقواعد الخادم نفسها: تظهر عند الحقول قبل إرسال أي شيء. */
export function draftIssues(draft: QuestionDraft): FieldIssue[] {
  return validateQuestionShape({ ...toPayload(draft) });
}

/** تغيير النوع: الاختيارات تبقى بين اختيار وسيناريو وتسقط لما عداهما، والإجابة تبقى فقط إن كان خيارها الأصلي باقيًا. */
export function withType(draft: QuestionDraft, type: QuestionType): QuestionDraft {
  if (type === draft.type) return draft;
  if (!CHOICE_TYPES.includes(type)) return { ...draft, type, options: [], correct: null };
  const options = [...draft.options];
  while (options.length < MIN_OPTIONS) options.push(emptyOption(options));
  // الخيار المضاف حديثًا قد يأخذ معرّف خيار محذوف (b): فلا يرث كونه الإجابة الصحيحة
  const keepsCorrect = typeof draft.correct === "string" && draft.options.some((option) => option.id === draft.correct);
  return { ...draft, type, options, correct: keepsCorrect ? draft.correct : null };
}

/** حالة النموذج من سؤال محفوظ. */
export function fromQuestion(view: QuestionView): QuestionDraft {
  return {
    speciality: view.speciality,
    section: view.section,
    type: view.type,
    difficulty: view.difficulty,
    title_ar: view.title_ar ?? "",
    title_en: view.title_en ?? "",
    options: view.options?.map((option) => ({ id: option.id, text_ar: option.text_ar ?? "", text_en: option.text_en ?? "" })) ?? [],
    correct: view.correct_answer ?? null,
    language: view.language ?? null,
    model_answer: view.model_answer ?? "",
  };
}

/** لقطة لمعاينة المتقدم من النموذج كما هو — بلا اشتراط اكتمال الإجابة الصحيحة (المتقدم لا يراها). */
export function previewSnapshot(draft: QuestionDraft): QuestionSnapshot {
  const payload = toPayload(draft);
  return snapshotOf(
    normalizeQuestion({
      ...payload,
      difficulty: payload.difficulty >= 1 && payload.difficulty <= MAX_DIFFICULTY ? payload.difficulty : 1,
      options: (payload.options as QuestionOption[] | null) ?? [],
    }),
  );
}

/** وسم «ينقص حقل»: اللغة التي لم يكتب بها السؤال، أو null إن كتب باللغتين أو لم يُكتب بعد. */
export function missingTitle(draft: QuestionDraft): "title_ar" | "title_en" | null {
  const title_ar = clean(draft.title_ar);
  const title_en = clean(draft.title_en);
  if (!title_ar && !title_en) return null;
  return missingField({ title_ar, title_en });
}

export { MAX_OPTIONS, MIN_OPTIONS };
