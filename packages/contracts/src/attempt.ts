/** دخول المتقدم وبدء المحاولة (US-R1 إلى US-R3 والقواعد 1 و7 و9): صفحة التعريف، الموافقة، السؤال التجريبي، حالة المحاولة. */
import type { CodeLanguage, QuestionOption, QuestionType } from "./questions.js";

export const ATTEMPT_STATUSES = ["in_progress", "submitted", "expired", "graded"] as const;
export type AttemptStatusName = (typeof ATTEMPT_STATUSES)[number];

/** إشارات الجلسة التي يقبلها مسار التسجيل (US-R7) — تجمع من بدء الأسئلة الحقيقية لا التجريبية (القاعدة 7). */
export const ATTEMPT_EVENT_TYPES = ["tab_switch", "fullscreen_exit"] as const;
export type AttemptEventTypeName = (typeof ATTEMPT_EVENT_TYPES)[number];

/**
 * السؤال التجريبي (US-R3): سؤال ثابت باختيار متعدد يوضح الأزرار والتنقل، بلا درجة ولا تسجيل في إشارات الجلسة.
 * correct_option_id للمعرفة بعد الإجابة فقط — لا يُحتسب في أي درجة.
 */
export const TRIAL_QUESTION = {
  id: "trial",
  title_ar: "سؤال تجريبي بلا درجة: ما عاصمة المملكة العربية السعودية؟",
  title_en: "Trial question, not scored: what is the capital of Saudi Arabia?",
  options: [
    { id: "a", text_ar: "جدة", text_en: "Jeddah" },
    { id: "b", text_ar: "الرياض", text_en: "Riyadh" },
    { id: "c", text_ar: "الدمام", text_en: "Dammam" },
  ] as const,
  correct_option_id: "b",
} as const;

export interface ApplyIntro {
  via: "invitation" | "public_link";
  company: { name: string; logo_url: string | null };
  job_title: string;
  job_title_en: string | null;
  test: {
    title_ar: string | null;
    title_en: string | null;
    duration_min: number;
    questions_count: number;
    attempts_allowed: number;
    shuffle: boolean;
  };
  /** لغة الدعوة أو الافتراضية للشركة مع الرابط العام — تبدأ بها الصفحة ويغيرها المبدّل الظاهر. */
  locale: "ar" | "en";
  /** مع الدعوة: بيانات المتقدم المعروفة؛ ومع الرابط العام null إلى أن يدخلها المتقدم. */
  candidate: { name: string; email: string } | null;
  attempts: { used: number; allowed: number; remaining: number };
  /** محاولة جارة لم يحن انتهاؤها: زر البدء يستأنفها ولا ينشئ محاولة جديدة. */
  in_progress: boolean;
  /** أول مرة يتقدم فيها لهذه الشركة: يُعرض له السؤال التجريبي. */
  trial_needed: boolean;
  reply_promise_days: number;
  /** نص الموافقة باللغتين؛ يُعرض بلغة الصفحة ويُحفظ بلغة المحاولة. */
  consent: { ar: string; en: string };
  trial_question: {
    id: string;
    title_ar: string;
    title_en: string;
    options: QuestionOption[];
    correct_option_id: string;
  };
}

/** سبب إغلاق الباب أمام المتقدم — الرسالة المهذبة في الواجهة تصوغه بلا أكواد تقنية (US-R1 والقاعدة 8). */
export const ENTRY_CLOSED_REASONS = ["expired", "exhausted", "paused", "test_unavailable"] as const;
export type EntryClosedReason = (typeof ENTRY_CLOSED_REASONS)[number];

/** تفاصيل رفض الدخول: ما تحتاجه الرسالة المهذبة لتوجيه المتقدم إلى التواصل مع الشركة (بلا أكواد تقنية). */
export interface EntryClosedDetails {
  reason: EntryClosedReason;
  /** باب الدخول الذي أُغلق؛ فالرابط العام قد يكون خلفه متقدم له محاولة جارية بدأها منه فيستكملها ببريده. */
  via: "invitation" | "public_link";
  company_name: string;
  job_title: string;
  logo_url: string | null;
}

/** خطوة التعرف لمن دخل من رابط عام (لا تسجيل ولا كلمة مرور): الاسم والبريد فقط، ولا يُحفظ شيء قبل البدء.
 * (المرحلة 2) قبل تأكيد البريد لا يُعاد اسم ولا عدادات ولا وجود محاولة: كائن بلا هذه الحقول. */
export interface ApplyIdentityRequest {
  candidate_name: string | null;
  candidate_email: string;
}

/** ما يعرفه المتقدم قبل الموافقة: عدادات محاولاته ومحاولة جارة والسؤال التجريبي.
 * (المرحلة 2) هذه التفاصيل لا تُعاد إلا بعد تأكيد بريد الرابط العام؛ وقبله تُعاد الحقول باطلة أو غائبة. */
export interface ApplyIdentity {
  candidate?: { name?: string | null; email?: string | null };
  attempts?: { used: number; allowed: number; remaining: number };
  in_progress?: boolean;
  trial_needed?: boolean;
  /** (المرحلة 2) الرابط العام: يلزم تأكيد البريد بكود قبل البدء — الدعوة الشخصية لا تحتاجه. */
  confirmation_required?: boolean;
}

