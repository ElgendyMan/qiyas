/** أكواد الأخطاء الموحدة وصيغة كائن الخطأ التي تلتزم بها كل مسارات الواجهة (المواصفات 6.1). */
export const ERROR_CODES = {
  VALIDATION: "VALIDATION",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  RATE_LIMITED: "RATE_LIMITED",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
  INTERNAL: "INTERNAL",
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
  RATE_LIMITED: {
    ar: "تجاوزت الحد المسموح من الطلبات؛ حاول بعد قليل.",
    en: "You have exceeded the allowed request rate; try again shortly.",
  },
  SERVICE_UNAVAILABLE: {
    ar: "الخدمة غير متاحة الآن.",
    en: "The service is unavailable right now.",
  },
  INTERNAL: {
    ar: "حدث خطأ غير متوقع؛ جرّب مرة أخرى.",
    en: "An unexpected error occurred; please try again.",
  },
};

export function errorBody(code: ErrorCode, details?: unknown): ApiErrorBody {
  const messages = ERROR_MESSAGES[code];
  return { error: { code, message_ar: messages.ar, message_en: messages.en, ...(details !== undefined ? { details } : {}) } };
}
