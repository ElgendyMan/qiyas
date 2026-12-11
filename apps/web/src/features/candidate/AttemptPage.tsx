/** صفحة المحاولة — أساسها في هذا المعلم: عد تنازلي بتقدير من وقت الخادم (القاعدة 1)، سؤال واحد في كل شاشة بتنقّل، وإشارة مغادرة التبويب (US-R7). الإجابة والحفظ والتسليم في المعلم الرابع. */
import { useEffect, useState } from "react";
import type { AttemptState } from "@qiyas/contracts";
import { useI18n } from "../../i18n/index.js";
import { candidateApi } from "../../shared/api.js";
import { errorCode } from "../../shared/errors.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatCountdown, LOW_TIME_MS, optionMark, optionText, questionText, remainingMs } from "./candidate-logic.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const NOTE = "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800";
const CARD = "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";

/** نهاية المحاولة أمام المتقدم: نص واحد مهذب — لا أكواد ولا أرقام داخلية. */
function Outcome({ text }: { text: string }) {
  const { t } = useI18n();
  return (
    <div className="w-full max-w-3xl">
      <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <h2 className="text-xl font-bold text-sky-700">{t("app.name")}</h2>
        <p role="status" className="text-sm text-slate-700">
          {text}
        </p>
      </section>
    </div>
  );
}

export function AttemptPage({ token }: { token: string }) {
  const { t, lang, switchTo } = useI18n();
  const [state, setState] = useState<AttemptState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [index, setIndex] = useState(0);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [reloaded, setReloaded] = useState(false);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    candidateApi
      .attempt(token)
      .then((found) => {
        if (stale) return;
        setState(found);
        setReceivedAt(Date.now());
        // كل قراءة ناجحة تقدير جديد: إن قالت إن المحاولة ما زالت جارية فانتهاء التقدير ثانية يسأل الخادم من جديد
        setReloaded(false);
        // لغة المحاولة ثابتة منذ البدء (القاعدة 9): تتبعها الواجهة، ولا مبدّل لغة في هذه الصفحة
        switchTo(found.locale);
      })
      .catch((caught) => {
        if (!stale) setLoadError(caught);
      });
    return () => {
      stale = true;
    };
  }, [token, retry, switchTo]);

  const inProgress = state?.status === "in_progress";
  // تقدير المتبقي: من وقت الخادم لا من ساعة الجهاز؛ والقرار النهائي (الإغلاق) للخادم وحده
  const left = state ? remainingMs(state.expires_at, state.server_time, receivedAt, now) : 0;

  // المؤقّت يعمل ما دامت المحاولة جارية بلا خطأ تحميل: بعد خطأ توقف عدّاد لا معنى له
  const running = inProgress && !loadError;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  // انتهى الوقت بتقدير الواجهة: تُقرأ الحالة مرة أخرى فتُغلق المحاولة عنده مع ما أُجيب عنه (القاعدة 1)
  useEffect(() => {
    if (!inProgress || left > 0 || reloaded) return;
    setReloaded(true);
    setRetry((count) => count + 1);
  }, [inProgress, left, reloaded]);

  // مغادرة الصفحة أو التبويب تُسجَّل حين تقع بتوقيت الخادم (US-R7): إرسال بلا انتظار رد
  useEffect(() => {
    if (!inProgress) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void candidateApi.event(token, "tab_switch").catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [token, inProgress]);

  if (loadError) {
    const code = errorCode(loadError);
    if (code === "ATTEMPT_EXPIRED") return <Outcome text={t("attempt.expiredBody")} />;
    if (code === "NOT_FOUND") return <Outcome text={t("attempt.invalid")} />;
    return (
      <div className="w-full max-w-3xl space-y-3">
        <ErrorBanner error={loadError} fallbackAr={t("attempt.loadFailed")} />
        <button type="button" onClick={() => setRetry((count) => count + 1)} className={BUTTON}>
          {t("common.retry")}
        </button>
      </div>
    );
  }
  if (!state) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  if (state.status === "submitted" || state.status === "graded") return <Outcome text={t("attempt.submittedBody")} />;
  if (state.status === "expired") return <Outcome text={t("attempt.expiredBody")} />;
  if (left <= 0) return <Outcome text={t("attempt.timeOver")} />;

  const question = state.questions[index];
  const low = left < LOW_TIME_MS;

  return (
    <div className="w-full max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-600">{t("attempt.position", { current: index + 1, total: state.questions.length })}</p>
        <p className="text-sm text-slate-600">
          {t("attempt.timeLeft")}:{" "}
          <span dir="ltr" className={`inline-block text-lg font-semibold tabular-nums ${low ? "text-red-700" : "text-slate-900"}`}>
            {formatCountdown(left)}
          </span>
        </p>
      </div>
      {low ? (
        <p role="status" className={NOTE}>
          {t("attempt.timeLow")}
        </p>
      ) : null}

      <section className={CARD}>
        <h2 dir="auto" className="whitespace-pre-wrap text-lg font-semibold text-slate-900">
          {questionText(question, lang)}
        </h2>
        {question.type === "short_essay" && question.max_answer_chars !== null ? (
          <p className="text-sm text-slate-500">{t("attempt.essayNote", { count: question.max_answer_chars })}</p>
        ) : null}
        {question.options ? (
          <ol className="space-y-2">
            {question.options.map((option, at) => (
              <li key={option.id} dir="auto" className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900">
                <span className="font-medium text-slate-500">{optionMark(at, lang)}.</span> {optionText(option, lang)}
              </li>
            ))}
          </ol>
        ) : null}
        <div className="flex flex-wrap justify-between gap-2">
          <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)} className={BUTTON}>
            {t("common.prev")}
          </button>
          <button type="button" disabled={index >= state.questions.length - 1} onClick={() => setIndex(index + 1)} className={BUTTON}>
            {t("common.next")}
          </button>
        </div>
      </section>
    </div>
  );
}
