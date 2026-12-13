/** نداءات قصيرة لاختبارات بنك الأسئلة والاختبارات (المعلم الثاني): كل دالة تفترض النجاح وتريد الجسد. */

import type { CreateTestRequest, QuestionView, TestDetail, TestQuestionRef, UpdateTestRequest } from "@qiyas/contracts";
import type { FastifyInstance, InjectOptions } from "fastify";
import { expect } from "vitest";

type Headers = Record<string, string>;

async function ok<T>(app: FastifyInstance, options: InjectOptions, status = 200): Promise<T> {
  const res = await app.inject(options);
  expect(res.statusCode).toBe(status);
  return res.json() as T;
}

export const getJson = <T>(app: FastifyInstance, url: string, headers: Headers, status = 200) => ok<T>(app, { method: "GET", url, headers }, status);

export const createTest = (app: FastifyInstance, headers: Headers, body: CreateTestRequest) =>
  ok<TestDetail>(app, { method: "POST", url: "/api/tests", headers, payload: body }, 201);

/** حفظ بنية الاختبار كاملة (المسودة) — المصدر الوحيد للحفظ التلقائي في الواجهة. */
export const saveQuestions = (app: FastifyInstance, headers: Headers, id: string, questions: TestQuestionRef[]) =>
  ok<TestDetail>(app, { method: "PATCH", url: `/api/tests/${id}`, headers, payload: { questions } satisfies UpdateTestRequest });

export const patchTest = (app: FastifyInstance, headers: Headers, id: string, body: UpdateTestRequest) =>
  ok<TestDetail>(app, { method: "PATCH", url: `/api/tests/${id}`, headers, payload: body });

export const publishTest = (app: FastifyInstance, headers: Headers, id: string) =>
  ok<TestDetail>(app, { method: "POST", url: `/api/tests/${id}/publish`, headers });

/** سؤال خاص جديد للشركة صاحبة الجلسة؛ body يكمل أو يعدّل شكلًا صحيحًا جاهزًا. */
export async function newCompanyQuestion(
  app: FastifyInstance,
  headers: Headers,
  body: Record<string, unknown> = {},
): Promise<QuestionView> {
  return ok<QuestionView>(
    app,
    {
      method: "POST",
      url: "/api/company-questions",
      headers,
      payload: {
        speciality: "frontend",
        section: "technical",
        type: "multiple_choice",
        difficulty: 2,
        title_ar: "ما الفرق بين let وvar في JavaScript؟",
        title_en: "What is the difference between let and var in JavaScript?",
        options: [
          { id: "a", text_ar: "لا فرق", text_en: "No difference" },
          { id: "b", text_ar: "let نطاقه الكتلة", text_en: "let is block scoped" },
        ],
        correct_answer: "b",
        ...body,
      },
    },
    201,
  );
}
