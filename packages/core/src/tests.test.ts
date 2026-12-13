import type { FieldIssue } from "@qiyas/contracts";
import { describe, expect, it } from "vitest";
import {
  MAX_TEST_QUESTIONS,
  POINTS_MAX,
  roundPoints,
  SECONDS_PER_QUESTION_MIN,
  testPace,
  validatePoints,
  validateTestRules,
} from "./tests.js";

const validRules = { title_ar: "مهندس واجهات", title_en: "Frontend engineer", duration_min: 35, pass_threshold_pct: 60, attempts_allowed: 1, shuffle: true };
const REQUIRED = ["title", "duration_min", "pass_threshold_pct", "attempts_allowed"];
const fields = (issues: FieldIssue[]) => issues.map((item) => item.field);
const issueAt = (issues: FieldIssue[], field: string) => issues.find((item) => item.field === field);

describe("قواعد الاختبار (US-C7)", () => {
  it("قواعد صحيحة بلا أخطاء، وحدودها ثابتة كما في المواصفات", () => {
    expect(validateTestRules(validRules, REQUIRED)).toEqual([]);
    // الحدود نفسها
    expect(validateTestRules({ ...validRules, duration_min: 5, pass_threshold_pct: 1, attempts_allowed: 3 }, REQUIRED)).toEqual([]);
    expect(validateTestRules({ ...validRules, duration_min: 180, pass_threshold_pct: 100, attempts_allowed: 1 }, REQUIRED)).toEqual([]);
    expect(SECONDS_PER_QUESTION_MIN).toBe(45);
    expect(MAX_TEST_QUESTIONS).toBe(100);
  });

  it("المدة من 5 إلى 180 دقيقة — الرسالة عند الحقل نفسه", () => {
    for (const value of [4, 181, 2.5, "30", NaN]) {
      const issue = issueAt(validateTestRules({ ...validRules, duration_min: value }, REQUIRED), "duration_min");
      expect(issue, `value=${String(value)}`).toBeTruthy();
      expect(issue?.message_ar).toMatch(/5 إلى 180/);
      expect(issue?.message_en).toMatch(/from 5 to 180/i);
    }
    expect(issueAt(validateTestRules({ ...validRules, duration_min: 181 }, REQUIRED), "pass_threshold_pct")).toBeUndefined();
  });

  it("درجة النجاح نسبة من 1 إلى 100", () => {
    for (const value of [0, 101, 60.5, "60"]) {
      expect(issueAt(validateTestRules({ ...validRules, pass_threshold_pct: value }, REQUIRED), "pass_threshold_pct")?.message_ar).toMatch(/1 إلى 100/);
    }
  });

  it("المحاولات من 1 إلى 3", () => {
    for (const value of [0, 4, 1.5]) {
      expect(issueAt(validateTestRules({ ...validRules, attempts_allowed: value }, REQUIRED), "attempts_allowed")?.message_en).toMatch(/from 1 to 3/i);
    }
  });

  it("عنوان بلغة واحدة على الأقل مطلوب، وبلغة واحدة مسموح", () => {
    expect(validateTestRules({ ...validRules, title_en: null }, REQUIRED)).toEqual([]);
    const missing = validateTestRules({ ...validRules, title_ar: null, title_en: " " }, REQUIRED);
    expect(fields(missing)).toEqual(["title_ar", "title_en"]);
    expect(issueAt(missing, "title_en")?.message_ar).toMatch(/عنوانًا/);
    // بلا عنوان أصلًا: الحقول الثلاثة العددية المطلوبة تُبلَّغ بأسمائها، والعنوان بحرفيه — ولا حقل باسم title
    expect(new Set(fields(validateTestRules({}, REQUIRED)))).toEqual(
      new Set(["title_ar", "title_en", "duration_min", "pass_threshold_pct", "attempts_allowed"]),
    );
  });

  it("مفتاح الخلط قيمة منطقية", () => {
    expect(validateTestRules({ ...validRules, shuffle: false }, REQUIRED)).toEqual([]);
    expect(fields(validateTestRules({ ...validRules, shuffle: "yes" }, REQUIRED))).toEqual(["shuffle"]);
    // عنوان أطول من الحد
    expect(fields(validateTestRules({ ...validRules, title_ar: "أ".repeat(201) }, REQUIRED))).toEqual(["title_ar"]);
  });

  it("كل رسالة خطأ بلغتين", () => {
    const issues = validateTestRules({ duration_min: 0, pass_threshold_pct: 500, attempts_allowed: 9, title_ar: null, title_en: null, shuffle: 1 }, REQUIRED);
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue.message_ar.trim().length).toBeGreaterThan(0);
      expect(issue.message_en.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("درجات الأسئلة", () => {
  it("درجة موجبة بمنزلتين عشريتين على الأكثر", () => {
    for (const value of [1, 2.5, 0.01, 9999.99]) expect(validatePoints(value, "questions.0.points")).toEqual([]);
    for (const value of [0, -1, 1.234, 10000, "2", NaN, Infinity, null, undefined]) {
      const issues = validatePoints(value, "questions.0.points");
      expect(issues.length, `value=${String(value)}`).toBe(1);
      expect(issues[0].field).toBe("questions.0.points");
      expect(issues[0].message_ar).toMatch(/موجب/);
    }
    expect(POINTS_MAX).toBe(9999.99);
    expect(roundPoints(1.005)).toBe(1); // القص إلى منزلتين (تمثيل الأعداد العشرية)
    expect(roundPoints(1.239)).toBe(1.24);
  });
});

describe("وتيرة الاختبار: تحذير غير حاجب تحت 45 ثانية للسؤال", () => {
  it("ثوانٍ لكل سؤال في المتوسط، والحد نفسه لا يُحذَّر", () => {
    expect(testPace(35, 20)).toEqual({ seconds_per_question: 105, too_fast: false });
    expect(testPace(15, 20)).toEqual({ seconds_per_question: 45, too_fast: false });
    expect(testPace(14, 20)).toEqual({ seconds_per_question: 42, too_fast: true });
    expect(testPace(5, 10)).toEqual({ seconds_per_question: 30, too_fast: true });
  });

  it("بلا أسئلة أو بلا مدة لا تُحسب وتيرة ولا تحذير", () => {
    expect(testPace(30, 0)).toEqual({ seconds_per_question: null, too_fast: false });
    expect(testPace(0, 10)).toEqual({ seconds_per_question: null, too_fast: false });
  });
});
