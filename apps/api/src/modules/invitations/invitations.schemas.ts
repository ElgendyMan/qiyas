/** مخططات الدعوات (US-C9). حدود الدفعة والصياغة يفحصها منطق الإدخال ليرفع الأكواد الدلالية (BATCH_TOO_LARGE). */
import { INVITATION_STATUSES } from "@qiyas/contracts";

const LOCALE = { type: "string", enum: ["ar", "en"] };
/** سقف تقني أعلى من حد الدفعة (200): ما دونه يُرفض بالكود الدلالي مع إرشاد التقسيم. */
const EMAILS = { type: "array", minItems: 1, maxItems: 2000, items: { type: "string", minLength: 1, maxLength: 320 } };
const CSV = { type: "string", minLength: 1, maxLength: 200_000 };

export const sendInvitationsSchema = {
  body: {
    type: "object",
    // لصق أو ملف CSV — إدخال واحد بالضبط
    oneOf: [
      { additionalProperties: false, required: ["emails"], properties: { emails: EMAILS, csv_text: false, locale: LOCALE } },
      { additionalProperties: false, required: ["csv_text"], properties: { csv_text: CSV, emails: false, locale: LOCALE } },
    ],
  },
};

export const listInvitationsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, maximum: 100_000, default: 1 },
      page_size: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      status: { type: "string", enum: [...INVITATION_STATUSES] },
      q: { type: "string", maxLength: 100 },
    },
  },
};

export const invitationPreviewSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: { locale: LOCALE },
  },
};

export const resendInvitationSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    properties: { locale: LOCALE },
  },
};
