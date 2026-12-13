/** منطق صفحة النتائج (US-C11 وUS-C14): العدادات والفرز والفلترة والوقت المتبقي وتصدير CSV بالـBOM. */

import type { ComparisonRow } from "@qiyas/contracts";
import { CSV_BOM } from "@qiyas/core/csv";
import { describe, expect, it } from "vitest";
import { clockOf, comparisonCsv, countersOf, filterRows, remainingSeconds, sortRows } from "./results-logic.js";

const row = (over: Partial<ComparisonRow> & { email: string }): ComparisonRow => ({
  candidate: { id: `id-${over.email}`, name: over.candidate?.name ?? over.email, email: over.email },
  stage: over.stage ?? "new",
  attempt: over.attempt ?? { id: null, attempt_no: null, status: null, score_pct: null, auto_score_pct: null, passed: null, final: false, submitted_at: null },
  in_progress: over.in_progress ?? null,
  tab_switches: over.tab_switches ?? 0,
});

const finished = (email: string, score: number, passed: boolean, submittedAt = "2026-12-01T10:00:00Z", switches = 0): ComparisonRow =>
  row({
    email,
    stage: "interview",
    attempt: { id: `a-${email}`, attempt_no: 1, status: "graded", score_pct: score, auto_score_pct: null, passed, final: true, submitted_at: submittedAt },
    tab_switches: switches,
  });

describe("عدادات لوحة المتابعة", () => {
  it("لم يبدأ / جارٍ / أنهى — ومن له محاولة مكتملة وجارية معًا يُعدّ في الاثنين", () => {
    const rows = [
      row({ email: "quiet@example.com" }),
      finished("done@example.com", 82, true),
      row({ email: "running@example.com", in_progress: { id: "r1", attempt_no: 1, started_at: "2026-12-01T09:00:00Z", expires_at: "2026-12-01T09:30:00Z" } }),
      row({
        email: "both@example.com",
        attempt: { id: "a-both", attempt_no: 1, status: "graded", score_pct: 50, auto_score_pct: null, passed: false, final: true, submitted_at: "2026-12-01T09:05:00Z" },
        in_progress: { id: "r2", attempt_no: 2, started_at: "2026-12-01T09:05:00Z", expires_at: "2026-12-01T09:35:00Z" },
      }),
    ];
    expect(countersOf(rows)).toEqual({ notStarted: 1, running: 2, finished: 2 });
  });
});

describe("الفرز والفلترة", () => {
  it("الافتراضي الدرجة تنازليًا (المبدئية تدخل الفرز)، والنقر يقلب الاتجاه لكل عمود", () => {
    const rows = [row({ email: "a@x.com", attempt: { id: "a", attempt_no: 1, status: "submitted", score_pct: null, auto_score_pct: 66.67, passed: null, final: false, submitted_at: null } }), finished("b@x.com", 90, true), finished("c@x.com", 40, false)];
    expect(sortRows(rows, "score", "desc").map((item) => item.candidate.email)).toEqual(["b@x.com", "a@x.com", "c@x.com"]);
    expect(sortRows(rows, "score", "asc").map((item) => item.candidate.email)).toEqual(["c@x.com", "a@x.com", "b@x.com"]);
    expect(sortRows(rows, "name", "asc").map((item) => item.candidate.email)).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
    expect(sortRows([...rows, row({ email: "z@x.com" })], "score", "desc").at(-1)?.candidate.email).toBe("z@x.com");
  });

  it("«الناجحون فقط» وفلتر المرحلة يعملان معًا", () => {
    const rows = [finished("p1@x.com", 90, true), finished("f1@x.com", 40, false), row({ email: "n@x.com", stage: "new" })];
    expect(filterRows(rows, { passingOnly: true, stage: "" }).map((item) => item.candidate.email)).toEqual(["p1@x.com"]);
    expect(filterRows(rows, { passingOnly: false, stage: "new" }).map((item) => item.candidate.email)).toEqual(["n@x.com"]);
    expect(filterRows(rows, { passingOnly: true, stage: "interview" })).toHaveLength(1);
  });
});

describe("الوقت المتبقي", () => {
  it("يحسب من وقت الخادم مع انحراف ساعة العميل، ولا ينزل تحت الصفر، وصياغته MM:SS", () => {
    const expires = Date.parse("2026-12-01T10:00:00Z");
    expect(remainingSeconds("2026-12-01T10:00:00Z", 0, expires - 90_000)).toBe(90);
    // ساعة العميل متأخرة دقيقة: الانحراف يعيدها إلى وقت الخادم
    expect(remainingSeconds("2026-12-01T10:00:00Z", 60_000, expires - 120_000)).toBe(60);
    expect(remainingSeconds("2026-12-01T10:00:00Z", 0, expires + 5_000)).toBe(0);
    expect(clockOf(754)).toBe("12:34");
    expect(clockOf(5)).toBe("00:05");
  });
});

describe("تصدير CSV", () => {
  it("BOM في أوله والصفوف بصياغة الأعمدة الثمانية (البند 9)", () => {
    const csv = comparisonCsv(
      [finished("p1@x.com", 90.125, true, "2026-12-01T10:40:11Z", 3), row({ email: "n@x.com" })],
      {
        headers: ["الاسم", "البريد", "الدرجة %", "حالة الدرجة", "النتيجة", "المرحلة", "وقت التسليم", "مغادرات الصفحة"],
        final: "نهائية",
        provisional: "مبدئية",
        noAttempt: "لم يخضع بعد",
        passed: "ناجح",
        failed: "راسب",
        pending: "بانتظار",
      },
      (stage) => (stage === "interview" ? "مقابلة" : "جديد"),
      (iso) => iso ?? "",
    );
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toContain("p1@x.com,90.13,نهائية,ناجح,مقابلة,2026-12-01T10:40:11Z,3");
    expect(csv).toContain("n@x.com,,لم يخضع بعد,,جديد,,0");
  });
});
