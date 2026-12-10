import { ERROR_STATUS, errorBody, type ApiErrorBody, type ErrorCode } from "@qiyas/contracts";

/** خطأ مجال: يحمل الكود الموحد وحالته، ويصل إلى معالج الأخطاء فيرسم الصيغة نفسها. */
export class DomainError extends Error {
  readonly details?: unknown;

  constructor(
    readonly code: ErrorCode,
    details?: unknown,
    /** نص خاص بالمسار حين يختلف معنى الكود باختلاف بابه (رابط منتهٍ أمام المتقدم ≠ رابط استعادة كلمة مرور). */
    private readonly messages?: { ar: string; en: string },
  ) {
    super(code);
    this.name = "DomainError";
    this.details = details;
  }

  get statusCode(): number {
    return ERROR_STATUS[this.code];
  }

  get body(): ApiErrorBody {
    if (!this.messages) return errorBody(this.code, this.details);
    return {
      error: {
        code: this.code,
        message_ar: this.messages.ar,
        message_en: this.messages.en,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}
