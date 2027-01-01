/** تقرير المتقدم (US-C12): الدرجة وقرارها، وتفصيل سؤالًا بسؤال مع الإجابة الصحيحة، وإشارات الجلسة بصياغة إشارة (القاعدة 7)، والسيرة وملاحظات الفريق في الصفحة نفسها. */

import type { CandidateReport, ReportQuestion } from "@qiyas/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { applicantApi, resultsApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatDateTime } from "../../shared/format.js";
import { Badge } from "../../shared/ui/Badge.js";
import { Loading } from "../../shared/ui/Loading.js";
import { navigate } from "../../shared/useHashRoute.js";
import { useQuestionLabels } from "../questions/labels.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const STAGES = { new: "slate", tested: "sky", interview: "amber", accepted: "green", rejected: "red" } as const;
const STATUSES = { in_progress: "sky", submitted: "amber", expired: "amber", graded: "green" } as const;

export function ReportPage({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const labels = useQuestionLabels();
  const [report, setReport] = useState<CandidateReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [cvNotice, setCvNotice] = useState("");

  useEffect(() => {
    let alive = true;
    resultsApi
      .report(id)
      .then((body) => alive && setReport(body))
      .catch((caught) => alive && setError(caught));
    return () => {
      alive = false;
    };
  }, [id]);

  if (error !== null) return <ErrorBanner error={error} />;
  if (report === null) return <Loading className="py-2" />;

  const text = (ar: string | null, en: string | null) => (lang === "ar" ? ar ?? en : en ?? ar);
  const title = text(report.test.title_ar, report.test.title_en) ?? "";

  async function openCv() {
    try {
      const { url } = await applicantApi.cvUrl(report!.candidate.id);
      window.open(url, "_blank", "noopener");
      setCvNotice(t("report.cvOpened"));
    } catch (caught) {
      setError(caught);
    }
  }

  const questionRow = (question: ReportQuestion): ReactNode => {
    const answer = lang === "ar" ? question.answer_ar : question.answer_en;
    const unanswered = answer === t("report.noAnswer");
    return (
    <tr key={question.id} className="border-b border-slate-100 align-top">
      <td className="py-2 text-slate-500">{question.position}</td>
      <td className="py-2">
        <p className="font-medium">{text(question.title_ar, question.title_en)}</p>
        <p className="text-xs text-slate-400">
          {labels.type(question.type)} · {question.points} {t("results.points")}
        </p>
      </td>
      <td className="py-2" dir="auto">{answer}</td>
      <td className="py-2" dir="auto">{(lang === "ar" ? question.correct_ar : question.correct_en) ?? "—"}</td>
      <td className="py-2">
        {question.needs_manual_review ? (
          <div className="text-xs">
            <Badge tone="amber">{t("report.manualReview")}</Badge>
            <p className="mt-1 text-slate-500">
              {question.reviewed_by_name ? `${question.reviewed_by_name} · ${question.points_earned}/${question.points}` : t("report.notReviewedYet")}
            </p>
          </div>
        ) : unanswered ? (
          <span className="text-slate-400">—</span>
        ) : (
          <Badge tone={question.is_correct ? "green" : "red"}>{question.is_correct ? t("results.passed") : t("results.failed")}</Badge>
        )}
      </td>
    </tr>
    );
  };

  return (
    <div className="w-full max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-sky-800">{t("report.title")}</h1>
          <p className="text-sm text-slate-500">
            {report.candidate.name} — {title} — {t("report.attemptNo", { no: report.attempt.attempt_no })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} onClick={() => navigate(`/candidates/${report.candidate.id}`)}>
            {t("results.profile")}
          </button>
          {report.candidate.cv && (
            <button type="button" className={BUTTON} onClick={() => void openCv()}>
              {t("report.openCv")}
            </button>
          )}
        </div>
      </div>

      {cvNotice && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{cvNotice}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("report.summary")}>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={STATUSES[report.attempt.status]}>{t(`report.status.${report.attempt.status}`)}</Badge>
          {report.attempt.final ? (
            <>
              <p className="text-lg font-bold">{report.attempt.score_pct}%</p>
              <Badge tone={report.attempt.passed ? "green" : "red"}>
                {report.attempt.passed ? t("results.passed") : t("results.failed")}
              </Badge>
              <p className="text-xs text-slate-500">{t("report.threshold", { pct: report.test.pass_threshold_pct })}</p>
            </>
          ) : (
            <p className="text-lg font-bold">
              {t("results.provisional")} {report.attempt.auto_score_pct}%
            </p>
          )}
          <p className="ms-auto text-xs text-slate-400">
            {report.attempt.submitted_at ? formatDateTime(report.attempt.submitted_at, lang) : "—"} · {t(`report.closedVia.${report.attempt.closed_via ?? "candidate"}`)}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("report.signals")}>
        <h2 className="font-bold">{t("report.signals")}</h2>
        {/* صياغة إشارة مساعدة لا اتهام (القاعدة 7): العدد والأوقات، والقرار يبقى بشريًا */}
        <p className="mt-1 text-sm text-slate-600">
          {report.attempt.tab_switch_count === 0 ? t("report.leavesNone") : t("report.leaves", { count: report.attempt.tab_switch_count })}
        </p>
        {report.attempt.tab_switch_times.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 ps-6 text-xs text-slate-500">
            {report.attempt.tab_switch_times.map((at) => (
              <li key={at}>{formatDateTime(at, lang)}</li>
            ))}
          </ul>
        )}
        {report.attempt.other_signals.map((signal) => (
          <p key={`${signal.type}-${signal.at}`} className="mt-1 text-sm text-slate-600">
            {t(`report.signal.${signal.type}`, { time: formatDateTime(signal.at, lang) })}
          </p>
        ))}
      </section>

      <section className="overflow-x-auto" aria-label={t("report.questions")}>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-start text-slate-500">
              <th scope="col">#</th>
              <th scope="col">{t("report.question")}</th>
              <th scope="col">{t("report.answer")}</th>
              <th scope="col">{t("report.correct")}</th>
              <th scope="col">{t("report.outcome")}</th>
            </tr>
          </thead>
          <tbody>{report.questions.map(questionRow)}</tbody>
        </table>
      </section>

      {report.timeline.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("report.notes")}>
          <h2 className="font-bold">{t("report.notes")}</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {report.timeline.map((event) => (
              <li key={event.id} className="flex flex-wrap items-baseline gap-2">
                <Badge tone={STAGES[event.to_stage]}>{t(`results.stage.${event.to_stage}`)}</Badge>
                {event.note && <span className="text-slate-600">{event.note}</span>}
                <span className="text-xs text-slate-400">{event.by_name} · {formatDateTime(event.at, lang)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
