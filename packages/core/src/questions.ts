/**
 * منطق السؤال النقي المشترك بين الواجهة والخادم والاختبارات:
 * التحقق من شكل الأنواع الأربعة (US-C4)، بناء اللقطة المجمدة (القاعدة 5)، وتحويل سطر القاعدة إلى عرض.
 * لا يعتمد على node: حتى يُستورد في المتصفح مباشرة.
 */
import {
  CODE_LANGUAGES,
  type CodeLanguage,
  type FieldIssue,
  QUESTION_SECTIONS,
  QUESTION_TYPES,
  type QuestionOption,
  type QuestionRationale,
  type QuestionRubricItem,
  type QuestionSectionName,
  type QuestionShape,
  type QuestionSnapshot,
  type QuestionType,
  type QuestionView,
  SPECIALITIES,
  type SpecialityName,
} from "@qiyas/contracts";

export const TITLE_MAX_CHARS = 2000;
export const OPTION_TEXT_MAX_CHARS = 500;
export const ESSAY_MAX_ANSWER_CHARS = 500;
/** سؤال الكود نص أطول من المقال (خطة التنفيذ 3.7): 5000 حرفًا تكفي سكربتًا قصيرًا أو أمرًا مركّبًا. */
export const CODE_MAX_ANSWER_CHARS = 5000;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 5;
export const OPTION_ID_PATTERN = /^[a-z0-9_-]{1,12}$/;
export const MAX_DIFFICULTY = 3;

export const CHOICE_TYPES: QuestionType[] = ["multiple_choice", "work_scenario"];

function issue(field: string, message_ar: string, message_en: string): FieldIssue {
  return { field, message_ar, message_en };
}

function trimmed(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

function checkText(value: unknown, field: string, max: number, issues: FieldIssue[]): void {
  if (value === undefined || value === null) return;
  if (typeof value !== "string") {
    issues.push(issue(field, "القيمة يجب أن تكون نصًا.", "The value must be text."));
  } else if (value.length > max) {
    issues.push(issue(field, `تجاوز النص الحد المسموح (${max} حرفًا).`, `The text is longer than the allowed ${max} characters.`));
  }
}

/**
 * التحقق الدلالي من سؤال (بعد التحقق النوعي للمخطط). يعيد أخطاء الحقول؛ مصفوفة فارغة = صالح.
 * اختيار/سيناريو: 2–5 اختيارات ومعرّفات فريدة وإجابة صحيحة واحدة منها. صح/خطأ: إجابة منطقية. مقالي: بلا إجابة.
 */
export function validateQuestionShape(input: Record<string, unknown>): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const speciality = enumValue(input.speciality, SPECIALITIES);
  if (!speciality) issues.push(issue("speciality", "اختر تخصصًا من التخصصات الثلاثة.", "Choose one of the three specialities."));
  const section = enumValue(input.section, QUESTION_SECTIONS);
  if (!section) issues.push(issue("section", "اختر قسمًا صحيحًا.", "Choose a valid section."));
  const type = enumValue(input.type, QUESTION_TYPES);
  if (!type) issues.push(issue("type", "نوع السؤال غير معروف.", "Unknown question type."));
  const difficulty = input.difficulty;
  if (typeof difficulty !== "number" || !Number.isInteger(difficulty) || difficulty < 1 || difficulty > MAX_DIFFICULTY) {
    issues.push(issue("difficulty", "الصعوبة رقم صحيح من 1 إلى 3.", "Difficulty is a whole number from 1 to 3."));
  }

  checkText(input.title_ar, "title_ar", TITLE_MAX_CHARS, issues);
  checkText(input.title_en, "title_en", TITLE_MAX_CHARS, issues);
  if (!trimmed(input.title_ar) && !trimmed(input.title_en)) {
    const text = "اكتب السؤال بالعربية أو بالإنجليزية (أو باللغتين).";
    const en = "Write the question in Arabic or English (or both).";
    issues.push(issue("title_ar", text, en), issue("title_en", text, en));
  }
  if (!type) return issues;

  if (CHOICE_TYPES.includes(type)) {
    const options = input.options;
    if (!Array.isArray(options) || options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
      issues.push(issue("options", `عدد الاختيارات من ${MIN_OPTIONS} إلى ${MAX_OPTIONS}.`, `A question needs ${MIN_OPTIONS} to ${MAX_OPTIONS} options.`));
    } else {
      const seen = new Set<string>();
      options.forEach((raw, index) => {
        const option = (raw ?? {}) as Record<string, unknown>;
        const id = option.id;
        if (typeof id !== "string" || !OPTION_ID_PATTERN.test(id)) {
          issues.push(issue(`options.${index}.id`, "معرّف الاختيار غير صالح.", "Invalid option id."));
        } else if (seen.has(id)) {
          issues.push(issue(`options.${index}.id`, "معرّف الاختيار مكرر.", "Duplicate option id."));
        } else {
          seen.add(id);
        }
        checkText(option.text_ar, `options.${index}.text_ar`, OPTION_TEXT_MAX_CHARS, issues);
        checkText(option.text_en, `options.${index}.text_en`, OPTION_TEXT_MAX_CHARS, issues);
        if (!trimmed(option.text_ar) && !trimmed(option.text_en)) {
          issues.push(issue(`options.${index}.text_ar`, "اكتب نص الاختيار بلغة واحدة على الأقل.", "Write the option text in at least one language."));
        }
      });
      const correct = input.correct_answer;
      if (typeof correct !== "string" || !seen.has(correct)) {
        issues.push(issue("correct_answer", "حدّد إجابة صحيحة واحدة من الاختيارات.", "Mark exactly one option as the correct answer."));
      }
    }
  } else if (type === "true_false") {
    if (typeof input.correct_answer !== "boolean") {
      issues.push(issue("correct_answer", "اختر صوابًا أو خطأً.", "Choose true or false."));
    }
  } else if (type === "code") {
    // (خطة التنفيذ 3.7) سؤال الكود: نص بلا اختيارات ولا تنفيذ؛ اللغة والإجابة النموذجية إلزاميتان عند الإنشاء
    // (المراجع يصحح بها)، والمعايير rubric تفرضها سلامة حزم البنك وسيفرضها النشر لاحقًا
    if (!enumValue(input.language, CODE_LANGUAGES)) issues.push(issue("language", "اختر لغة سؤال الكود.", "Choose the code question language."));
    if (!trimmed(input.model_answer)) issues.push(issue("model_answer", "اكتب إجابة نموذجية للمراجع.", "Write a model answer for the reviewer."));
  }
  // short_essay: لا إجابة صحيحة ولا اختيارات — الدرجة تُمنح بالتصحيح اليدوي
  return issues;
}

