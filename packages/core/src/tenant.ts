/** حارس العزل: كل مسار يمر بفحص عضوية الشركة قبل أي وصول للبيانات (المواصفات 6.1).
 * الطبقة تُركَّب في خطاف Fastify في المعلم الأول مع المصادقة؛ المنطق نفسه هنا ليُختبر بمعزل عن الويب. */
import { type ApiErrorBody, ERROR_CODES, errorBody } from "@qiyas/contracts";

export class TenantGuardError extends Error {
  readonly body: ApiErrorBody;
  readonly statusCode: number;

  constructor(body: ApiErrorBody, statusCode: number) {
    super(body.error.code);
    this.body = body;
    this.statusCode = statusCode;
  }
}

/** يرفض الوصول إذا كان المورد يخص شركة غير شركة المستخدم. */
export function assertMemberOfCompany(userCompanyId: string, resourceCompanyId: string): void {
  if (userCompanyId !== resourceCompanyId) {
    throw new TenantGuardError(errorBody(ERROR_CODES.FORBIDDEN), 403);
  }
}
