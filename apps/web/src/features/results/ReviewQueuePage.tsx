/** طابور مراجعة الإجابات المقالية (US-C13): المعلَّق أقدمه أولًا، والمصحح يمنح الدرجة كاملة أو جزءًا، ودرجة المحاولة تتحول من مبدئية إلى نهائية بعد آخر مقالي (القاعدة 6 والبند 8). */

import type { ReviewGradeResponse, ReviewQueueItem } from "@qiyas/contracts";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { resultsApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatDateTime } from "../../shared/format.js";
import { Loading } from "../../shared/ui/Loading.js";

const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

/** نتيجة تصحيح ظاهرة لحظة حفظه: مبدئية إلى أن يكتمل آخر مقالي. */
interface Graded {
  answerId: string;
  body: ReviewGradeResponse;
}

export function ReviewQueuePage() {
  const { t, lang } = useI18n();
  const [items, setItems] = useState<ReviewQueueItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [grades, setGrades] = useState<Record<string, string>>({});
  const [graded, setGraded] = useState<Graded[]>([]);
  const [busy, setBusy] = useState("");
  const [gradeError, setGradeError] = useState("");

  const load = useCallback(async () => {
    try {
      setItems(await resultsApi.queue());
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) return <ErrorBanner error={error} />;
  if (items === null) return <Loading className="py-2" />;

  const text = (ar: string | null, en: string | null) => (lang === "ar" ? ar ?? en : en ?? ar);

  async function grade(item: ReviewQueueItem) {
    const value = Number(grades[item.answer_id]);
    if (!Number.isFinite(value) || value < 0 || value > item.points || Math.round(value * 100) / 100 !== value) {
      setGradeError(t("reviews.gradeRange", { points: item.points }));
      return;
    }
    setGradeError("");
    setBusy(item.answer_id);
    setError(null);
    try {
      const body = await resultsApi.grade(item.answer_id, value);
      setItems((current) => (current ?? []).filter((row) => row.answer_id !== item.answer_id));
      setGraded((current) => [{ answerId: item.answer_id, body }, ...current]);
    } catch (caught) {
      setError(caught);
      await load();
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="w-full max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-sky-800">{t("reviews.title")}</h1>
        <button type="button" onClick={() => void load()} className={BUTTON}>
          {t("reviews.refresh")}
        </button>
      </div>
      {error !== null && <ErrorBanner error={error} />}
      {gradeError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{gradeError}</p>}

      {graded.map((entry) => (
        <p key={entry.answerId} role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">
          {entry.body.final
            ? t("reviews.becameFinal", { score: entry.body.score_pct ?? entry.body.auto_score_pct, passed: entry.body.passed ? t("results.passed") : t("results.failed") })
            : t("reviews.stillProvisional", { score: entry.body.auto_score_pct })}
        </p>
      ))}

      {items.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-500">{t("reviews.empty")}</p>}

      {items.map((item) => (
        <article key={item.answer_id} className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-bold">{text(item.question_title_ar, item.question_title_en)}</h2>
            <p className="text-xs text-slate-400">{formatDateTime(item.submitted_at ?? new Date().toISOString(), lang)}</p>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {item.candidate_name} — {text(item.test_title_ar, item.test_title_en)}
          </p>
          <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm" dir="auto">
            {item.essay_text}
          </p>
          <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => event.preventDefault()}>
            <label className="flex flex-col gap-1 text-sm">
              <span>
                {t("reviews.grade")} ({t("reviews.outOf", { points: item.points })})
              </span>
              <input
                type="number"
                min={0}
                max={item.points}
                step={0.25}
                inputMode="decimal"
                value={grades[item.answer_id] ?? ""}
                onChange={(event) => setGrades((current) => ({ ...current, [item.answer_id]: event.target.value }))}
                className="w-28 rounded-lg border border-slate-300 px-2 py-1.5"
              />
            </label>
            <button type="button" disabled={busy === item.answer_id} onClick={() => void grade(item)} className={PRIMARY}>
              {t("reviews.save")}
            </button>
          </form>
        </article>
      ))}
    </div>
  );
}
