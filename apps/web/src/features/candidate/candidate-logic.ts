/** منطق صفحتي دخول المتقدم وأداء المحاولة (US-R1 إلى R3 وUS-R4 إلى R8 والقاعدة 1): جسم البدء، وبيانات الباب المغلق، والعد التنازلي، وإجابات المتقدم وحفظها. */
import type { ApplyIdentity, ApplyIntro, AttemptQuestion, EntryClosedDetails, QuestionOption, SaveAnswerRequest, SavedAnswer, StartAttemptRequest } from "@qiyas/contracts";
import { detailsOf, errorCode, fieldNotes } from "../../shared/errors.js";

export interface CandidateStep {
  candidate: { name: string; email: string } | null;
  attempts: { used: number; allowed: number; remaining: number };
  inProgress: boolean;
  trialNeeded: boolean;
}

/** ما يعرفه الباب عن الداخل: من خطوة التعرف (الرابط العام)، أو من الدعوة نفسها؛ وإلا فلا شيء بعد. */
export function stepOf(intro: ApplyIntro | null, identity: ApplyIdentity | null): CandidateStep | null {
  // (المرحلة 2) قبل تأكيد الرابط العام تغيب هذه الحقول (كشف صفري) — تُعرض بعد التأكيد فقط
  if (identity?.candidate?.email != null || identity?.candidate?.name != null) return { candidate: { name: identity.candidate?.name ?? "", email: identity.candidate?.email ?? "" }, attempts: identity.attempts ?? { used: 0, allowed: 0, remaining: 0 }, inProgress: identity.in_progress ?? false, trialNeeded: identity.trial_needed ?? true }; // candidate قد يحمل قيمًا null عند الكشف الجزئي — يقبلها النوع الاصطلاحي
  if (identity?.confirmation_required) return null;
  if (intro?.candidate) return { candidate: intro.candidate, attempts: intro.attempts, inProgress: intro.in_progress, trialNeeded: intro.trial_needed };
  return null;
}

/**
 * جسم البدء: مع الدعوة تُقرأ هوية المتقدم منها؛ ومع الرابط العام هي ما أدخله (اسمه المكتوب أو لا اسم).
 * الموافقة true دائمًا هنا: الزر لا يعمل إلا بعد تعليم مربعها (US-R2).
 * (المرحلة 2) تذكرة تأكيد البريد تُستهلك عند البدء الجديد — بلا تذكرة لا يُرسل مفتاحها أصلًا؛
 * والدعوة الشخصية والاستئناف لا يحتاجانها.
 */
export function startBody(via: "invitation" | "public_link", token: string, step: CandidateStep, locale: "ar" | "en", typedName: string | null, confirmTicket?: string | null): StartAttemptRequest {
  if (via === "invitation") return { invitation_token: token, public_link_token: null, consent: true, locale };
  return { invitation_token: null, public_link_token: token, candidate_name: typedName, candidate_email: step.candidate?.email ?? "", consent: true, locale, ...(confirmTicket ? { confirm_ticket: confirmTicket } : {}) };
}

/** (المرحلة 2) رفض الخادم بدءًا جديدًا من الرابط العام لغياب تذكرة تأكيد صالحة: يُعرف بحقل confirm_ticket بين أخطاء الحقول. */
export function confirmRequired(error: unknown): boolean {
  return errorCode(error) === "VALIDATION" && fieldNotes(error, "ar", "").some((note) => note.field === "confirm_ticket");
}

const REASONS: readonly string[] = ["expired", "exhausted", "paused", "test_unavailable"];

/** بيانات الرسالة المهذبة إن كان الخطأ بابًا مغلقًا (السبب والباب والشركة والوظيفة)؛ وإلا null. */
export function closedDetails(error: unknown): EntryClosedDetails | null {
  const details = detailsOf(error);
  const reason = details.reason;
  if (typeof reason !== "string" || !REASONS.includes(reason)) return null;
  return {
    reason: reason as EntryClosedDetails["reason"],
    via: details.via === "invitation" ? "invitation" : "public_link",
    company_name: typeof details.company_name === "string" ? details.company_name : "",
    job_title: typeof details.job_title === "string" ? details.job_title : "",
    logo_url: typeof details.logo_url === "string" ? details.logo_url : null,
  };
}

/** ما بقي من المحاولة بالملّي لحظة العرض: فرق انتهائها ووقت الخادم، مطروحًا منه ما مضى منذ وصول الرد. */
export function remainingMs(expiresAt: string, serverTime: string, receivedAt: number, now: number): number {
  return Date.parse(expiresAt) - Date.parse(serverTime) - Math.max(now - receivedAt, 0);
}

