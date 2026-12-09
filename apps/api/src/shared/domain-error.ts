import { ERROR_STATUS, errorBody, type ApiErrorBody, type ErrorCode } from "@qiyas/contracts";

/** خطأ مجال: يحمل الكود الموحد وحالته، ويصل إلى معالج الأخطاء فيرسم الصيغة نفسها. */
export class DomainError extends Error {
  readonly details?: unknown;

  constructor(readonly code: ErrorCode, details?: unknown) {
    super(code);
    this.name = "DomainError";
    this.details = details;
  }

  get statusCode(): number {
    return ERROR_STATUS[this.code];
  }

  get body(): ApiErrorBody {
    return errorBody(this.code, this.details);
  }
}
