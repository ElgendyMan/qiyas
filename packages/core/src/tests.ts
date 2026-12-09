/**
 * قواعد الاختبار النقية (US-C6 وUS-C7): حدود المدة والنجاح والمحاولات، حد الأسئلة والدرجات،
 * وتحذير الوتيرة (أقل من 45 ثانية للسؤال في المتوسط) — تحذير غير حاجب.
 */
import type { FieldIssue } from "@qiyas/contracts";

export const TEST_RULES = {
  duration_min: { min: 5, max: 180 },
  pass_threshold_pct: { min: 1, max: 100 },
  attempts_allowed: { min: 1, max: 3 },
} as const;

export const MAX_TEST_QUESTIONS = 100;
export const POINTS_MAX = 9999.99;
export const SECONDS_PER_QUESTION_MIN = 45;
export const TEST_TITLE_MAX_CHARS = 200;
export const JOB_ROLE_MAX_CHARS = 120;

/** القواعد الواجبة في كل اختبار عند إنشائه ونشره وحفظه: العنوان (بلغة على الأقل) والمدة والنجاح والمحاولات. */
export const TEST_REQUIRED_RULES = ["title", "duration_min", "pass_threshold_pct", "attempts_allowed"];

function issue(field: string, message_ar: string, message_en: string): FieldIssue {
  return { field, message_ar, message_en };
}

function optionalText(value: unknown, field: string, max: number, issues: FieldIssue[]): void {
  if (value === undefined || value === null || value === "") return;
  if (typeof value !== "string") {
    issues.push(issue(field, "القيمة يجب أن تكون نصًا.", "The value must be text."));
  } else if (value.length > max) {
    issues.push(issue(field, `تجاوز النص الحد المسموح (${max} حرفًا).`, `The text is longer than the allowed ${max} characters.`));
  }
}

/** الحقول المطلوبة (required) تفحص وجودها أولًا؛ وكل حقل موجود يُفحص في مداه. «title» اسم رمزي للعنوان بلغتيه (يُفحص بعدُ). */
export function validateTestRules(input: Record<string, unknown>, required: string[] = []): FieldIssue[] {
  const issues: FieldIssue[] = [];
  for (const field of required) {
    // حقل «title» ليس حقلًا حقيقيًا: العنوان عنوانان (ar/en) ويُفحص وحده أدناه
    if (field === "title") continue;
    if (input[field] === undefined || input[field] === null || input[field] === "") {
      issues.push(issue(field, "هذا الحقل مطلوب.", "This field is required."));
    }
  }
  optionalText(input.title_ar, "title_ar", TEST_TITLE_MAX_CHARS, issues);
  optionalText(input.title_en, "title_en", TEST_TITLE_MAX_CHARS, issues);
  optionalText(input.job_role, "job_role", JOB_ROLE_MAX_CHARS, issues);
  optionalText(input.job_role_en, "job_role_en", JOB_ROLE_MAX_CHARS, issues);
  // العنوان: حقل واحد على الأقل (عربي أو إنجليزي) عندما يُطلب أو أُرسل
  const titleRequired = required.includes("title") || input.title_ar !== undefined || input.title_en !== undefined;
  const hasTitle = [input.title_ar, input.title_en].some((value) => typeof value === "string" && value.trim() !== "");
  if (titleRequired && !hasTitle) {
    const ar = "اكتب عنوانًا بالعربية أو بالإنجليزية (أو باللغتين).";
    const en = "Give the test a title in Arabic or English (or both).";
    issues.push(issue("title_ar", ar, en), issue("title_en", ar, en));
  }
  const rules: [string, Record<string, unknown>, { min: number; max: number }, string][] = [
    ["duration_min", input, TEST_RULES.duration_min, "المدة رقم صحيح من 5 إلى 180 دقيقة."],
    ["pass_threshold_pct", input, TEST_RULES.pass_threshold_pct, "نسبة النجاح رقم صحيح من 1 إلى 100."],
    ["attempts_allowed", input, TEST_RULES.attempts_allowed, "عدد المحاولات من 1 إلى 3."],
  ];
  const enRules: Record<string, string> = {
    duration_min: "Duration is a whole number from 5 to 180 minutes.",
    pass_threshold_pct: "Pass threshold is a whole number from 1 to 100.",
    attempts_allowed: "Attempts allowed is a whole number from 1 to 3.",
  };
  for (const [field, source, range, ar] of rules) {
    const value = source[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "number" || !Number.isInteger(value) || value < range.min || value > range.max) {
      issues.push(issue(field, ar, enRules[field]));
    }
  }
  if (input.shuffle !== undefined && input.shuffle !== null && typeof input.shuffle !== "boolean") {
    issues.push(issue("shuffle", "قيمة منطقية (تشغيل/إيقاف).", "A boolean (on/off)."));
  }
  return issues;
}

export function validatePoints(value: unknown, field: string): FieldIssue[] {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > POINTS_MAX || Math.round(value * 100) !== value * 100) {
    return [issue(field, "الدرجة عدد موجب بحد أقصى منزلتين عشريتين.", "Points must be a positive number with at most two decimals.")];
  }
  return [];
}

/** الوتيرة: ثوانٍ لكل سؤال في المتوسط، وتحذير غير حاجب عند أقل من 45 (US-C7). */
export function testPace(durationMin: number, questionCount: number): { seconds_per_question: number | null; too_fast: boolean } {
  if (questionCount <= 0 || durationMin <= 0) return { seconds_per_question: null, too_fast: false };
  const seconds = (durationMin * 60) / questionCount;
  return { seconds_per_question: Math.round(seconds), too_fast: seconds < SECONDS_PER_QUESTION_MIN };
}

export function roundPoints(value: number): number {
  return Math.round(value * 100) / 100;
}
