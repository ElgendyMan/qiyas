/** مخططات بنك الأسئلة والأسئلة الخاصة (US-C3 وUS-C4).
 * المدى العددي (الصعوبة مثلًا) يفحصه المنطق المشترك ليُعيد رسالة عند الحقل لا رمز مخطط عامًا. */
import { CODE_LANGUAGES, QUESTION_SECTIONS, QUESTION_TYPES, SPECIALITIES } from "@qiyas/contracts";

const nullableText = (max: number) => ({ anyOf: [{ type: "string", maxLength: max }, { type: "null" }] });

export const listQuestionsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      speciality: { type: "string", enum: [...SPECIALITIES] },
      section: { type: "string", enum: [...QUESTION_SECTIONS] },
      type: { type: "string", enum: [...QUESTION_TYPES] },
      difficulty: { type: "integer", enum: [1, 2, 3] },
      lang: { type: "string", enum: ["ar", "en", "both"] },
      q: { type: "string", maxLength: 200 },
      page: { type: "integer", minimum: 1, maximum: 100_000, default: 1 },
      page_size: { type: "integer", minimum: 1, maximum: 100, default: 20 },
    },
  },
};

/** شكل السؤال كاملًا في الإنشاء والتعديل: تعديل النوع يعيد إرسال الاختيارات معه. */
export const companyQuestionSchema = {
  body: {
    type: "object",
    required: ["speciality", "section", "type", "difficulty"],
    additionalProperties: false,
    properties: {
      speciality: { type: "string", enum: [...SPECIALITIES] },
      section: { type: "string", enum: [...QUESTION_SECTIONS] },
      type: { type: "string", enum: [...QUESTION_TYPES] },
      difficulty: { type: "integer" },
      title_ar: nullableText(2000),
      title_en: nullableText(2000),
      options: {
        anyOf: [
          { type: "null" },
          {
            type: "array",
            items: {
              type: "object",
              required: ["id"],
              additionalProperties: false,
              properties: {
                id: { type: "string", minLength: 1, maxLength: 12 },
                text_ar: nullableText(500),
                text_en: nullableText(500),
              },
            },
          },
        ],
      },
      correct_answer: { anyOf: [{ type: "string", maxLength: 12 }, { type: "boolean" }, { type: "null" }] },
      // (خطة التنفيذ 7.1) حقول الشرح والموضوع والإجابة النموذجية والمعايير ولغة الكود — اختيارية للأسئلة القديمة
      topic: { anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }] },
      rationale: {
        anyOf: [
          { type: "null" },
          {
            type: "object",
            required: ["right_ar", "right_en", "wrong_ar", "wrong_en"],
            additionalProperties: false,
            properties: {
              right_ar: { type: "string", maxLength: 1000 },
              right_en: { type: "string", maxLength: 1000 },
              wrong_ar: { type: "object", additionalProperties: { type: "string", maxLength: 1000 } },
              wrong_en: { type: "object", additionalProperties: { type: "string", maxLength: 1000 } },
            },
          },
        ],
      },
      model_answer: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
      rubric: {
        anyOf: [
          { type: "null" },
          {
            type: "array",
            maxItems: 10,
            items: {
              type: "object",
              required: ["key", "label_ar", "label_en", "max_points"],
              additionalProperties: false,
              properties: {
                key: { type: "string", minLength: 1, maxLength: 40 },
                label_ar: { type: "string", maxLength: 200 },
                label_en: { type: "string", maxLength: 200 },
                max_points: { type: "integer", minimum: 1, maximum: 100 },
              },
            },
          },
        ],
      },
      language: { anyOf: [{ type: "string", enum: [...CODE_LANGUAGES] }, { type: "null" }] },
    },
  },
};
