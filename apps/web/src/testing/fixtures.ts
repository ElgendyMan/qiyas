/** بيانات وهمية لاختبارات الواجهة بصيغة العقود: سؤال واختبار بأحواله. */
import { normalizeQuestion, snapshotOf } from "@qiyas/core/questions";
import type {
  JobTemplateSummary,
  QuestionListResponse,
  QuestionSectionName,
  QuestionShape,
  QuestionSnapshot,
  QuestionType,
  QuestionView,
  SpecialityName,
  TestDetail,
  TestListResponse,
  TestStatusName,
  TestSummary,
} from "@qiyas/contracts";

let sequence = 0;
/** معرف شكلي رباعي ( uuid ) مختلف لكل استدعاء. */
export function nextId(): string {
  sequence += 1;
  return `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
}

export function snapshotOfShape(shape: Partial<QuestionShape> = {}): QuestionSnapshot {
  return snapshotOf(
    normalizeQuestion({
      speciality: "frontend",
      section: "technical",
      type: "multiple_choice",
      difficulty: 2,
      title_ar: "سؤال تجريبي",
      title_en: "Sample question",
      options: [
        { id: "a", text_ar: "الخيار الأول", text_en: "First option" },
        { id: "b", text_ar: "الخيار الثاني", text_en: "Second option" },
      ],
      correct_answer: "a",
      ...shape,
    }),
  );
}

export interface ViewOptions {
  shape?: Partial<QuestionShape>;
  source?: "bank" | "company";
  missing_field?: "title_ar" | "title_en" | null;
  is_used_in_published?: boolean;
}

export function questionView(options: ViewOptions = {}): QuestionView {
  const { shape, source = "company", missing_field = null, is_used_in_published = false } = options;
  return { ...snapshotOfShape(shape), id: nextId(), source, missing_field, is_used_in_published };
}

/** قائمة صفحة كاملة من الأسئلة ( العدد والصفحة والحاصل الكلي ). */
export function listPage(items: QuestionView[], page = 1, total = items.length): QuestionListResponse {
  return { items, page, page_size: 20, total, total_pages: Math.max(1, Math.ceil(total / 20)) };
}

export interface Row {
  source: "bank" | "company";
  id: string;
  points: number;
  snapshot: QuestionSnapshot;
  frozen?: boolean;
}

/** تفاصيل اختبار بصلاحياته المحسوبة من الحالة ووجود محاولات — كما يعيدها الخادم. */
export function testDetail(options: Partial<TestDetail> = {}, rows: Row[] = []): TestDetail {
  const status: TestStatusName = options.status ?? "draft";
  const hasAttempts = options.has_attempts ?? false;
  const now = "2026-12-09T10:00:00.000Z";
  const questions = rows.map((row, index) => ({
    id: nextId(),
    position: index + 1,
    points: row.points,
    source: row.source,
    question_id: row.id,
    frozen: row.frozen ?? status !== "draft",
    question: row.snapshot,
  }));
  const base: TestDetail = {
    id: nextId(),
    title_ar: "اختبار التجربة",
    title_en: "Trial test",
    job_role: "مطوّر واجهات أمامية",
    job_role_en: "Front-End Developer",
    duration_min: 30,
    pass_threshold_pct: 60,
    attempts_allowed: 1,
    shuffle: false,
    status,
    question_count: questions.length,
    total_points: questions.reduce((sum, item) => sum + item.points, 0),
    published_at: status === "draft" ? null : now,
    created_at: now,
    updated_at: now,
    questions,
    sections: [],
    pace: { seconds_per_question: null, too_fast: false },
    has_attempts: hasAttempts,
    can: {
      edit_structure: status === "draft",
      edit_rules: status !== "archived" && (status === "draft" || !hasAttempts),
      publish: status === "draft",
      archive: status === "published",
    },
  };
  return { ...base, ...options, questions };
}

export function templateSummary(id: "frontend" | "support" | "sales" = "frontend"): JobTemplateSummary {
  const speciality: SpecialityName = id;
  return {
    id,
    speciality,
    title_ar: `اختبار ${id}`,
    title_en: `${id} test`,
    job_role_ar: "مطوّر",
    job_role_en: "Developer",
    description_ar: "وصف القالب",
    description_en: "Template description",
    duration_min: 35,
    attempts_allowed: 1,
    pass_threshold_pct: 60,
    shuffle: true,
    question_count: 20,
    total_points: 30,
    sections: [
      { section: "logical" as QuestionSectionName, count: 4 },
      { section: "technical" as QuestionSectionName, count: 8 },
    ],
  };
}

/** سطر اختبار في قائمة الاختبارات: التفاصيل بلا أسئله وصلاحياته. */
export function testSummary(options: Partial<TestSummary> = {}): TestSummary {
  const { questions: _questions, sections: _sections, pace: _pace, has_attempts: _attempts, can: _can, ...summary } = testDetail(options);
  return summary;
}

/** صفحة من قائمة الاختبارات (العدد والصفحة والحاصل الكلي). */
export function testList(items: TestSummary[], page = 1, total = items.length): TestListResponse {
  return { items, page, page_size: 20, total, total_pages: Math.max(1, Math.ceil(total / 20)) };
}

export type { QuestionType };
