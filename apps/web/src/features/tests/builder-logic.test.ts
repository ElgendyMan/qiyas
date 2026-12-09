import { describe, expect, it } from "vitest";
import type { BuilderRow, QuestionPick, RulesDraft } from "./builder-logic.js";
import {
  LOCKED_RULE_FIELDS,
  addRows,
  defaultRules,
  moveRow,
  parsePoints,
  refsOf,
  rowIndexOf,
  rowsFromTest,
  rowsIssues,
  rowsSig,
  rulesFromTest,
  rulesIssues,
  rulesRequest,
  rulesSig,
  totalPoints,
} from "./builder-logic.js";
import { snapshotOfShape, testDetail } from "../../testing/fixtures.js";

const fields = (issues: { field: string }[]) => issues.map((issue) => issue.field);
const snapshot = snapshotOfShape();

const row = (key: string, points: string, source: "bank" | "company" = "bank"): BuilderRow => ({ key: `${source}:${key}`, source, question_id: key, points, snapshot, frozen: false });

describe("صفوف الباني", () => {
  it("من تفاصيل الاختبار: مفتاح المصدر والمعرف، والدرجة نصًا، واللقطة المجمدة كما هي", () => {
    const test = testDetail({ status: "published" }, [
      { source: "company", id: "c1", points: 2, snapshot },
      { source: "bank", id: "b1", points: 1, snapshot },
    ]);
    const rows = rowsFromTest(test);
    expect(rows.map((item) => [item.key, item.points, item.frozen])).toEqual([
      ["company:c1", "2", true],
      ["bank:b1", "1", true],
    ]);
  });

  it("الإضافة تتجاهل المضاف مسبقًا والمكرر داخل التحديد، وتقف عند الحد الأقصى", () => {
    const picks: QuestionPick[] = [
      { source: "bank", question_id: "b1", snapshot },
      { source: "bank", question_id: "b2", snapshot },
      { source: "bank", question_id: "b2", snapshot },
      { source: "company", question_id: "b1", snapshot },
    ];
    const result = addRows([row("b1", "3")], picks);
    expect(result.added).toBe(2);
    expect(result.rows.map((item) => [item.key, item.points])).toEqual([
      ["bank:b1", "3"],
      ["bank:b2", "1"],
      ["company:b1", "1"],
    ]);
    // حد 100 سؤال: ما زاد على المتبقي يُترك
    const full = Array.from({ length: 99 }, (_, index) => row(`q${index}`, "1"));
    const limited = addRows(full, picks.slice(0, 3));
    expect(limited.rows).toHaveLength(100);
    expect(limited.added).toBe(1);
  });

  it("الدرجة: نص فارغ أو غير رقمي = null، وأخطاء الصفوف بأسماء حقول الخادم", () => {
    expect(parsePoints("")).toBeNull();
    expect(parsePoints("1.50")).toBe(1.5);
    expect(parsePoints("abc")).toBeNull();
    expect(fields(rowsIssues([row("a", "0"), row("b", "-1"), row("c", "1.005"), row("d", "2.5")]))).toEqual(["questions.0.points", "questions.1.points", "questions.2.points"]);
    expect(fields(rowsIssues([row("e", "")]))).toEqual(["questions.0.points"]);
    expect(fields(rowsIssues(Array.from({ length: 101 }, (_, index) => row(`q${index}`, "1"))))).toContain("questions");
  });

  it("البنية المرسلة: مصدر كل سؤال ودرجته مقربة، والمجموع بلا كسور عائمة", () => {
    const rows = [row("b1", "1.01"), row("b2", "0.1", "company"), row("b3", "0.2")];
    expect(refsOf(rows)).toEqual([
      { bank_question_id: "b1", points: 1.01 },
      { company_question_id: "b2", points: 0.1 },
      { bank_question_id: "b3", points: 0.2 },
    ]);
    expect(totalPoints(rows)).toBeCloseTo(1.31);
    expect(totalPoints([row("x", "")])).toBe(0);
  });

  it("إعادة الترتيب: من موضع إلى موضع، وخارج الحدود لا تغيير", () => {
    const keys = [0, 1, 2, 3];
    expect(moveRow(keys, 0, 2)).toEqual([1, 2, 0, 3]);
    expect(moveRow(keys, 3, 0)).toEqual([3, 0, 1, 2]);
    expect(moveRow(keys, 1, 1)).toBe(keys);
    expect(moveRow(keys, 0, 9)).toBe(keys);
    expect(moveRow(keys, -1, 2)).toBe(keys);
  });

  it("التوقيع يتغير بالترتيب والدرجة فقط (المسافات الطرفية لا تُحسب تعديلًا)", () => {
    expect(rowsSig([row("a", "1"), row("b", "2")])).not.toBe(rowsSig([row("b", "2"), row("a", "1")]));
    expect(rowsSig([row("a", "1"), row("b", " 2 ")])).toBe(rowsSig([row("a", "1"), row("b", "2")]));
  });

  it("فهرس الصف من اسم حقل خطأ الخادم", () => {
    expect(rowIndexOf("questions.3.points")).toBe(3);
    expect(rowIndexOf("questions")).toBeNull();
    expect(rowIndexOf("bank_question_id")).toBeNull();
  });
});

