import { ERROR_CODES, type FieldIssue } from "@qiyas/contracts";
import { DomainError } from "./domain-error.js";

/** خطأ حقول دلالي: أسماء الحقول + رسالة عربية وإنجليزية لكل حقل تُعرض عند الحقل نفسه (US-C4 وUS-C7). */
export function fieldError(issues: FieldIssue[]): DomainError {
  return new DomainError(ERROR_CODES.VALIDATION, {
    fields: [...new Set(issues.map((item) => item.field))],
    field_errors: issues,
  });
}
