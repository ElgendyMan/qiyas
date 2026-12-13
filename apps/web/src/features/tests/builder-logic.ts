/** منطق الباني (US-C6 وUS-C7): صفوف الأسئلة ودرجاتها وترتيبها، ومسودة القواعد وتحققها الفوري — كله نقدي وقابل للاختبار. */

import type { FieldIssue, QuestionSnapshot, TestDetail, TestQuestionRef, UpdateTestRequest } from "@qiyas/contracts";
import { MAX_TEST_QUESTIONS, roundPoints, TEST_REQUIRED_RULES, validatePoints, validateTestRules } from "@qiyas/core/tests";

/** سطر سؤال في الباني: الدرجة نص كما كتبها المستخدم حتى لا يبتلع الحقل أصفاره العشرية أثناء الكتابة. */
export interface BuilderRow {
  /** `${source}:${question_id}` — مفتاح ثابت لا يتغير بالترتيب. */
  key: string;
  source: "bank" | "company";
  question_id: string;
  points: string;
  snapshot: QuestionSnapshot;
  frozen: boolean;
}

/** سؤال مختار من الملتقط (بنك أو أسئلة الشركة). */
export interface QuestionPick {
  source: "bank" | "company";
  question_id: string;
  snapshot: QuestionSnapshot;
}

export const rowKey = (source: "bank" | "company", question_id: string): string => `${source}:${question_id}`;

export function rowsFromTest(test: TestDetail): BuilderRow[] {
  return test.questions.map((item) => ({
    key: rowKey(item.source, item.question_id),
    source: item.source,
    question_id: item.question_id,
    points: String(item.points),
    snapshot: item.question,
    frozen: item.frozen,
  }));
}

/** إضافة أسئلة مختارة بعد آخر الصفوف: ما ليس مضافًا مسبقًا، بدرجة 1، دون تجاوز الحد الأقصى. */
export function addRows(rows: BuilderRow[], picks: QuestionPick[]): { rows: BuilderRow[]; added: number } {
  const have = new Set(rows.map((row) => row.key));
  const fresh: BuilderRow[] = [];
  for (const pick of picks) {
    const key = rowKey(pick.source, pick.question_id);
    if (have.has(key)) continue;
    have.add(key);
    if (fresh.length + rows.length >= MAX_TEST_QUESTIONS) break;
    fresh.push({ key, source: pick.source, question_id: pick.question_id, points: "1", snapshot: pick.snapshot, frozen: false });
  }
  return { rows: [...rows, ...fresh], added: fresh.length };
}