describe("قواعد الاختبار", () => {
  it("اختبار جديد: 30 دقيقة ونجاح 60% ومحاولة واحدة", () => {
    expect(defaultRules("عنوان", "")).toEqual({ title_ar: "عنوان", title_en: "", job_role: "", job_role_en: "", duration_min: "30", pass_threshold_pct: "60", attempts_allowed: "1", shuffle: false });
    expect(rulesIssues(defaultRules("عنوان", ""))).toEqual([]);
    expect(LOCKED_RULE_FIELDS).toEqual(["duration_min", "pass_threshold_pct", "attempts_allowed", "shuffle"]);
  });

  it("قيمة خارج المدى تُرفض فورًا: مدة 4 دقائق مثلًا، بنسبة النجاح 101، وبأربع محاولات", () => {
    const base = defaultRules("عنوان", "");
    const issue = (patch: Partial<RulesDraft>) => {
      const issues = rulesIssues({ ...base, ...patch });
      expect(issues).toHaveLength(1);
      return issues[0]!;
    };
    expect(issue({ duration_min: "4" })).toMatchObject({ field: "duration_min", message_ar: "المدة رقم صحيح من 5 إلى 180 دقيقة." });
    expect(issue({ duration_min: "181" })).toMatchObject({ field: "duration_min" });
    expect(issue({ duration_min: "7.5" })).toMatchObject({ field: "duration_min" });
    expect(issue({ pass_threshold_pct: "101" })).toMatchObject({ field: "pass_threshold_pct" });
    expect(issue({ pass_threshold_pct: "0" })).toMatchObject({ field: "pass_threshold_pct" });
    expect(issue({ attempts_allowed: "4" })).toMatchObject({ field: "attempts_allowed" });
    // حقل فُرغ: مطلوب
    expect(issue({ duration_min: " " })).toMatchObject({ field: "duration_min", message_en: "This field is required." });
  });

  it("العنوان بلغة واحدة على الأقل؛ ونقصهما خطأ على الحقلين", () => {
    expect(rulesIssues(defaultRules("", "Title"))).toEqual([]);
    const issues = rulesIssues(defaultRules("  ", ""));
    expect(fields(issues)).toEqual(["title_ar", "title_en"]);
    expect(issues[0]!.message_en).toMatch(/Arabic or English/);
    // عنوان أطول من 200 حرف
    expect(fields(rulesIssues(defaultRules("أ".repeat(201), "")))).toEqual(["title_ar"]);
  });

  it("جسم الطلب أرقام حقيقية ونص مقصوص، وnull عند بقاء خطأ (فلا يُرسل)", () => {
    const valid = { ...defaultRules("  عنوان ", " Title "), job_role: " مطوّر ", job_role_en: "", duration_min: "45", pass_threshold_pct: "70", attempts_allowed: "2", shuffle: true };
    expect(rulesRequest(valid)).toEqual({ title_ar: "عنوان", title_en: "Title", job_role: "مطوّر", job_role_en: null, duration_min: 45, pass_threshold_pct: 70, attempts_allowed: 2, shuffle: true });
    expect(rulesRequest({ ...valid, duration_min: "4" })).toBeNull();
    expect(rulesRequest({ ...valid, title_ar: "", title_en: "" })).toBeNull();
  });

  it("من اختبار محفوظ ذهابًا: القيم نصًا، والتوقيع يتغير بالمحتوى فقط", () => {
    const test = testDetail({ duration_min: 35, shuffle: true });
    const draft = rulesFromTest(test);
    expect(draft).toMatchObject({ duration_min: "35", pass_threshold_pct: "60", attempts_allowed: "1", shuffle: true, title_ar: "اختبار التجربة" });
    expect(rulesIssues(draft)).toEqual([]);
    expect(rulesSig(draft)).toBe(rulesSig({ ...draft, title_ar: " اختبار التجربة " }));
    expect(rulesSig(draft)).not.toBe(rulesSig({ ...draft, pass_threshold_pct: "61" }));
  });
});
