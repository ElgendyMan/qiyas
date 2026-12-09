/** مخططات بنك الأسئلة والأسئلة الخاصة (US-C3 وUS-C4).
 * المدى العددي (الصعوبة مثلًا) يفحصه المنطق المشترك ليُعيد رسالة عند الحقل لا رمز مخطط عامًا. */
import { QUESTION_SECTIONS, QUESTION_TYPES, SPECIALITIES } from "@qiyas/contracts";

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
    },
  },
};
