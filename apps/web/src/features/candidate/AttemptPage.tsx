/** صفحة أداء الاختبار (US-R4 إلى R8 والقواعد 1 و6 و7): سؤال واحد في الشاشة مع تنقّل وقفز، وعداد تقديري يُصحح من وقت الخادم، وحفظ تلقائي لا يفقد ما كُتب، وإشارات الجلسة، ومراجعة وتسليم مؤكد. */

import type { AttemptQuestion, AttemptState } from "@qiyas/contracts";
import { type ClipboardEvent, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { candidateApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { errorCode } from "../../shared/errors.js";
import { Loading } from "../../shared/ui/Loading.js";
import {
  type AnswerEntry,
  type AnswerPayload,
  charsLeft,
  ESSAY_DEBOUNCE_MS,
  entryOfSaved,
  essayTextOf,
  FRESH_START_MS,
  formatCountdown,
  isAnswered,
  isEssay,
  LOW_TIME_MS,
  optionMark,
  optionText,
  questionText,
  RESYNC_MS,
  RETRY_FAILED_MS,
  remainingMs,
  SAVE_RETRY_MS,
  saveBodyOf,
} from "./candidate-logic.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const BUTTON_MAIN = "rounded-lg border border-sky-600 bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50";
const NOTE = "rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800";
const ALERT = "rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700";
const CARD = "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";

type Entries = Record<string, AnswerEntry>;
type View = "question" | "review" | "confirm";
type Notice = "leave" | "fullscreen" | "copy";
type Translate = ReturnType<typeof useI18n>["t"];

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
/** هل هذا الخيار (أو صواب/خطأ) هو المختار في المدخل؟ */
const chosen = (entry: AnswerEntry | undefined, payload: AnswerPayload): boolean =>
  entry !== undefined && "answer" in entry.payload && "answer" in payload && entry.payload.answer === payload.answer;

/** نهاية المحاولة أمام المتقدم: عنوان ونص ووعد الرد — لا درجة ولا أكواد ولا أزرار. */
function Outcome({ title, text, days }: { title: string; text: string; days: number | null }) {
  const { t } = useI18n();
  return (
    <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 className="text-xl font-bold text-sky-700">{title}</h2>
      <p role="status" className="text-sm text-slate-700">
        {text}
      </p>
      {days !== null ? <p className="text-sm text-slate-700">{t("attempt.replyPromise", { days })}</p> : null}
    </section>
  );
}

/** حالة حفظ السؤال بجانبه (US-R6): محفوظ، أو جارٍ الحفظ، أو لم يُحفظ بعد، أو فشل الحفظ. */
function SaveIndicator({ entry }: { entry: AnswerEntry | undefined }) {
  const { t } = useI18n();
  if (!entry) return null;
  const text =
    entry.status === "saved" ? t("attempt.saved") : entry.status === "error" ? t("attempt.saveFailed") : entry.status === "saving" ? t("attempt.saving") : t("attempt.notSaved");
  return (
    <p
      role="status"
      data-save-state={entry.status}
      className={`text-xs font-medium ${entry.status === "error" ? "text-red-700" : entry.status === "saved" ? "text-emerald-700" : "text-slate-500"}`}
    >
      {text}
    </p>
  );
}

/** ملخص إجابة السؤال في المراجعة: نص الخيار المختار، أو حجم الإجابة المقالية، أو «غير مجاب». */
function answerSummary(question: AttemptQuestion, entry: AnswerEntry | undefined, lang: "ar" | "en", t: Translate): string {
  if (!entry || !isAnswered(question, entry)) return t("attempt.stateUnanswered");
  const { payload } = entry;
  if ("answer_text" in payload) return t("attempt.essayAnswered", { count: payload.answer_text.length });
  if (question.type === "true_false") return payload.answer === true ? t("attempt.true") : t("attempt.false");
  const option = question.options?.[Number(payload.answer) - 1];
  return option ? optionText(option, lang) : "";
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
  const [entries, setEntries] = useState<Entries>({});
  const [view, setView] = useState<View>("question");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  // وعد الرد (أيام) بعد تسليم نجح: من بعده صفحة التأكيد وحدها، بلا رجوع (US-R8)
  const [submittedDays, setSubmittedDays] = useState<number | null>(null);

  // آخر حالة وإجابات للاستدعاءات المتأخرة (سلسلة الحفظ)، والسلسلة نفسها: حفظ متسلسل فلا يتقاطع طلبان لسؤال
  const stateRef = useRef<AttemptState | null>(null);
  const entriesRef = useRef<Entries>({});
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const essayTimers = useRef<Record<string, number>>({});
  const leaveWarned = useRef(false);
  const wasFullscreen = useRef(false);

  const put = (questionId: string, entry: AnswerEntry) => {
    entriesRef.current = { ...entriesRef.current, [questionId]: entry };
    setEntries(entriesRef.current);
  };
  const drop = (questionId: string) => {
    const next = { ...entriesRef.current };
    delete next[questionId];
    entriesRef.current = next;
    setEntries(next);
  };
  /** تحديث مدخل إن كان ما زال هو الحالي — فلا يُكتب فوق إجابة أحدث منه. */
  const patch = (questionId: string, entry: AnswerEntry, changes: Partial<AnswerEntry>) => {
    if (entriesRef.current[questionId] === entry) put(questionId, { ...entry, ...changes });
  };

  /** إرسال واحد مع إعادتين متباعدتين عند فشل الشبكة (US-R6)؛ وما تغيّر محليًا أثناءه لا يُمس. */
  const run = async (questionId: string) => {
    for (let attempt = 0; ; attempt += 1) {
      const entry = entriesRef.current[questionId];
      // لا مدخل، أو مدخل أحدث يتولى إرسالَه تشغيلُه الخاص، أو تخُلّي عنه: لا إرسال
      if (entry?.status !== "saving") return;
      const question = stateRef.current?.questions.find((item) => item.id === questionId);
      if (!question) return;
      try {
        const reply = await candidateApi.saveAnswer(token, questionId, saveBodyOf(entry));
        patch(questionId, entry, { status: "saved", savedAt: reply.saved_at, confirmedAt: Date.now() });
        return;
      } catch (caught) {
        const code = errorCode(caught);
        // محاولة أُغلقت أو إجابة مرفوضة: لا إعادة محاولة تنفع — تُعاد قراءة الحالة فتُعرض نهاية المحاولة كما يعرفها الخادم
        if (code === "ATTEMPT_EXPIRED" || code === "ATTEMPT_CLOSED" || code === "VALIDATION") {
          patch(questionId, entry, { status: "error", fatal: true });
          setRetry((count) => count + 1);
          return;
        }
        if (attempt >= SAVE_RETRY_MS.length) {
          patch(questionId, entry, { status: "error", tries: attempt });
          return;
        }
        await sleep(SAVE_RETRY_MS[attempt]);
      }
    }
  };
  const enqueue = (questionId: string) => {
    queueRef.current = queueRef.current.then(() => run(questionId)).catch(() => {});
  };
  /** المدخل الجاهز (بعد وقفة الكتابة) يدخل سلسلة الحفظ. */
  const sendEntry = (questionId: string) => {
    window.clearTimeout(essayTimers.current[questionId]);
    const entry = entriesRef.current[questionId];
    if (entry?.status !== "pending") return;
    put(questionId, { ...entry, status: "saving" });
    enqueue(questionId);
  };
  const flushPending = () => {
    for (const [questionId, entry] of Object.entries(entriesRef.current)) if (entry.status === "pending") sendEntry(questionId);
  };

  /** كل تغيير إجابة يُحفظ (US-R4 وUS-R6): الاختيار يُرسل فورًا، والمقال بعد وقفة الكتابة — والنص باقٍ في المدخل حتى يُحفظ. */
  const changeAnswer = (question: AttemptQuestion, payload: AnswerPayload) => {
    const previous = entriesRef.current[question.id];
    // نص مقالي فُرِّغ ولم يُحفظ للسؤال شيء قبله: سؤال بلا إجابة، ولا ما يُرسل
    if (isEssay(question) && "answer_text" in payload && payload.answer_text.trim() === "" && !previous?.savedAt) {
      drop(question.id);
      return;
    }
    put(question.id, { payload, status: "pending", savedAt: previous?.savedAt ?? null, confirmedAt: previous?.confirmedAt ?? 0, tries: 0, fatal: false });
    if (isEssay(question)) {
      window.clearTimeout(essayTimers.current[question.id]);
      essayTimers.current[question.id] = window.setTimeout(() => sendEntry(question.id), ESSAY_DEBOUNCE_MS);
      return;
    }
    sendEntry(question.id);
  };

  /** إعادة محاولة ما فشل حفظه (زر الشريط، أو دوريًا، أو بعودة الاتصال). */
  const retryFailed = () => {
    for (const [questionId, entry] of Object.entries(entriesRef.current)) {
      if (entry.status !== "error" || entry.fatal) continue;
      put(questionId, { ...entry, status: "saving", tries: 0 });
      enqueue(questionId);
    }
  };

  /** إجابات الخادم هي الأصل (US-R6): تُعتمد لكل سؤال إلا ما كُتب محليًا ولم يُحفظ بعد، أو حُفظ محليًا بعد إرسال هذه القراءة. */
  const adopt = (found: AttemptState, requestedAt: number) => {
    const onServer = new Map(found.answers.map((saved) => [saved.question_id, saved]));
    const next: Entries = {};
    for (const question of found.questions) {
      const local = entriesRef.current[question.id];
      if (local && (local.status !== "saved" || local.confirmedAt >= requestedAt)) next[question.id] = local;
      else {
        const remote = entryOfSaved(question, onServer.get(question.id));
        if (remote) next[question.id] = remote;
      }
    }
    entriesRef.current = next;
    setEntries(next);
  };

  // الطلب لا ينجح إلا بملامسة من المستخدم؛ فرفضه (لا دعم أو لا إذن) لا يعطّل الاختبار
  const enterFullscreen = () => {
    Promise.resolve(document.documentElement.requestFullscreen?.()).catch(() => {});
  };
  /** النسخ واللصق معطلان في نصوص الأسئلة (US-R7): الحدث يُمنع والمتقدم يُخبر. */
  const blockCopy = (event: ClipboardEvent<HTMLElement>) => {
    event.preventDefault();
    setNotice("copy");
  };
  const jump = (to: number) => {
    if (!state) return;
    setIndex(Math.max(0, Math.min(to, state.questions.length - 1)));
    setView("question");
  };

  useEffect(() => {
    let stale = false;
    const requestedAt = Date.now();
    setLoadError(null);
    candidateApi
      .attempt(token)
      .then((found) => {
        if (stale) return;
        setState(found);
        stateRef.current = found;
        setReceivedAt(Date.now());
        // كل قراءة ناجحة تقدير جديد: إن قالت إن المحاولة ما زالت جارية فانتهاء التقدير ثانية يسأل الخادم من جديد
        setReloaded(false);
        if (found.status === "in_progress") adopt(found, requestedAt);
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
  const running = inProgress && !loadError && submittedDays === null;

  // المؤقّت يعمل ما دامت المحاولة جارية بلا خطأ تحميل: بعد خطأ توقف عدّاد لا معنى له
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  // تصحيح دوري للتقدير من وقت الخادم (US-R5) ولما تغيّر من إجابات على جهاز آخر (US-R6)؛ وفشل القراءة الدورية صامت: التقدير يسير والقراءة التالية تصححه
  useEffect(() => {
    if (!running) return;
    let stale = false;
    const timer = window.setInterval(() => {
      const requestedAt = Date.now();
      candidateApi
        .attempt(token)
        .then((found) => {
          if (stale) return;
          setState(found);
          stateRef.current = found;
          setReceivedAt(Date.now());
          setReloaded(false);
          if (found.status === "in_progress") adopt(found, requestedAt);
        })
        .catch(() => {});
    }, RESYNC_MS);
    return () => {
      stale = true;
      window.clearInterval(timer);
    };
  }, [token, running]);

  // انتهى الوقت بتقدير الواجهة: تُقرأ الحالة مرة أخرى فيغلقها الخادم عنده بما أُجيب عنه (القاعدة 1)؛ إلى أن يردّ تبقى الصفحة كما هي
  useEffect(() => {
    if (!inProgress || left > 0 || reloaded || loadError) return;
    setReloaded(true);
    setRetry((count) => count + 1);
  }, [inProgress, left, reloaded, loadError]);

  // مغادرة الصفحة أو تبديل التبويب تُسجَّل بتوقيت الخادم عند كل وقوعها، وأول مغادرة تُحذَّر المتقدم (US-R7 والقاعدة 7: من الأسئلة الحقيقية لا التجريبية)
  useEffect(() => {
    if (!inProgress) return;
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      if (!leaveWarned.current) {
        leaveWarned.current = true;
        setNotice("leave");
      }
      void candidateApi.event(token, "tab_switch", { keepalive: true }).catch(() => {});
      // ما ينتظر وقفة الكتابة يُرسل قبل أن يُترك التبويب
      flushPending();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [token, inProgress]);

  // تحذير عند محاولة مغادرة الصفحة وفيها ما لم يُحفظ (US-R6)
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!Object.values(entriesRef.current).some((entry) => entry.status !== "saved")) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // ملء الشاشة يُطلب عند بدء المحاولة (لا عند استكمالها)، وخروج منه يُحذَّر ويُسجَّل (US-R7)
  useEffect(() => {
    if (!inProgress || !state) return;
    wasFullscreen.current = Boolean(document.fullscreenElement);
    const startedAgoMs = Date.parse(state.server_time) - Date.parse(state.started_at);
    if (startedAgoMs < FRESH_START_MS) enterFullscreen();
    const onChange = () => {
      const inFullscreenNow = Boolean(document.fullscreenElement);
      if (!inFullscreenNow && wasFullscreen.current) {
        setNotice("fullscreen");
        void candidateApi.event(token, "fullscreen_exit").catch(() => {});
      }
      wasFullscreen.current = inFullscreenNow;
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [token, inProgress]);

  // ما فشل حفظه يُعاد محاولته دوريًا وبعودة الاتصال، والشريط الثابت يبقى إلى أن يُحفظ (US-R6)
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(retryFailed, RETRY_FAILED_MS);
    window.addEventListener("online", retryFailed);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retryFailed);
    };
  }, [running]);

  useEffect(
    () => () => {
      for (const timer of Object.values(essayTimers.current)) window.clearTimeout(timer);
    },
    [],
  );

  /** التسليم النهائي (US-R8): تصل كل الإجابات أولًا، ثم يُغلق الخادم المحاولة؛ وما لم يُحفظ يمنع التسليم. */
  const submit = async () => {
    setSubmitting(true);
    setBlocked(false);
    setActionError(null);
    flushPending();
    await queueRef.current;
    if (Object.values(entriesRef.current).some((entry) => entry.status !== "saved")) {
      setBlocked(true);
      setSubmitting(false);
      return;
    }
    try {
      const reply = await candidateApi.submit(token);
      setSubmittedDays(reply.reply_promise_days);
    } catch (caught) {
      const code = errorCode(caught);
      // انتهى وقتها أو أُغلقت: نهايتها كما يعرفها الخادم (قراءة الحالة تعرضها)
      if (code === "ATTEMPT_EXPIRED" || code === "ATTEMPT_CLOSED") setRetry((count) => count + 1);
      else setActionError(caught);
    }
    setSubmitting(false);
  };

  if (loadError) {
    const code = errorCode(loadError);
    // ووعد الرد إن عُرفت مدته من قراءة سابقة؛ فالخطأ وحده لا يحملها
    if (code === "ATTEMPT_EXPIRED") return <Outcome title={t("attempt.expiredTitle")} text={t("attempt.expiredBody")} days={state?.reply_promise_days ?? null} />;
    if (code === "NOT_FOUND") return <Outcome title={t("app.name")} text={t("attempt.invalid")} days={null} />;
    return (
      <div className="w-full max-w-3xl space-y-3">
        <ErrorBanner error={loadError} fallback={t("attempt.loadFailed")} />
        <button type="button" onClick={() => setRetry((count) => count + 1)} className={BUTTON}>
          {t("common.retry")}
        </button>
      </div>
    );
  }
  if (submittedDays !== null) return <Outcome title={t("attempt.confirmationTitle")} text={t("attempt.confirmationBody")} days={submittedDays} />;
  if (!state) return <Loading className="py-2" />;
  if (!inProgress) {
    // من أغلقها المتقدم فصفحة تأكيد، ومن أغلقها النظام لانتهاء الوقت فنصه؛ وكلاهما بلا رجوع ولا درجة
    const byCandidate = state.closure?.via === "candidate";
    return byCandidate ? (
      <Outcome title={t("attempt.confirmationTitle")} text={t("attempt.confirmationBody")} days={state.reply_promise_days} />
    ) : (
      <Outcome title={t("attempt.expiredTitle")} text={t("attempt.expiredBody")} days={state.reply_promise_days} />
    );
  }

  const question = state.questions[index];
  if (!question) return null;
  const entry = entries[question.id];
  const low = left < LOW_TIME_MS;
  const answeredCount = state.questions.filter((item) => isAnswered(item, entries[item.id])).length;
  const blankCount = state.questions.length - answeredCount;
  const failed = Object.values(entries).some((item) => item.status === "error");
  const essayMax = question.max_answer_chars ?? undefined;
  const essayText = essayTextOf(entry);

  // خيارات السؤال كما تُعرض وتُرسل: الاختيار برقم خياره، والصواب/الخطأ بقيمة منطقية بنصّيهما الثابتين
  const optionList: { value: string; text: string; payload: AnswerPayload; mark: string }[] =
    question.type === "true_false"
      ? [
          { value: "true", text: t("attempt.true"), payload: { answer: true }, mark: "" },
          { value: "false", text: t("attempt.false"), payload: { answer: false }, mark: "" },
        ]
      : (question.options ?? []).map((option, at) => ({ value: String(at + 1), text: optionText(option, lang), payload: { answer: at + 1 }, mark: optionMark(at, lang) }));

  return (
    <div className="w-full max-w-4xl space-y-5">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-slate-50 py-2">
        {view === "question" ? (
          <p className="text-sm font-medium text-slate-600">{t("attempt.position", { current: index + 1, total: state.questions.length })}</p>
        ) : null}
        <p className="text-sm text-slate-600">
          {t("attempt.timeLeft")}:{" "}
          <span
            dir="ltr"
            data-low={low ? "true" : undefined}
            className={`inline-block text-lg font-semibold tabular-nums ${low ? "animate-pulse text-red-700" : "text-slate-900"}`}
          >
            {formatCountdown(left)}
          </span>
        </p>
      </div>
      {low ? (
        <p role="status" className={NOTE}>
          {t("attempt.timeLow")}
        </p>
      ) : null}

      {notice ? (
        <div role="status" className={`${NOTE} space-y-2`}>
          <p>{notice === "leave" ? t("attempt.leaveWarning") : notice === "fullscreen" ? t("attempt.fullscreenExit") : t("attempt.copyBlocked")}</p>
          <div className="flex flex-wrap gap-2">
            {notice === "fullscreen" ? (
              <button type="button" onClick={enterFullscreen} className={BUTTON}>
                {t("attempt.backToFullscreen")}
              </button>
            ) : null}
            <button type="button" onClick={() => setNotice(null)} className={BUTTON}>
              {t("attempt.dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      {failed ? (
        <div role="alert" className={`${ALERT} space-y-2`}>
          <p>{t("attempt.saveFailedBar")}</p>
          <button type="button" onClick={retryFailed} className={BUTTON}>
            {t("attempt.retrySave")}
          </button>
        </div>
      ) : null}

      {view === "question" ? (
        <>
          <nav aria-label={t("attempt.jumpList")} className="flex flex-wrap gap-2">
            {state.questions.map((item, at) => {
              const current = at === index;
              const answered = isAnswered(item, entries[item.id]);
              const label = current ? t("attempt.stateCurrent") : answered ? t("attempt.stateAnswered") : t("attempt.stateUnanswered");
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => jump(at)}
                  aria-label={`${t("attempt.jumpItem", { n: at + 1 })} — ${label}`}
                  aria-current={current ? "true" : undefined}
                  data-state={current ? "current" : answered ? "answered" : "unanswered"}
                  className={`${BUTTON} gap-1 ${current ? "border-sky-600 bg-sky-600 text-white hover:bg-sky-700" : "bg-white"}`}
                >
                  <span>{at + 1}</span>
                  <span className="text-xs">{label}</span>
                </button>
              );
            })}
          </nav>
          <section className={CARD}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              {/* معرف ثابت من السؤال: يربط عنوانه بحقل إجابته (قارئ الشاشة يقرأ السؤال مع الحقل) */}
              <h2 id={`q-title-${question.id}`} dir="auto" className="select-none whitespace-pre-wrap text-lg font-semibold text-slate-900" onCopy={blockCopy} onCut={blockCopy} onPaste={blockCopy}>
                {questionText(question, lang)}
              </h2>
              <SaveIndicator entry={entry} />
            </div>
            {isEssay(question) ? (
              <>
                {/* سؤال الكود (خطة التنفيذ 3.7): محرر نصي بخط ثابت واتجاه يسار ووسم اللغة — بلا تنفيذ */}
                {question.type === "code" ? (
                  <p className="text-xs font-medium text-slate-600">
                    {t("attempt.codeLanguage")}: <span dir="ltr" className="font-mono">{question.language ?? "text"}</span>
                  </p>
                ) : null}
                <textarea
                  value={essayText}
                  onChange={(event) => changeAnswer(question, { answer_text: event.target.value })}
                  maxLength={essayMax}
                  dir={question.type === "code" ? "ltr" : "auto"}
                  aria-labelledby={`q-title-${question.id}`}
                  placeholder={t(question.type === "code" ? "attempt.codePlaceholder" : "attempt.essayPlaceholder")}
                  className={`min-h-40 w-full rounded-xl border border-slate-300 p-3 text-base text-slate-900${question.type === "code" ? " font-mono" : ""}`}
                />
                {essayMax !== undefined ? (
                  <p className="text-xs text-slate-500">{t("attempt.charsLeft", { count: charsLeft(essayMax, essayText), max: essayMax })}</p>
                ) : null}
              </>
            ) : (
              // fieldset/legend: مجموعة الاختيار مجموعة دلاليًا، وعنوانها يقرأه قارئ الشاشة
              // مع كل خيار — div كان يفصلهما (US-UX). النسخ محجوب على المجموعة كلها.
              <fieldset className="select-none space-y-2 border-0 p-0" onCopy={blockCopy} onCut={blockCopy} onPaste={blockCopy}>
                <legend className="sr-only">{questionText(question, lang)}</legend>
                {optionList.map((option) => (
                  <label
                    key={option.value}
                    dir="auto"
                    className="flex items-start gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 has-checked:border-sky-600 has-checked:bg-sky-50"
                  >
                    <input
                      type="radio"
                      name={`question-${question.id}`}
                      value={option.value}
                      checked={chosen(entry, option.payload)}
                      onChange={() => changeAnswer(question, option.payload)}
                      className="mt-1"
                    />
                    {option.mark ? (
                      <span dir="auto">
                        <span className="font-medium text-slate-500">{option.mark}.</span> {option.text}
                      </span>
                    ) : (
                      option.text
                    )}
                  </label>
                ))}
              </fieldset>
            )}
            <div className="flex flex-wrap justify-between gap-2">
              <button type="button" disabled={index === 0} onClick={() => jump(index - 1)} className={BUTTON}>
                {t("common.prev")}
              </button>
              <button type="button" onClick={() => setView("review")} className={BUTTON}>
                {t("attempt.reviewAction")}
              </button>
              <button type="button" disabled={index >= state.questions.length - 1} onClick={() => jump(index + 1)} className={BUTTON}>
                {t("common.next")}
              </button>
            </div>
          </section>
        </>
      ) : null}

      {view === "review" ? (
        <section className={CARD}>
          <h2 className="text-lg font-semibold text-slate-900">{t("attempt.reviewTitle")}</h2>
          <p className="text-sm text-slate-600">{t("attempt.reviewBody")}</p>
          <p className="text-sm font-medium text-slate-800">{t("attempt.reviewSummary", { answered: answeredCount, total: state.questions.length, blank: blankCount })}</p>
          <ol className="divide-y divide-slate-200">
            {state.questions.map((item, at) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => jump(at)}
                  aria-label={t("attempt.jumpItem", { n: at + 1 })}
                  className="flex w-full flex-wrap items-baseline justify-between gap-2 py-2 text-start text-sm text-slate-900 hover:text-sky-700"
                >
                  <span dir="auto" className="select-none" onCopy={blockCopy} onCut={blockCopy}>
                    {at + 1}. {questionText(item, lang)}
                  </span>
                  <span className="text-xs text-slate-500">{answerSummary(item, entries[item.id], lang, t)}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" onClick={() => setView("question")} className={BUTTON}>
              {t("attempt.backToQuestions")}
            </button>
            <button type="button" onClick={() => setView("confirm")} className={BUTTON_MAIN}>
              {t("attempt.reviewSubmit")}
            </button>
          </div>
        </section>
      ) : null}

      {view === "confirm" ? (
        <section className={CARD}>
          <h2 className="text-lg font-semibold text-slate-900">{t("attempt.confirmTitle")}</h2>
          <p className="text-sm text-slate-700">{t("attempt.confirmBody", { answered: answeredCount, blank: blankCount })}</p>
          {blocked ? <ErrorBanner text={t("attempt.submitBlocked")} /> : null}
          <ErrorBanner error={actionError} fallback={t("attempt.submitFailed")} />
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" disabled={submitting} onClick={() => setView("review")} className={BUTTON}>
              {t("attempt.confirmBack")}
            </button>
            <button type="button" disabled={submitting} onClick={() => void submit()} className={BUTTON_MAIN}>
              {submitting ? t("attempt.submitting") : t("attempt.confirmSubmit")}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
