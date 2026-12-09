/** أكواد الأخطاء الموحدة وصيغة كائن الخطأ التي تلتزم بها كل مسارات الواجهة (المواصفات 6.1). */
export const ERROR_CODES = {
  VALIDATION: "VALIDATION",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  EMAIL_TAKEN: "EMAIL_TAKEN",
  LINK_EXPIRED: "LINK_EXPIRED",
  RATE_LIMITED: "RATE_LIMITED",
  LOGIN_DELAYED: "LOGIN_DELAYED",
  ACCOUNT_DISABLED: "ACCOUNT_DISABLED",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  INTERNAL: "INTERNAL",
  // المعلم الثاني: بنك الأسئلة والاختبارات
  QUESTION_IN_USE: "QUESTION_IN_USE",
  TEST_FROZEN: "TEST_FROZEN",
  TEST_LOCKED: "TEST_LOCKED",
  TEST_STATE_INVALID: "TEST_STATE_INVALID",
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message_ar: string;
    message_en: string;
    /** تفاصيل اختيارية (حقول الطلب المرفوضة مثلًا) بلا بيانات شخصية. */
    details?: unknown;
  };
}

export const ERROR_MESSAGES: Record<ErrorCode, { ar: string; en: string }> = {
  VALIDATION: {
    ar: "الطلب غير صالح.",
    en: "The request is invalid.",
  },
  UNAUTHORIZED: {
    ar: "الجلسة غير صالحة؛ سجّل الدخول من جديد.",
    en: "Your session is invalid; sign in again.",
  },
  FORBIDDEN: {
    ar: "لا تملك صلاحية الوصول إلى هذا المورد.",
    en: "You do not have access to this resource.",
  },
  NOT_FOUND: {
    ar: "المسار غير موجود.",
    en: "The requested path does not exist.",
  },
  INVALID_CREDENTIALS: {
    ar: "بيانات الدخول غير صحيحة.",
    en: "Invalid email or password.",
  },
  EMAIL_TAKEN: {
    ar: "هذا البريد مسجل بالفعل.",
    en: "This email is already registered.",
  },
  LINK_EXPIRED: {
    ar: "الرابط منتهٍ أو مستخدم من قبل؛ اطلب رابطًا جديدًا.",
    en: "This link is expired or already used; request a new one.",
  },
  RATE_LIMITED: {
    ar: "تجاوزت الحد المسموح من الطلبات؛ حاول بعد قليل.",
    en: "You have exceeded the allowed request rate; try again shortly.",
  },
  LOGIN_DELAYED: {
    ar: "محاولات دخول كثيرة؛ انتظر قليلًا قبل المحاولة مجددًا.",
    en: "Too many sign-in attempts; wait a moment before trying again.",
  },
  ACCOUNT_DISABLED: {
    ar: "حسابك معطل؛ تواصل مع مسؤول الفريق.",
    en: "Your account is disabled; contact your team admin.",
  },
  SERVICE_UNAVAILABLE: {
    ar: "الخدمة غير متاحة الآن.",
    en: "The service is unavailable right now.",
  },
  INTERNAL: {
    ar: "حدث خطأ غير متوقع؛ جرّب مرة أخرى.",
    en: "An unexpected error occurred; please try again.",
  },
  QUESTION_IN_USE: {
    ar: "هذا السؤال مستخدم في اختبار منشور ولا يمكن حذفه.",
    en: "This question is used in a published test and cannot be deleted.",
  },
  TEST_FROZEN: {
    ar: "بنية الاختبار مجمّدة بعد النشر؛ لا يمكن إضافة أسئلة أو حذفها.",
    en: "The test structure is frozen after publishing; questions cannot be added or removed.",
  },
  TEST_LOCKED: {
    ar: "بدأت المحاولات على هذا الاختبار؛ تعديل المدة أو نسبة النجاح أو عدد المحاولات أو الخلط يتطلب نسخة جديدة منه.",
    en: "Attempts have started on this test; changing duration, pass threshold, attempts or shuffle requires a new copy.",
  },
  TEST_STATE_INVALID: {
    ar: "حالة الاختبار لا تسمح بهذه العملية.",
    en: "The test status does not allow this action.",
  },
};

/** حالة HTTP الموافقة لكل كود — مرجع واحد للمسارات ومعالج الأخطاء. */
export const ERROR_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  LINK_EXPIRED: 410,
  RATE_LIMITED: 429,
  LOGIN_DELAYED: 429,
  ACCOUNT_DISABLED: 403,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL: 500,
  QUESTION_IN_USE: 409,
  TEST_FROZEN: 409,
  TEST_LOCKED: 409,
  TEST_STATE_INVALID: 409,
};

export function errorBody(code: ErrorCode, details?: unknown): ApiErrorBody {
  const messages = ERROR_MESSAGES[code];
  return { error: { code, message_ar: messages.ar, message_en: messages.en, ...(details !== undefined ? { details } : {}) } };
}
