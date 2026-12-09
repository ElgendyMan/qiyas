/** التعامل مع أخطاء الحقول في الصيغة الموحدة: كل رسالة تُعرض عند حقلها بلغة المستخدم (US-C4 وUS-C7). */
import type { FieldIssue } from "@qiyas/contracts";
import { ApiClientError } from "./api.js";

export interface FieldNote {
  field: string;
  text: string;
}

export type Lang = "ar" | "en";

export function issueText(issue: FieldIssue, lang: Lang): string {
  return lang === "ar" ? issue.message_ar : issue.message_en;
}

/** تفاصيل خطأ الواجهة إن وُجدت (حقول مرفوضة، معرف الاختبار المستخدم…). */
export function detailsOf(error: unknown): Record<string, unknown> {
  return error instanceof ApiClientError && error.shape.details && typeof error.shape.details === "object"
    ? (error.shape.details as Record<string, unknown>)
    : {};
}

export function errorCode(error: unknown): string | null {
  return error instanceof ApiClientError ? error.shape.code : null;
}

/**
 * ملاحظات الحقول من خطأ الخادم: رسائل أخطاء الحقول (field_errors) بلغة المستخدم،
 * وكل حقل ذُكر اسمه فقط (خطأ مخطط) فله نص عام — ما لم يكن له رسالة بالفعل.
 */
export function fieldNotes(error: unknown, lang: Lang, genericText: string): FieldNote[] {
  if (!(error instanceof ApiClientError)) return [];
  const details = detailsOf(error);
  const notes: FieldNote[] = [];
  const has = (field: string) => notes.some((note) => note.field === field);
  if (Array.isArray(details.field_errors)) {
    for (const raw of details.field_errors) {
      if (!raw || typeof raw !== "object") continue;
      const issue = raw as Record<string, unknown>;
      if (typeof issue.field !== "string" || typeof issue.message_ar !== "string" || typeof issue.message_en !== "string") continue;
      if (!has(issue.field)) notes.push({ field: issue.field, text: lang === "ar" ? issue.message_ar : issue.message_en });
    }
  }
  if (Array.isArray(details.fields)) {
    for (const field of details.fields) {
      if (typeof field === "string" && field && !has(field)) notes.push({ field, text: genericText });
    }
  }
  return notes;
}

/** رسالة الحقل: أول ملاحظة تخصه، مع ملاحظات فروع حقل الاختيار (options.2.*) عند جذره. */
export function notesFor(notes: FieldNote[], field: string): FieldNote[] {
  return notes.filter((note) => note.field === field || note.field.startsWith(`${field}.`));
}

/**
 * خطأ الشريط أعلى النموذج: أخطاء الحقول التي عُرضت عند حقولها تُلخَّص بجملة التصحيح،
 * وما لم يجد حقلًا يعرضه يُشرَح في الشريط كي لا يضيع سبب الرفض.
 */
export function bannerFor(
  error: unknown,
  notes: FieldNote[],
  isShown: (field: string) => boolean,
  fixText: string,
  fieldText: (field: string) => string,
): { text: string } | null {
  if (!error) return null;
  if (!(error instanceof ApiClientError)) return { text: "حدث خطأ؛ حاول مرة أخرى." };
  if (error.shape.code !== "VALIDATION") {
    return { text: document.documentElement.dir === "rtl" ? error.shape.message_ar : error.shape.message_en };
  }
  const unshown = notes.filter((note) => !isShown(note.field));
  if (unshown.length === 0) return { text: fixText };
  const labels = unshown.map((note) => (note.field ? `${fieldText(note.field)}: ` : "") + note.text);
  return { text: [fixText, ...labels].join(" — ") };
}