/** (المرحلة 2) طلب كود التأكيد و التحقق منه — للرابط العام فقط. */
export interface RequestConfirmCodeRequest {
  public_link_token: string;
  candidate_email: string;
}

export interface VerifyConfirmCodeRequest {
  public_link_token: string;
  candidate_email: string;
  code: string;
}

export interface ConfirmCodeResponse {
  status: "ok";
  /** ضمن مهلة إعادة الإرسال: بلا كود جديد. */
  resent_after_sec?: number;
}

export interface VerifyConfirmCodeResponse {
  status: "ok";
  /** تذكرة قصيرة العمر يشترطها startAttempt للرابط العام (البداية والاستكمال). */
  ticket: string;
}

export interface StartAttemptRequest {
  /** رمز الدعوة أو رمز الرابط العام — أحدهما فقط بالضبط. */
  invitation_token?: string | null;
  public_link_token?: string | null;
  /** إلزاميان مع الرابط العام؛ ومع الدعوة يُتجاهلان لصالح بياناتها، ويُرفض الطلب إن لم يطابقاها. */
  candidate_name?: string | null;
  candidate_email?: string | null;
  consent: boolean;
  /** لغة المحاولة تثبت عند البدء ولا تتغير بعدها (القاعدة 9). */
  locale: "ar" | "en";
  /** (المرحلة 2) تذكرة تأكيد البريد من الرابط العام — إلزامية معه، والدعوة لا تحتاجها. */
  confirm_ticket?: string | null;
}

export interface AttemptTestInfo {
  title_ar: string | null;
  title_en: string | null;
  duration_sec: number;
  questions_count: number;
}

/** الاستجابة 201 عند إنشاء محاولة، و200 عند استئناف محاولة جارة بنفس ترتيبها ووقتها (رمز جديد). */
export interface StartAttemptResponse {
  attempt_token: string;
  test: AttemptTestInfo;
  server_time: string;
  expires_at: string;
  attempt_no: number;
  locale: "ar" | "en";
  resumed: boolean;
}

/** سؤال كما يراه المتقدم: النص والخيارات بلا الإجابة الصحيحة ولا وسم الناقص (القاعدة 9). */
export interface AttemptQuestion {
  id: string;
  position: number;
  type: QuestionType;
  title_ar: string | null;
  title_en: string | null;
  options: QuestionOption[] | null;
  max_answer_chars: number | null;
  points: number;
  /** لغة سؤال الكود، وnull لغيره. */
  language?: CodeLanguage | null;
}

export interface AttemptState {
  status: AttemptStatusName;
  test: AttemptTestInfo;
  attempt_no: number;
  locale: "ar" | "en";
  /** نص الموافقة كما قُبلت وقت البدء — متاح لإعادة قراءته قبل التسليم (US-R2). */
  consent_text: string;
  started_at: string;
  server_time: string;
  expires_at: string;
  submitted_at: string | null;
  /** بترتيب المحاولة المحفوظ. */
  questions: AttemptQuestion[];
  /** وعد الرد بأيام — تكرره صفحة التأكيد بعد التسليم (US-R8). */
  reply_promise_days: number;
  /** إجابات المتقدم المحفوظة على الخادم: بها يستكمل من الجهاز نفسه أو من آخر (US-R6). */
  answers: SavedAnswer[];
  /** للمحاولة المفتوحة null؛ وللمغلقة: من أغلقها ونتيجة تصحيحها الموضوعي — بلا درجة تعرض على المتقدم (US-R8). */
  closure: AttemptClosure | null;
}

export interface SavedAnswer {
  question_id: string;
  /** معرّف الخيار لأسئلة الاختيار، أو صواب/خطأ، أو نص الإجابة المقالية. */
  answer: string | boolean | null;
  saved_at: string;
}

export interface AttemptClosure {
  via: "candidate" | "system";
  /** نهائية بلا مقالي ينتظر مراجعة؛ وإلا مبدئية إلى أن تكتمل المراجعة (القاعدة 6). */
  outcome: "graded" | "pending_review";
  submitted_at: string;
}

export interface AttemptEventResponse {
  recorded: true;
  /** توقيت الخادم (ISO) لتسجيل الإشارة. */
  at: string;
}

/** حفظ إجابة (US-R4 وUS-R6): الاختيار رقم الخيار (1-based) أو صواب/خطأ، والمقال نصه في answer_text — أحدهما فقط. */
export interface SaveAnswerRequest {
  answer?: number | boolean;
  answer_text?: string;
}

export interface SaveAnswerResponse {
  saved: true;
  /** توقيت الخادم (ISO) لحفظ آخر نسخة. */
  saved_at: string;
}

/** نتيجة التسليم (US-R8 والقاعدة 6): مصححة نهائيًا لاختبار موضوعي، أو مبدئية بانتظار مراجعة المقالات. */
/** (المرحلة 2) الدرجة لا تُعاد للمتقدم إلا بإعداد الشركة «إظهار الدرجة»:
 * graded بلا score_pct/passed عند الإخفاء، وpending_review بلا auto_score_pct كذلك. */
export type SubmitAttemptResponse =
  | { submitted_at: string; status: "graded"; score_pct: number; passed: boolean; reply_promise_days: number }
  | { submitted_at: string; status: "graded"; reply_promise_days: number }
  | { submitted_at: string; status: "pending_review"; auto_score_pct?: number; note_ar: string; note_en: string; reply_promise_days: number };