/** صيغة ساعة:دقيقة:ثانية للعد التنازلي — بلا إشارة سالبة، والثواني تُقرَّب لأعلى حتى لا يظهر الصفر قبل انتهاء الوقت. */
export function formatCountdown(ms: number): string {
  const total = Math.max(Math.ceil(ms / 1000), 0);
  return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

/** تحذير آخر خمس دقائق (US-R5). */
export const LOW_TIME_MS = 5 * 60_000;

/** نص بلغة المحاولة، وباللغة الأخرى إن لم يُكتب بها. */
function pick(ar: string | null | undefined, en: string | null | undefined, lang: "ar" | "en"): string {
  return (lang === "ar" ? ar ?? en : en ?? ar) ?? "";
}

export function questionText(question: AttemptQuestion, lang: "ar" | "en"): string {
  return pick(question.title_ar, question.title_en, lang);
}

export function optionText(option: QuestionOption, lang: "ar" | "en"): string {
  return pick(option.text_ar, option.text_en, lang);
}

// حروف ترقيم الاختيارات (أ، ب، ج أو A، B، C) — والاختيارات في السؤال خمسة على الأكثر
const MARKS = {
  ar: ["أ", "ب", "ج", "د", "هـ", "و", "ز", "ح", "ط", "ي", "ك", "ل"],
  en: ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"],
} as const;

/** حرف ترقيم الاختيار بلغة المحاولة؛ وما جاوز الاثني عشر يُرقَّم. */
export function optionMark(index: number, lang: "ar" | "en"): string {
  return MARKS[lang][index] ?? String(index + 1);
}

/** إجابة السؤال كما يرسلها المتقدم إلى مسار الحفظ (US-R6): رقم الخيار أو صواب/خطأ، أو نص المقال. */
export type AnswerPayload = { answer: number | boolean } | { answer_text: string };

/** إجابة واحدة وأثر حفظها: بعد وقفة الكتابة «لم يُحفظ بعد»، ولحظة الإرسال «جارٍ الحفظ»، ثم «محفوظ»، أو «فشل الحفظ» بعد استنفاد المحاولات. */
export interface AnswerEntry {
  payload: AnswerPayload;
  status: "pending" | "saving" | "saved" | "error";
  /** آخر توقيت خادم لنسخة محفوظة من هذا السؤال (إن وُجدت). */
  savedAt: string | null;
  /** ساعة الجهاز لحظة تأكيد آخر حفظ — بها يُعرف أن إجابة محفوظة أحدث من قراءة حالة سابقة على طلبها. */
  confirmedAt: number;
  tries: number;
  /** الخادم رفضها رفضًا نهائيًا (محاولة مغلقة أو إجابة غير صالحة): لا تُعاد محاولتها. */
  fatal: boolean;
}

export const isEssay = (question: AttemptQuestion) => question.type === "short_essay" || question.type === "code";
/** أسئلة الاختيار بخياراتها المعروضة (اختيار متعدد أو سيناريو عملي). */
export const isChoice = (question: AttemptQuestion) => question.options !== null && !isEssay(question);

/** إجابة محفوظة أعادها الخادم كما اختارها المتقدم — لتستكمل منها الصفحة (US-R6). */
export function entryOfSaved(question: AttemptQuestion, saved: SavedAnswer | undefined): AnswerEntry | null {
  if (!saved) return null;
  const entry = (payload: AnswerPayload): AnswerEntry => ({ payload, status: "saved", savedAt: saved.saved_at, confirmedAt: 0, tries: 0, fatal: false });
  if (isEssay(question)) return typeof saved.answer === "string" && saved.answer !== "" ? entry({ answer_text: saved.answer }) : null;
  if (question.type === "true_false") return typeof saved.answer === "boolean" ? entry({ answer: saved.answer }) : null;
  if (typeof saved.answer !== "string") return null;
  const at = (question.options ?? []).findIndex((option) => option.id === saved.answer);
  // إجابة محفوظة على خيار لم يعد في السؤال (تغيرت بياناته بعد الحفظ) تُترك بلا اختيار لا أن تُختار خطأ
  return at < 0 ? null : entry({ answer: at + 1 });
}

/** هل أُجيب عن السؤال؟ المقال الفارغ ليس إجابة. */
export function isAnswered(question: AttemptQuestion, entry: AnswerEntry | undefined): boolean {
  if (!entry) return false;
  return "answer_text" in entry.payload ? entry.payload.answer_text.trim() !== "" : true;
}

/** نص الإجابة المقالية كما في المدخل (وسلسلة فارغة لما ليس مقاليًا). */
export function essayTextOf(entry: AnswerEntry | undefined): string {
  return entry && "answer_text" in entry.payload ? entry.payload.answer_text : "";
}

/** ما يُرسل إلى مسار الحفظ: الإجابة وحدها بلا بيانات الصفحة. */
export function saveBodyOf(entry: AnswerEntry): SaveAnswerRequest {
  return { ...entry.payload };
}

/** عدد المحارف المتبقية من حد الإجابة المقالية — لا تقل عن صفر (US-R4). */
export function charsLeft(max: number, text: string): number {
  return Math.max(max - text.length, 0);
}

// إيقاع الحفظ (US-R6): المقال يُحفظ بعد وقفة الكتابة، ويعاد محاولته مرتين بتباعد، ثم شريط تحذير ثابت يعيد المحاولة دوريًا
export const ESSAY_DEBOUNCE_MS = 600;
export const SAVE_RETRY_MS = [300, 900];
export const RETRY_FAILED_MS = 10_000;
/** العداد تقدير: يُصحح من وقت الخادم دوريًا (US-R5). */
export const RESYNC_MS = 30_000;
/** «عند البدء» لطلب ملء الشاشة: المحاولة بدأت قبل أقل من هذا — أما الاستكمال فلا يطلبه (US-R7). */
export const FRESH_START_MS = 15_000;
