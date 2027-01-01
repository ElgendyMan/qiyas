/** ملف المتقدم (US-C15 وUS-C16): بياناته ومرحلته وسيرته الذاتية وكل محاولاته في صفحة واحدة، والنقل بين المراحل بملاحظة إلزامية عند القبول أو الرفض، والسجل الزمني لنقلاته. */

import type { CandidateProfile, PipelineStage } from "@qiyas/contracts";
import { stageChangeProblem } from "@qiyas/core/stages";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { applicantApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatDateTime } from "../../shared/format.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Loading } from "../../shared/ui/Loading.js";
import { navigate } from "../../shared/useHashRoute.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const STAGES: readonly PipelineStage[] = ["new", "tested", "interview", "accepted", "rejected"];
const TONE = { new: "slate", tested: "sky", interview: "amber", accepted: "green", rejected: "red" } as const;
const STATUSES = { in_progress: "sky", submitted: "amber", expired: "amber", graded: "green" } as const;
const CV_TYPES = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const CV_MAX = 5 * 1024 * 1024;

export function CandidatePage({ id, role }: { id: string; role: "owner" | "hr" }) {
  const { t, lang } = useI18n();
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [toStage, setToStage] = useState<PipelineStage>("tested");
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [cvError, setCvError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const body = await applicantApi.profile(id);
      setProfile(body);
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error !== null) return <ErrorBanner error={error} />;
  if (profile === null) return <Loading className="py-2" />;

  const text = (ar: string | null, en: string | null) => (lang === "ar" ? ar ?? en : en ?? ar);
  const stageLabel = (value: PipelineStage) => t(`results.stage.${value}`);

  async function moveStage(event: FormEvent) {
    event.preventDefault();
    const problem = stageChangeProblem(profile!.candidate.stage, toStage, note);
    setNoteError(problem === "note_required" ? t("applicant.noteRequired") : "");
    if (problem) return;
    setBusy(true);
    try {
      await applicantApi.stage(id, { to_stage: toStage, note: note.trim() || null });
      setNote("");
      setNotice(t("applicant.moved", { stage: stageLabel(toStage) }));
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function uploadCv(file: File | undefined) {
    if (!file) return;
    setCvError("");
    if (!CV_TYPES.includes(file.type)) {
      setCvError(t("applicant.cvType"));
      return;
    }
    if (file.size > CV_MAX) {
      setCvError(t("applicant.cvSize"));
      return;
    }
    setBusy(true);
    try {
      await applicantApi.uploadCv(id, file);
      setNotice(t("applicant.cvUploaded", { name: file.name }));
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function openCv() {
    try {
      const { url } = await applicantApi.cvUrl(id);
      window.open(url, "_blank", "noopener");
      setNotice(t("applicant.cvOpened"));
    } catch (caught) {
      setError(caught);
    }
  }

  async function removeCandidate() {
    try {
      await applicantApi.remove(id);
      navigate("/tests");
    } catch (caught) {
      setError(caught);
    } finally {
      setConfirmRemove(false);
    }
  }

  return (
    <div className="w-full max-w-4xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-sky-800">{profile.candidate.name}</h1>
          <p className="text-sm text-slate-500" dir="ltr">{profile.candidate.email}</p>
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span className="text-slate-500">{t("applicant.stage")}:</span>
            <Badge tone={TONE[profile.candidate.stage]}>{stageLabel(profile.candidate.stage)}</Badge>
            <span className="text-xs text-slate-400">{t("applicant.since")}: {formatDateTime(profile.candidate.created_at, lang)}</span>
          </p>
        </div>
        {role === "owner" && (
          <button type="button" onClick={() => setConfirmRemove(true)} className="rounded-lg border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50">
            {t("applicant.delete")}
          </button>
        )}
      </div>

      {error !== null && <ErrorBanner error={error} />}
      {cvError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{cvError}</p>}
      {notice && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{notice}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("applicant.moveStage")}>
        <h2 className="font-bold">{t("applicant.moveStage")}</h2>
        <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={moveStage}>
          <label className="flex flex-col gap-1 text-sm">
            <span>{t("applicant.toStage")}</span>
            <select
              value={toStage}
              onChange={(event) => setToStage(event.target.value as PipelineStage)}
              className="rounded-lg border border-slate-300 px-2 py-1.5"
            >
              {STAGES.filter((stage) => stage !== profile.candidate.stage).map((stage) => (
                <option key={stage} value={stage}>
                  {stageLabel(stage)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-1 flex-col gap-1 text-sm">
            <span>{t("applicant.note")}</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              maxLength={2000}
              className="rounded-lg border border-slate-300 px-2 py-1.5"
              placeholder={t("applicant.notePlaceholder")}
            />
            {noteError && (
              <span role="alert" className="text-xs text-red-700">{noteError}</span>
            )}
          </label>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {t("applicant.move")}
          </button>
        </form>
        <p className="mt-1 text-xs text-slate-400">{t("applicant.noteRule")}</p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("applicant.cv")}>
        <h2 className="font-bold">{t("applicant.cv")}</h2>
        {profile.candidate.cv ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="text-sm" dir="ltr">{profile.candidate.cv.filename} · {(profile.candidate.cv.byte_size / 1024).toFixed(0)} KB</p>
            <button type="button" onClick={() => void openCv()} className={BUTTON}>
              {t("applicant.openCv")}
            </button>
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-400">{t("applicant.noCv")}</p>
        )}
        <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
          {t("applicant.uploadCv")}
          <input
            type="file"
            accept=".pdf,.docx,application/pdf"
            className="hidden"
            onChange={(event) => void uploadCv(event.target.files?.[0])}
          />
        </label>
        <p className="mt-1 text-xs text-slate-400">{t("applicant.cvHint")}</p>
      </section>

      <section className="overflow-x-auto" aria-label={t("applicant.attempts")}>
        <h2 className="font-bold">{t("applicant.attempts")}</h2>
        <table className="mt-2 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-start text-slate-500">
              <th scope="col">{t("applicant.test")}</th>
              <th scope="col">{t("results.csv.score")}</th>
              <th scope="col">{t("applicant.attemptShort")}</th>
              <th scope="col">{t("results.csv.submitted")}</th>
              <th scope="col">{t("results.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {profile.attempts.map((attempt) => (
              <tr key={attempt.id} className="border-b border-slate-100">
                <td className="py-2">{text(attempt.test_title_ar, attempt.test_title_en)}</td>
                <td className="py-2">
                  <span className="font-bold">{attempt.score_pct ?? attempt.auto_score_pct ?? "—"}%</span>{" "}
                  <Badge tone={attempt.final ? "green" : "amber"}>{attempt.final ? t("results.final") : t("results.provisional")}</Badge>
                  {attempt.passed !== null && <Badge tone={attempt.passed ? "green" : "red"}>{attempt.passed ? t("results.passed") : t("results.failed")}</Badge>}
                </td>
                <td className="py-2">
                  <Badge tone={STATUSES[attempt.status]}>{t(`report.status.${attempt.status}`)}</Badge>
                  <span className="ms-1 text-xs text-slate-400">#{attempt.attempt_no}</span>
                </td>
                <td className="py-2 text-slate-600">{attempt.submitted_at ? formatDateTime(attempt.submitted_at, lang) : "—"}</td>
                <td className="py-2">
                  <button type="button" className={BUTTON} onClick={() => navigate(`/attempts/${attempt.id}/report`)}>
                    {t("results.report")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {profile.attempts.length === 0 && <p className="py-3 text-sm text-slate-400">{t("applicant.noAttempts")}</p>}
      </section>

      {profile.timeline.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label={t("applicant.timeline")}>
          <h2 className="font-bold">{t("applicant.timeline")}</h2>
          <ol className="mt-2 space-y-1 text-sm">
            {profile.timeline.map((event) => (
              <li key={event.id} className="flex flex-wrap items-baseline gap-2">
                <Badge tone={TONE[event.to_stage]}>{stageLabel(event.to_stage)}</Badge>
                {event.note && <span className="text-slate-600">{event.note}</span>}
                <span className="text-xs text-slate-400">{event.by_name} · {formatDateTime(event.at, lang)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {confirmRemove && profile ? (
        <ConfirmDialog
          body={t("applicant.deleteConfirm", { name: profile.candidate.name })}
          confirmLabel={t("common.delete")}
          onConfirm={() => void removeCandidate()}
          onClose={() => setConfirmRemove(false)}
        />
      ) : null}
    </div>
  );
}
