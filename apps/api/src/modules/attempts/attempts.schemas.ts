/** مخططات دخول المتقدم (US-R1 إلى R3 وUS-R6 إلى R8): رمز واحد بالضبط، الموافقة لبدء المحاولة، ونوع الإشارة، وشكل الإجابة المحفوظة. */
import { ATTEMPT_EVENT_TYPES } from "@qiyas/contracts";
import { CODE_MAX_ANSWER_CHARS } from "@qiyas/core";

const nullableText = (max: number) => ({ anyOf: [{ type: "string", maxLength: max }, { type: "null" }] });

export const applyIdentitySchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["candidate_email"],
    properties: {
      candidate_name: nullableText(320),
      candidate_email: { type: "string", minLength: 1, maxLength: 320 },
    },
  },
};

export const startAttemptSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["consent", "locale"],
    properties: {
      // رمز الدعوة أو رمز الرابط العام — أحدهما فقط بالضبط (يفحصه المنطق)
      invitation_token: nullableText(200),
      public_link_token: nullableText(200),
      candidate_name: nullableText(320),
      candidate_email: nullableText(320),
      consent: { type: "boolean" },
      locale: { type: "string", enum: ["ar", "en"] },
      // (المرحلة 2) تذكرة تأكيد بريد الرابط العام — إلزامية معه
      confirm_ticket: nullableText(200),
    },
  },
};

export const attemptEventSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["type"],
    properties: { type: { type: "string", enum: [...ATTEMPT_EVENT_TYPES] } },
  },
};

/** حفظ إجابة: رقم الخيار أو صواب/خطأ، أو نص المقال — أحدهما على الأقل؛ أيهما يلائم نوع السؤال يفحصه المنطق. */
export const saveAnswerSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    properties: {
      answer: { anyOf: [{ type: "integer", minimum: 1, maximum: 5 }, { type: "boolean" }] },
      // (خطة التنفيذ 3.7) سؤال الكود نص أطول (5000)؛ الحد الأدق لكل سؤال يفحصه منطق الخدمة من لقطته
      answer_text: { type: "string", maxLength: CODE_MAX_ANSWER_CHARS },
    },
    anyOf: [{ required: ["answer"] }, { required: ["answer_text"] }],
  },
};

export const submitAttemptSchema = {
  body: { type: "object", additionalProperties: false, properties: {} },
};
