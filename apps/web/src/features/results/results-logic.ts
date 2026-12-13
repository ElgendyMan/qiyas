/** منطق صفحة النتائج (US-C11 وUS-C14): العدادات والفرز والفلترة والوقت المتبقي من وقت الخادم، وتصدير CSV بترميز UTF-8 مع BOM. */

import type { ComparisonRow, PipelineStage } from "@qiyas/contracts";
import { csvNumber, toCsv } from "@qiyas/core/csv";

/** مفاتيح الفرز بالنقر على رأس العمود؛ الافتراضي الدرجة تنازليًا. */
export type SortKey = "name" | "score" | "stage" | "submitted" | "switches";
export type SortDir = "asc" | "desc";

/** عدادات لوحة المتابعة: لم يبدأ / جارٍ / أنهى — المتقدم ذو المحاولة الجارية بعد محاولة مكتملة يُعدّ في الجاري والمنهي معًا. */
export function countersOf(rows: readonly ComparisonRow[]): { notStarted: number; running: number; finished: number } {
  return {
    notStarted: rows.filter((row) => row.attempt.id === null && row.in_progress === null).length,
    running: rows.filter((row) => row.in_progress !== null).length,
    finished: rows.filter((row) => row.attempt.id !== null).length,
  };
}

const STAGE_ORDER: readonly PipelineStage[] = ["new", "tested", "interview", "accepted", "rejected"];
const scoreOf = (row: ComparisonRow): number => (row.attempt.score_pct ?? row.attempt.auto_score_pct ?? -1);

export function sortRows(rows: readonly ComparisonRow[], key: SortKey, dir: SortDir): ComparisonRow[] {
  const factor = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    switch (key) {
      case "name":
        return factor * a.candidate.name.localeCompare(b.candidate.name, "ar");
      case "stage":
        return factor * (STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage));
      case "submitted":
        return factor * (Date.parse(a.attempt.submitted_at ?? "") - Date.parse(b.attempt.submitted_at ?? ""));
      case "switches":
        return factor * (a.tab_switches - b.tab_switches);
      default:
        return factor * (scoreOf(a) - scoreOf(b));
    }
  });
}

export interface ComparisonFilter {
  passingOnly: boolean;
  stage: PipelineStage | "";
}

export function filterRows(rows: readonly ComparisonRow[], filter: ComparisonFilter): ComparisonRow[] {
  return rows.filter((row) => {
    if (filter.passingOnly && row.attempt.passed !== true) return false;
    if (filter.stage && row.stage !== filter.stage) return false;
    return true;
  });
}

/** الوقت المتبقي بالثواني من وقت الخادم: انحراف ساعة العميل يقاس من ترويسة وقت الخادم عند كل تحديث. */
export function remainingSeconds(expiresAt: string, clockOffsetMs: number, now: number): number {
  return Math.max(0, Math.floor((Date.parse(expiresAt) - (now + clockOffsetMs)) / 1000));
}

/** صيغة العدّاد: 12:34 بلا أرقام ساعات كبيرة. */
export function clockOf(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** نصوص تصدير CSV — تُمرَّر من الصفحة بلغة الواجهة. */
export interface CsvLabels {
  headers: readonly string[];
  final: string;
  provisional: string;
  noAttempt: string;
  passed: string;
  failed: string;
  pending: string;
}

/** ملف المقارنة كاملًا: BOM ثم صف العناوين ثم سطر لكل متقدم (البند 9: يفتح سليمًا في Excel). */
export function comparisonCsv(
  rows: readonly ComparisonRow[],
  labels: CsvLabels,
  stageLabel: (stage: PipelineStage) => string,
  formatDate: (iso: string | null) => string,
): string {
  return toCsv(
    labels.headers,
    rows.map((row) => [
      row.candidate.name,
      row.candidate.email,
      row.attempt.score_pct !== null ? csvNumber(row.attempt.score_pct) : row.attempt.auto_score_pct !== null ? csvNumber(row.attempt.auto_score_pct) : "",
      row.attempt.id === null ? labels.noAttempt : row.attempt.final ? labels.final : labels.provisional,
      row.attempt.passed === null ? (row.attempt.id === null ? "" : labels.pending) : row.attempt.passed ? labels.passed : labels.failed,
      stageLabel(row.stage),
      formatDate(row.attempt.submitted_at),
      row.tab_switches,
    ]),
  );
}