/** تطبيع سؤال صالح إلى الشكل المخزَّن: قصّ النصوص، وإسقاط الاختيارات/الإجابة لغير الأنواع الموضوعية. */
export function normalizeQuestion(input: Record<string, unknown>): QuestionShape {
  const type = input.type as QuestionType;
  const choice = CHOICE_TYPES.includes(type);
  const title = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
  return {
    speciality: input.speciality as SpecialityName,
    section: input.section as QuestionSectionName,
    type,
    title_ar: title(input.title_ar),
    title_en: title(input.title_en),
    options: choice
      ? (input.options as QuestionOption[]).map((option) => ({ id: option.id, text_ar: title(option.text_ar), text_en: title(option.text_en) }))
      : null,
    correct_answer: choice ? String(input.correct_answer) : type === "true_false" ? Boolean(input.correct_answer) : null,
    difficulty: Number(input.difficulty),
    // (خطة التنفيذ 7.1) حقول الشرح والموضوع والإجابة النموذجية والمعايير واللغة — اختيارية للأسئلة القديمة
    topic: trimmed(input.topic),
    rationale: input.rationale && typeof input.rationale === "object" ? (input.rationale as QuestionRationale) : null,
    model_answer: trimmed(input.model_answer),
    rubric: Array.isArray(input.rubric) && input.rubric.length > 0 ? (input.rubric as QuestionRubricItem[]) : null,
    language: type === "code" ? ((input.language as CodeLanguage) ?? null) : null,
  };
}

/** الحقل الناقص عندما كُتب السؤال بلغة واحدة — وسم «ينقص حقل» (US-C4). */
export function missingField(shape: Pick<QuestionShape, "title_ar" | "title_en">): "title_ar" | "title_en" | null {
  if (shape.title_ar && shape.title_en) return null;
  return shape.title_ar ? "title_en" : "title_ar";
}

/** اللقطة المجمدة: نسخة كاملة من محتوى السؤال في لحظة النشر (القاعدة 5). */
export function snapshotOf(shape: QuestionShape): QuestionSnapshot {
  return {
    type: shape.type,
    speciality: shape.speciality,
    section: shape.section,
    title_ar: shape.title_ar,
    title_en: shape.title_en,
    options: shape.options,
    correct_answer: shape.correct_answer,
    difficulty: shape.difficulty,
    max_answer_chars: shape.type === "short_essay" ? ESSAY_MAX_ANSWER_CHARS : shape.type === "code" ? CODE_MAX_ANSWER_CHARS : null,
    topic: shape.topic ?? null,
    rationale: shape.rationale ?? null,
    model_answer: shape.model_answer ?? null,
    rubric: shape.rubric ?? null,
    language: shape.language ?? null,
  };
}

/** عرض سؤال (من البنك أو من أسئلة الشركة) بالحقول التي تحتاجها الواجهة. */
export function questionView(row: Record<string, unknown>, source: "bank" | "company"): QuestionView {
  const snapshot = snapshotOf(row as unknown as QuestionShape);
  const used = row.is_used_in_published;
  return {
    id: String(row.id),
    source,
    type: snapshot.type,
    speciality: snapshot.speciality,
    section: snapshot.section,
    title_ar: snapshot.title_ar,
    title_en: snapshot.title_en,
    options: snapshot.options,
    correct_answer: snapshot.correct_answer,
    difficulty: snapshot.difficulty,
    max_answer_chars: snapshot.max_answer_chars,
    topic: snapshot.topic ?? null,
    rationale: snapshot.rationale ?? null,
    model_answer: snapshot.model_answer ?? null,
    rubric: snapshot.rubric ?? null,
    language: snapshot.language ?? null,
    missing_field: missingField(snapshot),
    ...(used === undefined ? {} : { is_used_in_published: Boolean(used) }),
  };
}

/** توزيع أسئلة على الأقسام — لعرض القالب وشاشة المراجعة. */
export function sectionCounts(sections: QuestionSectionName[]): { section: QuestionSectionName; count: number }[] {
  return QUESTION_SECTIONS.map((section) => ({ section, count: sections.filter((item) => item === section).length }));
}
