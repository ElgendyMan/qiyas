/** مخططات الاختبارات (US-C5 إلى US-C8). حدود القواعد العددية يفحصها المنطق المشترك لرسالة واضحة عند الحقل. */
import { JOB_TEMPLATE_IDS, type TestStatusName } from "@qiyas/contracts";

const nullableText = (max: number) => ({ anyOf: [{ type: "string", maxLength: max }, { type: "null" }] });

const RULE_PROPERTIES = {
  title_ar: nullableText(200),
  title_en: nullableText(200),
  job_role: nullableText(120),
  job_role_en: nullableText(120),
  duration_min: { type: "integer" },
  pass_threshold_pct: { type: "integer" },
  attempts_allowed: { type: "integer" },
  shuffle: { type: "boolean" },
};

const QUESTION_REF = {
  type: "object",
  additionalProperties: false,
  properties: {
    bank_question_id: { type: "string", maxLength: 64 },
    company_question_id: { type: "string", maxLength: 64 },
    points: { type: "number" },
  },
  // مصدر واحد بالضبط: سؤال بنك أو سؤال شركة
  oneOf: [{ required: ["bank_question_id"] }, { required: ["company_question_id"] }],
};

export const listTestsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, maximum: 100_000, default: 1 },
      page_size: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      status: { type: "string", enum: ["draft", "published", "archived"] as TestStatusName[] },
    },
  },
};

export const createTestSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    properties: { ...RULE_PROPERTIES, template_id: { type: "string", enum: [...JOB_TEMPLATE_IDS] } },
  },
};

export const updateTestSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      ...RULE_PROPERTIES,
      // حد 100 سؤال (US-C6) يفحصه المنطق المشترك داخل الخدمة ليرفع رسالة واضحة عند الحقل
      questions: { type: "array", items: QUESTION_REF },
    },
  },
};
