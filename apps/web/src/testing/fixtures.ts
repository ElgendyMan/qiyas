/** بيانات وهمية لاختبارات الواجهة بصيغة العقود: سؤال واختبار بأحواله، ودعوة ورابط وصفحة تعريف ومحاولة. */

import { type ApplyIntro, type AttemptState, type CreatedLink, type InvitationCounts, type InvitationListResponse, type InvitationStatusName, type InvitationSummary, type JobTemplateSummary, type LinkSummary, type MeResponse, type QuestionListResponse, type QuestionSectionName, type QuestionShape, type QuestionSnapshot, type QuestionType, type QuestionView, type SpecialityName, type StartAttemptResponse, type TestDetail, type TestListResponse, type TestStatusName, type TestSummary, TRIAL_QUESTION } from "@qiyas/contracts";
import { CONSENT_TEXT } from "@qiyas/core/consent";
import { normalizeQuestion, snapshotOf } from "@qiyas/core/questions";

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

const NOW = "2026-12-09T10:00:00.000Z";

/** جلسة موظف في شركة مفعّلة — كما يعيدها /auth/me. */
export function meResponse(options: Partial<MeResponse> = {}): MeResponse {
  return {
    user_id: nextId(),
    email: "owner@ofuq.example",
    name: "مالك الأفق",
    role: "owner",
    company: { id: nextId(), name: "شركة الأفق", status: "active" },
    ...options,
  };
}

/** رابط عام كما تعيده القائمة: المتبقي من السقف، والحالة من الإيقاف ثم الاستنفاد إلا إذا نُص عليها. */
export function linkSummary(options: Partial<LinkSummary> = {}): LinkSummary {
  const { state, ...rest } = options;
  const maxUses = rest.max_uses ?? 50;
  const usesCount = rest.uses_count ?? 0;
  return {
    id: nextId(),
    max_uses: maxUses,
    uses_count: usesCount,
    remaining_uses: Math.max(maxUses - usesCount, 0),
    expires_at: "2027-01-10T10:00:00.000Z",
    is_paused: false,
    state: rest.is_paused ? "paused" : usesCount >= maxUses ? "exhausted" : "active",
    created_at: NOW,
    ...rest,
    ...(state !== undefined ? { state } : {}),
  };
}

/** رابط لحظة إنشائه: الكامل يُعاد هنا فقط. */
export function createdLink(options: Partial<CreatedLink> = {}): CreatedLink {
  return { ...linkSummary(options), url: `http://qiyas.test/#/apply/plk_${nextId()}`, ...options };
}

/** دعوة بريدية (US-C9) — صالحة 14 يومًا من الإرسال. */
export function invitationSummary(options: Partial<InvitationSummary> = {}): InvitationSummary {
  return {
    id: nextId(),
    candidate_email: "sara@example.com",
    candidate_name: "سارة العلي",
    status: "sent",
    locale: "ar",
    sent_at: NOW,
    expires_at: "2026-12-23T10:00:00.000Z",
    created_at: NOW,
    ...options,
  };
}

/** قائمة دعوات مع عدادات الحالات الخمس محسوبة من الصفوف (وتُتجاوز بما يمرَّر). */
export function invitationList(items: InvitationSummary[], counts: Partial<InvitationCounts> = {}): InvitationListResponse {
  const of = (status: InvitationStatusName) => items.filter((item) => item.status === status).length;
  return {
    items,
    page: 1,
    page_size: 20,
    total: items.length,
    total_pages: Math.max(1, Math.ceil(items.length / 20)),
    counts: { sent: of("sent"), opened: of("opened"), started: of("started"), completed: of("completed"), expired: of("expired"), total: items.length, ...counts },
  };
}

/** صفحة التعريف بدعوة (US-R1): بيانات المتقدم معروفة، والسؤال التجريبي ثابت من العقود. */
export function applyIntro(options: Partial<ApplyIntro> = {}): ApplyIntro {
  return {
    via: "invitation",
    company: { name: "شركة الأفق", logo_url: null },
    job_title: "مطوّر واجهات أمامية",
    job_title_en: "Front-End Developer",
    test: { title_ar: "اختبار التجربة", title_en: "Trial test", duration_min: 30, questions_count: 20, attempts_allowed: 3, shuffle: true },
    locale: "ar",
    candidate: { name: "سارة العلي", email: "sara@example.com" },
    attempts: { used: 0, allowed: 3, remaining: 3 },
    in_progress: false,
    trial_needed: true,
    reply_promise_days: 14,
    consent: { ar: CONSENT_TEXT.ar, en: CONSENT_TEXT.en },
    trial_question: { ...TRIAL_QUESTION, options: [...TRIAL_QUESTION.options] },
    ...options,
  };
}

const ATTEMPT_TEST = { title_ar: "اختبار التجربة", title_en: "Trial test", duration_sec: 1800, questions_count: 2 };

/** نتيجة بدء المحاولة: وقت الخادم والانتهاء بعد المدة. */
export function startResponse(options: Partial<StartAttemptResponse> = {}): StartAttemptResponse {
  return {
    attempt_token: `att_${nextId()}`,
    test: ATTEMPT_TEST,
    server_time: "2026-12-11T10:00:00.000Z",
    expires_at: "2026-12-11T10:30:00.000Z",
    attempt_no: 1,
    locale: "ar",
    resumed: false,
    ...options,
  };
}

/** حالة محاولة جارية: سؤال اختيار وسؤال مقالي بترتيب المحاولة. */
export function attemptState(options: Partial<AttemptState> = {}): AttemptState {
  const serverTime = options.server_time ?? "2026-12-11T10:00:00.000Z";
  return {
    status: "in_progress",
    test: ATTEMPT_TEST,
    attempt_no: 1,
    locale: "ar",
    consent_text: CONSENT_TEXT.ar,
    started_at: serverTime,
    server_time: serverTime,
    expires_at: "2026-12-11T10:30:00.000Z",
    submitted_at: null,
    reply_promise_days: 7,
    answers: [],
    closure: null,
    questions: [
      { id: nextId(), position: 1, type: "multiple_choice", title_ar: "سؤال تجريبي", title_en: "Sample question", options: [{ id: "a", text_ar: "الخيار الأول", text_en: "First option" }, { id: "b", text_ar: "الخيار الثاني", text_en: "Second option" }], max_answer_chars: null, points: 1 },
      { id: nextId(), position: 2, type: "short_essay", title_ar: "سؤال مقالي", title_en: "Essay question", options: null, max_answer_chars: 500, points: 5 },
    ],
    ...options,
  };
}

export type { QuestionType };
