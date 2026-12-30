/**
 * @qiyas/bank — بنك الأسئلة المشترك (150 سؤالًا ثنائي اللغة: 50 لكل تخصص) وقوالب الوظائف الثلاثة.
 * بيانات إصدارية: التعديل يمر بمستعرض التغييرات، والبذر (seed) يرفعها إلى قاعدة البيانات بمعرفات ثابتة.
 */

import { type JobTemplate, type JobTemplateSummary, SPECIALITIES, type SpecialityName } from "@qiyas/contracts";
import { isUuid, validateQuestionShape } from "@qiyas/core";
import type { BankQuestion } from "./define.js";
import { FRONTEND } from "./frontend.js";
import { GENERAL } from "./general.js";
import { SALES } from "./sales.js";
import { SUPPORT } from "./support.js";
import { JOB_TEMPLATES, templateSummary } from "./templates.js";

/** الحد الأدنى لإطلاق منصة: 50 سؤالًا لكل تخصص × 3 (خطة التنفيذ). */
export const BANK_MIN_PER_SPECIALITY = 50;

export const BANK_QUESTIONS: BankQuestion[] = [...FRONTEND, ...SUPPORT, ...SALES, ...GENERAL];
export const BANK_BY_KEY: ReadonlyMap<string, BankQuestion> = new Map(BANK_QUESTIONS.map((item) => [item.key, item]));

export type { JobTemplate, JobTemplateSummary };
export { JOB_TEMPLATES, templateSummary };

export function getBankQuestion(key: string): BankQuestion | undefined {
  return BANK_BY_KEY.get(key);
}

export function jobTemplateSummaries(): JobTemplateSummary[] {
  return JOB_TEMPLATES.map((tpl) => templateSummary(tpl, BANK_BY_KEY));
}

/** فحص سلامة البذور — يُستدعى وقت التحميل وفي اختبارات الحزمة. يعيد قائمة الأخطاء (فارغة = سليم). */
export function bankIntegrityErrors(): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const question of BANK_QUESTIONS) {
    if (ids.has(question.id)) errors.push(`معرّف مكرر: ${question.key}`);
    ids.add(question.id);
    if (!isUuid(question.id)) errors.push(`معرّف ليس UUID صالحًا: ${question.key}`);
    if (validateQuestionShape({ ...question.shape }).length > 0) errors.push(`سؤال غير صالح: ${question.key}`);
    if (!question.shape.title_ar || !question.shape.title_en) errors.push(`سؤال بلغة واحدة: ${question.key}`);
  }
  for (const speciality of SPECIALITIES) {
    const count = BANK_QUESTIONS.filter((item) => item.shape.speciality === speciality).length;
    if (count < BANK_MIN_PER_SPECIALITY) errors.push(`بذر ${speciality} أقل من الحد الأدنى: ${count}`);
  }
  for (const tpl of JOB_TEMPLATES) {
    if (tpl.questions.length === 0 || tpl.questions.length > 100) errors.push(`عدد أسئلة القالب ${tpl.id} خارج المدى`);
    for (const item of tpl.questions) {
      const question = BANK_BY_KEY.get(item.key);
      if (!question) errors.push(`القالب ${tpl.id} يشير إلى سؤال غير موجود: ${item.key}`);
      else if (question.shape.speciality !== tpl.speciality) errors.push(`القالب ${tpl.id} يشير إلى سؤال من تخصص آخر: ${item.key}`);
      if (!(item.points > 0)) errors.push(`درجة غير صالحة في القالب ${tpl.id}: ${item.key}`);
    }
  }
  return errors;
}

const integrity = bankIntegrityErrors();
if (integrity.length > 0) {
  throw new Error(`بنك الأسئلة غير سليم:\n${integrity.join("\n")}`);
}
