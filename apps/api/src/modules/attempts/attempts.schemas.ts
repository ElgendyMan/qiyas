/** مخططات دخول المتقدم (US-R1 إلى US-R3 وUS-R7): رمز واحد بالضبط، الموافقة لبدء المحاولة، ونوع الإشارة. */
import { ATTEMPT_EVENT_TYPES } from "@qiyas/contracts";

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
