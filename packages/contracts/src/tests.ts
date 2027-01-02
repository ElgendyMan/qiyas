/** عقود قوالب الوظائف والاختبارات (US-C5 إلى US-C8). */
import type { ListMeta, QuestionSectionName, QuestionSnapshot, SpecialityName } from "./questions.js";

export const JOB_TEMPLATE_IDS = ["frontend", "support", "sales", "it_support", "network", "soc"] as const;
export type JobTemplateId = (typeof JOB_TEMPLATE_IDS)[number];

/** القالب بيانات إصدارية في المستودع تشير إلى معرفات ثابتة من البنك — ليست سطرًا في قاعدة البيانات. */
export interface JobTemplate {
  id: JobTemplateId;
  speciality: SpecialityName;
  title_ar: string;
  title_en: string;
  job_role_ar: string;
  job_role_en: string;
  description_ar: string;
  description_en: string;
  duration_min: number;
  attempts_allowed: number;
  pass_threshold_pct: number;
  shuffle: boolean;
  /** مفاتيح أسئلة البنك (speciality:key) مع درجتها داخل القالب. */
  questions: { key: string; points: number }[];
}

export interface TemplateSectionCount {
  section: QuestionSectionName;
  count: number;
}

export interface JobTemplateSummary extends Omit<JobTemplate, "questions"> {
  question_count: number;
  total_points: number;
  sections: TemplateSectionCount[];
}

export type TestStatusName = "draft" | "published" | "archived";

/** استعلام قائمة الاختبارات: صفحات من 20 وفلتر الحالة. */
export interface TestListQuery {
  page?: number;
  page_size?: number;
  status?: TestStatusName;
}

export interface TestSummary {
  id: string;
  title_ar: string | null;
  title_en: string | null;
  job_role: string | null;
  job_role_en: string | null;
  duration_min: number;
  pass_threshold_pct: number;
  attempts_allowed: number;
  shuffle: boolean;
  status: TestStatusName;
  question_count: number;
  total_points: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/** سؤال داخل اختبار: اللقطة المجمدة إن وُجدت، وإلا السؤال الحي (مسودة). */
export interface TestQuestionView {
  id: string;
  position: number;
  points: number;
  source: "bank" | "company";
  question_id: string;
  frozen: boolean;
  question: QuestionSnapshot;
}

export interface TestPace {
  seconds_per_question: number | null;
  /** غير حاجب: أقل من 45 ثانية للسؤال في المتوسط (US-C7). */
  too_fast: boolean;
}

export interface TestPermissions {
  edit_structure: boolean;
  edit_rules: boolean;
  publish: boolean;
  archive: boolean;
}

export interface TestDetail extends TestSummary {
  questions: TestQuestionView[];
  /** توزيع الأسئلة على الأقسام — لشاشة المراجعة قبل النشر. */
  sections: TemplateSectionCount[];
  pace: TestPace;
  has_attempts: boolean;
  can: TestPermissions;
}

export interface TestListResponse extends ListMeta {
  items: TestSummary[];
}

export interface CreateTestRequest {
  title_ar?: string | null;
  title_en?: string | null;
  job_role?: string | null;
  job_role_en?: string | null;
  duration_min?: number;
  pass_threshold_pct?: number;
  attempts_allowed?: number;
  shuffle?: boolean;
  /** وجوده يعني: مسودة بنسخة من قواعد القالب وأسئلته (نسخ مجمدة). */
  template_id?: JobTemplateId;
}

export type TestQuestionRef =
  | { bank_question_id: string; points?: number }
  | { company_question_id: string; points?: number };

export interface UpdateTestRequest {
  title_ar?: string | null;
  title_en?: string | null;
  job_role?: string | null;
  job_role_en?: string | null;
  duration_min?: number;
  pass_threshold_pct?: number;
  attempts_allowed?: number;
  shuffle?: boolean;
  /** تعديل البنية: قائمة كاملة تحل محل الحالية (حتى 100 سؤال). */
  questions?: TestQuestionRef[];
}
