/**
 * صفحة النتائج والمتابعة (US-C11 وUS-C14): عدادات تتحدث كل 30 ثانية، ووقت متبقٍ تقديريًا لكل محاولة
 * جارية بتحديث دقيقة بدقيقة من وقت الخادم، وجدول مقارنة بالفرز بالنقر والفلترة وتصدير CSV بترميز
 * UTF-8 مع BOM، وكتم إشعارات الاختبار للعضو الحالي.
 */

import type { ComparisonRow, PipelineStage, TestDetail } from "@qiyas/contracts";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { resultsApi, testApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatDateTime } from "../../shared/format.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Loading } from "../../shared/ui/Loading.js";
import { navigate } from "../../shared/useHashRoute.js";
import { clockOf, comparisonCsv, countersOf, filterRows, remainingSeconds, type SortDir, type SortKey, sortRows } from "./results-logic.js";

const REFRESH_MS = 30_000;
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const STAGES: readonly PipelineStage[] = ["new", "tested", "interview", "accepted", "rejected"];
const TONE = { new: "slate", tested: "sky", interview: "amber", accepted: "green", rejected: "red" } as const;
const RESULT_TONE = { final: "green", provisional: "amber", none: "slate" } as const;

export function ResultsPage({ id, role }: { id: string; role: "owner" | "hr" }) {
  const { t, lang } = useI18n();
  const [rows, setRows] = useState<ComparisonRow[] | null>(null);
  const [test, setTest] = useState<TestDetail | null>(null);
  const [muted, setMuted] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "score", dir: "desc" });
  const [passingOnly, setPassingOnly] = useState(false);
  const [stage, setStage] = useState<PipelineStage | "">("");
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async () => {
    try {
      const [comparison, detail] = await Promise.all([resultsApi.comparison(id), testApi.get(id).catch(() => null)]);
      if (!alive.current) return;
      setRows(comparison.rows);
      setMuted(comparison.muted);
      setClockOffset(Date.parse(comparison.serverTime) - Date.now());
      setTest(detail);
      setNow(Date.now());
      setLoadedAt(new Date());
      setError(null);
    } catch (caught) {
      if (alive.current) setError(caught);
    }
  }, [id]);

  useEffect(() => {
    alive.current = true;
    void load();
    // العدادات تتحدث تلقائيًا كل 30 ثانية (US-C11)، وتحديث «الآن» معها يجعل الوقت المتبقي دقيقة بدقيقة
    const timer = window.setInterval(() => {
      void load();
    }, REFRESH_MS);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
    };
  }, [load]);

  const counters = useMemo(() => countersOf(rows ?? []), [rows]);
  const visible = useMemo(() => sortRows(filterRows(rows ?? [], { passingOnly, stage }), sort.key, sort.dir), [rows, passingOnly, stage, sort]);

  const stageLabel = (value: PipelineStage) => t(`results.stage.${value}`);
  const head = (key: SortKey, label: string): ReactNode => (
    <th key={key} aria-sort={sort.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => setSort((current) => (current.key === key ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }))}
        className="flex w-full items-center gap-1"
      >
        {label}
        <span aria-hidden>{sort.key === key ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  async function toggleMute() {
    try {
      const next = !muted;
      setMuted(next);
      await resultsApi.setMute(id, next);
      setNotice(t(next ? "results.muted" : "results.unmuted"));
    } catch (caught) {
      setMuted((current) => !current);
      setError(caught);
    }
  }

  function exportCsv() {
    const csv = comparisonCsv(
      visible,
      {
        headers: [t("results.csv.name"), t("results.csv.email"), t("results.csv.score"), t("results.csv.scoreState"), t("results.csv.result"), t("results.csv.stage"), t("results.csv.submitted"), t("results.csv.switches")],
        final: t("results.final"),
        provisional: t("results.provisional"),
        noAttempt: t("results.noAttempt"),
        passed: t("results.passed"),
        failed: t("results.failed"),
        pending: t("results.pending"),
      },
      stageLabel,
      (iso) => (iso ? formatDateTime(iso, lang) : ""),
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${id}-candidates.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function deleteTest() {
    if (!test) return;
    try {
      await testApi.remove(id);
      navigate("/tests");
    } catch (caught) {
      setError(caught);
    } finally {
      setConfirmDelete(false);
    }
  }

  if (rows === null && error !== null) return <ErrorBanner error={error} />;
  if (rows === null) return <Loading className="py-2" />;

  const title = lang === "ar" ? test?.title_ar ?? test?.title_en : test?.title_en ?? test?.title_ar;

  return (
    <div className="w-full max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-sky-800">{t("results.title")}</h1>
          <p className="text-sm text-slate-500">{title ?? ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void load()} className={BUTTON}>
            {t("results.refresh")}
          </button>
          <button type="button" onClick={() => void toggleMute()} className={BUTTON}>
            {muted ? t("results.unmuteAction") : t("results.muteAction")}
          </button>
          <button type="button" onClick={exportCsv} className={PRIMARY}>
            {t("results.exportCsv")}
          </button>
        </div>
      </div>

      {error !== null && <ErrorBanner error={error} />}
      {notice && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{notice}</p>}

      <section aria-label={t("results.counters")} className="grid grid-cols-3 gap-3 text-center">
        {(
          [
            ["notStarted", counters.notStarted],
            ["running", counters.running],
            ["finished", counters.finished],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-2xl font-bold text-sky-800" data-testid={`counter-${key}`}>{value}</p>
            <p className="text-sm text-slate-500">{t(`results.counter.${key}`)}</p>
          </div>
        ))}
      </section>
      <p className="text-xs text-slate-400">{t("results.updatedAt")}: {loadedAt ? formatDateTime(loadedAt.toISOString(), lang) : "—"}</p>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={passingOnly} onChange={(event) => setPassingOnly(event.target.checked)} />
          {t("results.passingOnly")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span>{t("results.stageFilter")}</span>
          <select value={stage} onChange={(event) => setStage(event.target.value as PipelineStage | "")} className="rounded-lg border border-slate-300 px-2 py-1.5">
            <option value="">{t("results.allStages")}</option>
            {STAGES.map((item) => (
              <option key={item} value={item}>
                {stageLabel(item)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-start text-slate-500">
              {head("name", t("results.csv.name"))}
              {head("score", t("results.csv.score"))}
              {head("stage", t("results.csv.stage"))}
              {head("submitted", t("results.csv.submitted"))}
              {head("switches", t("results.csv.switches"))}
              <th scope="col">{t("results.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const state = row.attempt.id === null ? "none" : row.attempt.final ? "final" : "provisional";
              const left = row.in_progress ? clockOf(remainingSeconds(row.in_progress.expires_at, clockOffset, now)) : null;
              return (
                <tr key={row.candidate.id} className="border-b border-slate-100">
                  <td className="py-2">
                    <p className="font-medium">{row.candidate.name}</p>
                    <p className="text-xs text-slate-400" dir="ltr">{row.candidate.email}</p>
                  </td>
                  <td className="py-2">
                    {state === "none" ? (
                      <span className="text-slate-400">{t("results.noAttempt")}</span>
                    ) : (
                      <p className="flex items-center gap-2">
                        <span className="font-bold">{row.attempt.score_pct ?? row.attempt.auto_score_pct}%</span>
                        <Badge tone={RESULT_TONE[state]}>{state === "final" ? t("results.final") : t("results.provisional")}</Badge>
                        {row.attempt.passed !== null && <Badge tone={row.attempt.passed ? "green" : "red"}>{row.attempt.passed ? t("results.passed") : t("results.failed")}</Badge>}
                      </p>
                    )}
                    {left !== null && (
                      <p className="mt-1 text-xs text-sky-700">
                        {t("results.running", { no: row.in_progress!.attempt_no })} — {t("results.remaining")}: {left}
                      </p>
                    )}
                  </td>
                  <td className="py-2">
                    <Badge tone={TONE[row.stage]}>{stageLabel(row.stage)}</Badge>
                  </td>
                  <td className="py-2 text-slate-600">{row.attempt.submitted_at ? formatDateTime(row.attempt.submitted_at, lang) : "—"}</td>
                  <td className="py-2 text-slate-600">{row.tab_switches}</td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-2">
                      {row.attempt.id && (
                        <button type="button" className={BUTTON} onClick={() => navigate(`/attempts/${row.attempt.id}/report`)}>
                          {t("results.report")}
                        </button>
                      )}
                      <button type="button" className={BUTTON} onClick={() => navigate(`/candidates/${row.candidate.id}`)}>
                        {t("results.profile")}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="py-4 text-center text-sm text-slate-400">{t("results.empty")}</p>}
      </div>

      {role === "owner" && test?.status === "archived" && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-800">{t("results.deleteZone")}</p>
          <button type="button" onClick={() => setConfirmDelete(true)} className="mt-2 rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100">
            {t("results.deleteTest")}
          </button>
        </div>
      )}

      {confirmDelete ? (
        <ConfirmDialog
          body={t("results.deleteConfirm", { title: title ?? "" })}
          confirmLabel={t("common.delete")}
          onConfirm={() => void deleteTest()}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  );
}
