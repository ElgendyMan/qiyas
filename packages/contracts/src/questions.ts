/** عقود بنك الأسئلة والأسئلة الخاصة (US-C3 وUS-C4) — التعدادات هنا لأن العقود لا تعتمد على حزمة أخرى. */
export const SPECIALITIES = ["frontend", "support", "sales", "general"] as const;
export type SpecialityName = (typeof SPECIALITIES)[number];

export const QUESTION_SECTIONS = ["logical", "language", "technical", "behavioral"] as const;
export type QuestionSectionName = (typeof QUESTION_SECTIONS)[number];

export const QUESTION_TYPES = ["multiple_choice", "true_false", "short_essay", "work_scenario"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export type QuestionLang = "ar" | "en" | "both";

export interface QuestionOption {
  /** معرّف قصير ثابت داخل السؤال (a…e)؛ الإجابة الصحيحة تُخزَّن به لا بموضع الاختيار. */
  id: string;
  text_ar: string | null;
  text_en: string | null;
}

/** شكل السؤال كما يُرسَل ويُخزَّن: اختيار/سيناريو = options + correct_answer نصي، صح/خطأ = boolean، مقالي = كلاهما null. */
export interface QuestionShape {
  speciality: SpecialityName;
  section: QuestionSectionName;
  type: QuestionType;
  title_ar: string | null;
  title_en: string | null;
  options: QuestionOption[] | null;
  correct_answer: string | boolean | null;
  difficulty: number;
}

/** خطأ على حقل بعينه برسالتين — يُعرض عند الحقل نفسه في النموذج. */
export interface FieldIssue {
  field: string;
  message_ar: string;
  message_en: string;
}

export interface FieldErrorsDetails {
  fields: string[];
  field_errors: FieldIssue[];
}

/** نسخة مجمدة من السؤال وقت النشر — ما سيراه المتقدم حتى لو تغيّر الأصل بعده (القاعدة 5). */
export interface QuestionSnapshot {
  type: QuestionType;
  speciality: SpecialityName;
  section: QuestionSectionName;
  title_ar: string | null;
  title_en: string | null;
  options: QuestionOption[] | null;
  correct_answer: string | boolean | null;
  difficulty: number;
  /** 500 للحل النصي القصير؛ null للأنواع الموضوعية. */
  max_answer_chars: number | null;
}

export interface QuestionView extends QuestionSnapshot {
  id: string;
  source: "bank" | "company";
  /** الحقل الناقص عندما كُتب السؤال بلغة واحدة — وسم «ينقص حقل» (US-C4). */
  missing_field: "title_ar" | "title_en" | null;
  /** وسم «مستخدم»: السؤال الخاص دخل في اختبار منشور أو مؤرشف (القاعدة 4). */
  is_used_in_published?: boolean;
}

export interface QuestionListQuery {
  speciality?: SpecialityName;
  section?: QuestionSectionName;
  type?: QuestionType;
  difficulty?: number;
  /** ar: له صياغة عربية؛ en: له صياغة إنجليزية؛ both: له الصياغتان. */
  lang?: "ar" | "en" | "both";
  /** بحث نصي في الصياغتين معًا. */
  q?: string;
  page?: number;
  page_size?: number;
}

export interface ListMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface QuestionListResponse extends ListMeta {
  items: QuestionView[];
}