/** الدرجة من ما كتبه المستخدم: رقم، أو null للفراغ وغير الرقمي (فتظهر رسالة الخادم نفسها). */
export function parsePoints(value: string): number | null {
  if (value.trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** أخطاء البنية بأسماء حقول الخادم (questions.N.points) حتى تُعرض رسالة الخادم والرسالة المحلية مكانًا واحدًا. */
export function rowsIssues(rows: BuilderRow[]): FieldIssue[] {
  const issues: FieldIssue[] = [];
  rows.forEach((row, index) => issues.push(...validatePoints(parsePoints(row.points), `questions.${index}.points`)));
  if (rows.length > MAX_TEST_QUESTIONS) {
    issues.push({ field: "questions", message_ar: `الحد الأقصى ${MAX_TEST_QUESTIONS} سؤال في الاختبار.`, message_en: `The maximum is ${MAX_TEST_QUESTIONS} questions per test.` });
  }
  return issues;
}

/** البنية كما تُرسل: مصدر كل سؤال ودرجته مقربة إلى منزلتين — لا تُستدعى إلا بلا أخطاء صفوف. */
export function refsOf(rows: BuilderRow[]): TestQuestionRef[] {
  return rows.map((row) => {
    const points = roundPoints(parsePoints(row.points) ?? 0);
    return row.source === "bank" ? { bank_question_id: row.question_id, points } : { company_question_id: row.question_id, points };
  });
}

export function totalPoints(rows: BuilderRow[]): number {
  return roundPoints(rows.reduce((sum, row) => sum + (parsePoints(row.points) ?? 0), 0));
}

/** نقل صف من موضع إلى آخر (سحب وإفلات): يُحذف من مصدره ثم يُدرج في هدفه. */
export function moveRow<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length || to < 0 || to >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export interface RulesDraft {
  title_ar: string;
  title_en: string;
  job_role: string;
  job_role_en: string;
  duration_min: string;
  pass_threshold_pct: string;
  attempts_allowed: string;
  shuffle: boolean;
}

export type RuleField = keyof RulesDraft;

/** القواعد المجمّدة بعد أول محاولة (يغيّرها يغيّر عدالة التقييم): المدة والنجاح والمحاولات والخلط. */
export const LOCKED_RULE_FIELDS: readonly RuleField[] = ["duration_min", "pass_threshold_pct", "attempts_allowed", "shuffle"];
export { MAX_TEST_QUESTIONS };

/** قواعد اختبار جديد: العنوان الذي كتبه المستخدم وقيم النظام الافتراضية (30 دقيقة، نجاح 60%، محاولة واحدة). */
export function defaultRules(title_ar: string, title_en: string): RulesDraft {
  return { title_ar, title_en, job_role: "", job_role_en: "", duration_min: "30", pass_threshold_pct: "60", attempts_allowed: "1", shuffle: false };
}

export function rulesFromTest(test: TestDetail): RulesDraft {
  return {
    title_ar: test.title_ar ?? "",
    title_en: test.title_en ?? "",
    job_role: test.job_role ?? "",
    job_role_en: test.job_role_en ?? "",
    duration_min: String(test.duration_min),
    pass_threshold_pct: String(test.pass_threshold_pct),
    attempts_allowed: String(test.attempts_allowed),
    shuffle: test.shuffle,
  };
}

const clean = (value: string): string | null => value.trim() || null;
const num = (value: string): number | null => (value.trim() === "" ? null : Number(value));

/** القواعد بصيغتها التي يفحصها المنطق المشترك: النص مقصوصًا أو null، والرقم رقمًا أو null إن فُرغ حقه. */
export function rulesPayload(draft: RulesDraft): Record<string, unknown> {
  return {
    title_ar: clean(draft.title_ar),
    title_en: clean(draft.title_en),
    job_role: clean(draft.job_role),
    job_role_en: clean(draft.job_role_en),
    duration_min: num(draft.duration_min),
    pass_threshold_pct: num(draft.pass_threshold_pct),
    attempts_allowed: num(draft.attempts_allowed),
    shuffle: draft.shuffle,
  };
}

/** أخطاء القواعد بقواعد الخادم نفسها — تُعرض عند الحقل فورًا. */
export function rulesIssues(draft: RulesDraft): FieldIssue[] {
  return validateTestRules(rulesPayload(draft), TEST_REQUIRED_RULES);
}

/** جسم طلب القواعد كاملًا، أو null إن بقي خطأ (لا يُرسل إلا ما يمر على التحقق نفسه). */
export function rulesRequest(draft: RulesDraft): UpdateTestRequest | null {
  if (rulesIssues(draft).length > 0) return null;
  return {
    title_ar: clean(draft.title_ar),
    title_en: clean(draft.title_en),
    job_role: clean(draft.job_role),
    job_role_en: clean(draft.job_role_en),
    duration_min: Number(draft.duration_min),
    pass_threshold_pct: Number(draft.pass_threshold_pct),
    attempts_allowed: Number(draft.attempts_allowed),
    shuffle: draft.shuffle,
  };
}

/** فهرس الصف الذي يخصه خطأ الخادم (questions.N.points)، أو null لما عداه. */
export function rowIndexOf(field: string): number | null {
  const match = /^questions\.(\d+)\./.exec(field);
  return match ? Number(match[1]) : null;
}

/** توقيع حالة (نص ثابت يتغير بتغير المحتوى فقط): يُقارن به المحفوظ لمعرفة ما بقي دون حفظ. */
export function rulesSig(draft: RulesDraft): string {
  return JSON.stringify(rulesPayload(draft));
}

export function rowsSig(rows: BuilderRow[]): string {
  return JSON.stringify(rows.map((row) => [row.key, row.points.trim()]));
}
