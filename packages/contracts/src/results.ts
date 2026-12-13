/**
 * النتائج وخط القرار (المعلم الخامس — US-C11 إلى US-C16): لوحة المتابعة والمقارنة والتقرير
 * وطابور المراجعة المقالية ومراحل القرار وملف المتقدم وسيرته الذاتية.
 * آخر محاولة مكتملة هي المعتمدة في المقارنة (القاعدة 2)، ودرجة المقالي مبدئية حتى اكتمال تصحيحه (القاعدة 6).
 */

import type { AttemptStatusName } from "./attempt.js";
import type { QuestionType } from "./questions.js";

/** مراحل خط القرار (US-C15)؛ «اختبر» تُنقل يدويًا، ورسوب الاختبار حالة تُعرض ولا تنقل مرحلةً. */
export const PIPELINE_STAGES = ["new", "tested", "interview", "accepted", "rejected"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

/** المراحل التي تُشترط فيها ملاحظة مكتوبة عند النقل (US-C15): القبول أو الرفض. */
export const STAGES_REQUIRING_NOTE: readonly PipelineStage[] = ["accepted", "rejected"];

/** صف جدول المقارنة (US-C14): متقدم واحد، وآخر محاولة مكتملة له هي المعتمدة (القاعدة 2). */
export interface ComparisonRow {
  candidate: { id: string; name: string; email: string };
  stage: PipelineStage;
  /** آخر محاولة مكتملة؛ لا شيء بعد إن لم تكتمل له محاولة على هذا الاختبار. */
  attempt: {
    id: string | null;
    attempt_no: number | null;
    status: Extract<AttemptStatusName, "submitted" | "expired" | "graded"> | null;
    /** الدرجة النهائية بعد اكتمال تصحيح المقالي؛ وقبل اكتماله null وتُقرأ المبدئية أسفلها (القاعدة 6). */
    score_pct: number | null;
    auto_score_pct: number | null;
    passed: boolean | null;
    /** true أي أن الدرجة المعروضة نهائية لا مبدئية. */
    final: boolean;
    submitted_at: string | null;
  };
  /** محاولة جارية إن وُجدت — بها تُعرض لوحة المتابعة والوقت المتبقي (US-C11). */
  in_progress: { id: string; attempt_no: number; started_at: string; expires_at: string } | null;
  /** مغادرات صفحة الاختبار من المحاولة المعتمدة أو الجارية (القاعدة 7: إشارة لا اتهام). */
  tab_switches: number;
}

/** إشارة جلسة مسجَّلة على محاولة (US-C12): نوعها ووقتها من ساعة الخادم. */
export interface RecordedSignal {
  type: string;
  at: string;
}

/** سؤال واحد في تقرير المتقدم (US-C12): إجابة المتقدم والصحيحة للموضوعي ونص المقال ودرجة مصححه. */
export interface ReportQuestion {
  id: string;
  position: number;
  type: QuestionType;
  title_ar: string | null;
  title_en: string | null;
  points: number;
  /** إجابة المتقدم بصياغة عرض (نص الخيار أو «صواب/خطأ» أو نص المقال)؛ «بلا إجابة» إن لم يُجب. */
  answer_ar: string;
  answer_en: string;
  /** الإجابة الصحيحة للموضوعي — لا تُرسل للمقالي (تصححه عين بشرية). */
  correct_ar: string | null;
  correct_en: string | null;
  is_correct: boolean | null;
  needs_manual_review: boolean;
  points_earned: number;
  /** تصحيح المقال إن تم: من صححه واسمه ومتى. */
  reviewed_by_name: string | null;
  reviewed_at: string | null;
}

/** نقلة في سجل خط القرار (US-C15): من وإلى أي مرحلة، وبملاحظتها، وبصاحبها ووقتها. */
export interface PipelineEventView {
  id: string;
  from_stage: PipelineStage | null;
  to_stage: PipelineStage;
  note: string | null;
  by_name: string;
  at: string;
}

/** تقرير المتقدم التفصيلي (US-C12): سؤالًا بسؤال مع إشارات الجلسة والسيرة وملاحظات الفريق في صفحة واحدة. */
export interface CandidateReport {
  test: { id: string; title_ar: string | null; title_en: string | null; pass_threshold_pct: number };
  candidate: { id: string; name: string; email: string; stage: PipelineStage; cv: CvFileInfo | null };
  attempt: {
    id: string;
    attempt_no: number;
    status: AttemptStatusName;
    /** من أغلق المحاولة: المتقدم أو النظام. */
    closed_via: "candidate" | "system" | null;
    started_at: string;
    submitted_at: string | null;
    score_pct: number | null;
    auto_score_pct: number;
    passed: boolean | null;
    final: boolean;
    tab_switch_count: number;
    tab_switch_times: string[];
    other_signals: RecordedSignal[];
  };
  questions: ReportQuestion[];
  /** ملاحظات الفريق من خط القرار — في الصفحة نفسها بلا تنقل (US-C12). */
  timeline: PipelineEventView[];
}

/** إجابة مقالية تنتظر تصحيحًا (US-C13): أقدمها أولًا مع هوية صاحبها وسؤالها. */
export interface ReviewQueueItem {
  answer_id: string;
  attempt_id: string;
  test_id: string;
  test_title_ar: string | null;
  test_title_en: string | null;
  candidate_id: string;
  candidate_name: string;
  question_id: string;
  question_title_ar: string | null;
  question_title_en: string | null;
  essay_text: string;
  points: number;
  submitted_at: string | null;
}

/** تصحيح مقالي (US-C13): الدرجة كاملة أو جزءًا من درجة السؤال (صفر إلى درجته كاملة). */
export interface ReviewGradeRequest {
  points_earned: number;
}

/** نتيجة التصحيح: درجة المحاولة بعده وحالتها — تتحول نهائية بعد آخر مقالي (القاعدة 6 والبند 8). */
export interface ReviewGradeResponse {
  answer_id: string;
  attempt_id: string;
  score_pct: number | null;
  auto_score_pct: number;
  passed: boolean | null;
  final: boolean;
}

/** نقل متقدم بين مراحل القرار (US-C15): الملاحظة إلزامية عند القبول أو الرفض واختيارية لغيرهما. */
export interface StageChangeRequest {
  to_stage: PipelineStage;
  note?: string | null;
}

export interface StageChangeResponse {
  candidate_id: string;
  stage: PipelineStage;
  event: PipelineEventView;
}

/** ملف سيرة ذاتية (US-C16): هوية الملف واسمه الأصلي وحجمه ونوعه. */
export interface CvFileInfo {
  id: string;
  filename: string;
  byte_size: number;
  mime: "application/pdf" | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
}

/** محاولة واحدة في ملف المتقدم (US-C16): كل محاولاته محفوظة وقابلة للفتح (القاعدة 2). */
export interface CandidateAttemptSummary {
  id: string;
  test_id: string;
  test_title_ar: string | null;
  test_title_en: string | null;
  attempt_no: number;
  status: AttemptStatusName;
  score_pct: number | null;
  auto_score_pct: number | null;
  passed: boolean | null;
  final: boolean;
  submitted_at: string | null;
}

/** ملف المتقدم (US-C16 وUS-C15): بياناته وسيرته وكل محاولاته وسجل نقلاته في صفحة واحدة. */
export interface CandidateProfile {
  candidate: { id: string; name: string; email: string; stage: PipelineStage; created_at: string; cv: CvFileInfo | null };
  /** أحدث النقلات أولًا. */
  timeline: PipelineEventView[];
  /** أحدث المحاولات أولًا. */
  attempts: CandidateAttemptSummary[];
}

export interface CvUploadResponse {
  cv: CvFileInfo;
}

/** رابط تحميل السيرة موقّع ينتهي بعد 15 دقيقة من إصداره (US-C16 و9.2). */
export interface CvUrlResponse {
  url: string;
  expires_at: string;
}

/** كتم إشعارات اختبار بعينه للعضو الحالي (US-C11). */
export interface NotificationMuteRequest {
  muted: boolean;
}

export interface NotificationMuteResponse {
  test_id: string;
  muted: boolean;
}

/** حذف نهائي (المالك وحده — مصفوفة الصلاحيات و9.4): يُسجَّل في التدقيق. */
export interface DeletedResponse {
  id: string;
  deleted: true;
}
