/** عقود بنك الأسئلة والأسئلة الخاصة (US-C3 وUS-C4) — التعدادات هنا لأن العقود لا تعتمد على حزمة أخرى. */
export const SPECIALITIES = [
  "frontend",
  "support",
  "sales",
  "general",
  "it_support",
  "network",
  "soc",
  "sysadmin",
  "network_security",
  "pentest",
  "backend",
  "qa_manual",
  "qa_automation",
  "devops",
  "fullstack",
  "android",
  "ios",
  "cloud",
  "embedded",
  "data_analyst",
  "data_engineer",
  "ml",
  "bi",
  "accounting",
  "hr",
  "ux",
  "product_manager",
  "business_analyst",
  "technical_writing",
  "reasoning",
  "numerical",
  "arabic_work",
  "english_work",
  "leadership",
  "projects",
  "operations",
  "retail_management",
  "logistics",
] as const;
export type SpecialityName = (typeof SPECIALITIES)[number];

export const QUESTION_SECTIONS = ["logical", "language", "technical", "behavioral"] as const;
export type QuestionSectionName = (typeof QUESTION_SECTIONS)[number];

export const QUESTION_TYPES = ["multiple_choice", "true_false", "short_essay", "work_scenario", "code"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** لغات سؤال الكود (خطة التنفيذ 3.7): محرر بلا تنفيذ — النص يُصحح يدويًا بمعايير. */
export const CODE_LANGUAGES = ["bash", "powershell", "python", "javascript", "sql", "network"] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

export type QuestionLang = "ar" | "en" | "both";

export interface QuestionOption {
  /** معرّف قصير ثابت داخل السؤال (a…e)؛ الإجابة الصحيحة تُخزَّن به لا بموضع الاختيار. */
  id: string;
  text_ar: string | null;
  text_en: string | null;
}

/** شرح كل اختيار (خطة التنفيذ 7.1): لماذا الصحيح صحيح، ولماذا كل خطأ خطأ — باللغتين. */
export interface QuestionRationale {
  right_ar: string;
  right_en: string;
  /** معرّف الاختيار الخاطئ → سبب الخطأ. */
  wrong_ar: Record<string, string>;
  wrong_en: Record<string, string>;
}

/** معيار تصحيح يدوي للمقال والكود: مفتاح ثابت وتسمية باللغتين وحد أعلى للدرجة. */
export interface QuestionRubricItem {
  key: string;
  label_ar: string;
  label_en: string;
  max_points: number;
}

/** شكل السؤال كما يُرسَل ويُخزَّن: اختيار/سيناريو = options + correct_answer نصي، صح/خطأ = boolean، مقالي وكود = كلاهما null. */
export interface QuestionShape {
  speciality: SpecialityName;
  section: QuestionSectionName;
  type: QuestionType;
  title_ar: string | null;
  title_en: string | null;
  options: QuestionOption[] | null;
  correct_answer: string | boolean | null;
  difficulty: number;
  /** وسم الموضوع للفلترة وتوزيع السحب (خطة التنفيذ 7.1) — اختياري للأسئلة القديمة. */
  topic?: string | null;
  rationale?: QuestionRationale | null;
  /** إجابة نموذجية للمقال والكود (يراها المراجع لا المتقدم). */
  model_answer?: string | null;
  rubric?: QuestionRubricItem[] | null;
  /** لغة سؤال الكود. */
  language?: CodeLanguage | null;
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

/** نسخة مجمدة من السؤال وقت النشر — ما سيراه المتقدم حتى لو تغيّر الأصل بعده (القاعدة 5).
 * تحمل الشرح والإجابة النموذجية والمعايير (خطة التنفيذ 7.1) لأن التقرير يعرضها للشركة بعد التسليم. */
export interface QuestionSnapshot {
  type: QuestionType;
  speciality: SpecialityName;
  section: QuestionSectionName;
  title_ar: string | null;
  title_en: string | null;
  options: QuestionOption[] | null;
  correct_answer: string | boolean | null;
  difficulty: number;
  /** 500 للحل النصي القصير، 5000 لسؤال الكود؛ null للأنواع الموضوعية. */
  max_answer_chars: number | null;
  topic?: string | null;
  rationale?: QuestionRationale | null;
  model_answer?: string | null;
  rubric?: QuestionRubricItem[] | null;
  language?: CodeLanguage | null;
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
