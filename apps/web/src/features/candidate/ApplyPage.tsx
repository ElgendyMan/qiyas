/** صفحة التعريف ودخول المتقدم (US-R1 إلى US-R3): التعريف بلغة الدعوة، فالموافقة، فالسؤال التجريبي، فالبدء؛ والرسالة المهذبة للباب المغلق مع استكمال الجاري. */

import type { ApplyIdentity, ApplyIntro } from "@qiyas/contracts";
import { CONSENT_TEXT } from "@qiyas/core/consent";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { type I18nValue, useI18n } from "../../i18n/index.js";
import { ApiClientError, candidateApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { bannerFor, errorCode, fieldNotes } from "../../shared/errors.js";
import { countLabel } from "../../shared/plural.js";
import { Field } from "../../shared/ui/Field.js";
import { FieldError } from "../../shared/ui/FieldError.js";
import { navigate } from "../../shared/useHashRoute.js";
import { closedDetails, optionText, startBody, stepOf } from "./candidate-logic.js";

const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const SECONDARY = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const CARD = "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
/** مسارات الشاشة بعد معرفة الداخل: نموذج الموافقة، السؤال التجريبي، ثم شاشة «الأسئلة الحقيقية تبدأ الآن» والبدء جارٍ. */
type Phase = "form" | "code" | "trial" | "starting";

/** اسم الشركة ولوجوها واسم الوظيفة قبل طلب أي بيانات (US-C10). */
function CompanyHeader({ name, logoUrl, jobTitle }: { name: string; logoUrl: string | null; jobTitle: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {logoUrl ? <img src={logoUrl} alt={name} className="h-10 w-auto max-w-[40%] shrink-0 object-contain" /> : null}
      <div>
        <h2 className="text-xl font-bold">{name}</h2>
        {jobTitle ? (
          <p className="text-sm text-slate-500">
            {t("apply.jobLabel")}: {jobTitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Topic({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium">{title}</h4>
      <ul className="list-disc space-y-1 ps-5 text-sm text-slate-600">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** ما يُعرض قبل أي بيانات: الاختبار وعدد أسئله ومدته والمحاولات، والقواعد، وما يُسجَّل، ووعد الرد (US-R1). */
function IntroDetails({ intro, t, lang }: { intro: ApplyIntro; t: I18nValue["t"]; lang: "ar" | "en" }) {
  const title = lang === "ar" ? intro.test.title_ar ?? intro.test.title_en : intro.test.title_en ?? intro.test.title_ar;
  return (
    <section className={CARD}>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {title ? (
          <div>
            <dt className="text-xs text-slate-500">{t("apply.f_test")}</dt>
            <dd className="font-medium text-slate-900">{title}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs text-slate-500">{t("apply.f_questions")}</dt>
          <dd>{countLabel(t, lang, "question", intro.test.questions_count)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t("apply.f_duration")}</dt>
          <dd>{countLabel(t, lang, "minute", intro.test.duration_min)}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t("apply.f_attempts")}</dt>
          <dd>{countLabel(t, lang, "attempt", intro.test.attempts_allowed)}</dd>
        </div>
      </dl>
      <Topic title={t("apply.rulesTitle")} items={[intro.test.shuffle ? t("apply.rule_order") : t("apply.rule_order_fixed"), t("apply.rule_nav"), t("apply.rule_time")]} />
      <Topic title={t("apply.recordedTitle")} items={[t("apply.recordedTab"), t("apply.recordedNothing")]} />
      <p className="text-sm text-slate-600">{t("apply.replyPromise", { label: countLabel(t, lang, "day", intro.reply_promise_days) })}</p>
    </section>
  );
}

export function ApplyPage({ token }: { token: string }) {
  const { t, lang, switchTo } = useI18n();
  const [intro, setIntro] = useState<ApplyIntro | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [identity, setIdentity] = useState<ApplyIdentity | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [identityError, setIdentityError] = useState<unknown>(null);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<Phase>("form");
  // (المرحلة 7) كود التأكيد: القيمة المكتوبة، ورسالة «أُرسل»، وخطؤه المستقل
  const [codeValue, setCodeValue] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [codeError, setCodeError] = useState<unknown>(null);
  const [trialChoice, setTrialChoice] = useState<string | null>(null);
  const [trialTried, setTrialTried] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // الاسم كما كتبه الداخل يُرسل مع البدء (أو لا اسم) — لا يُستنتج من حالة نموذج غابت شاشته
  const typedName = useRef<string | null>(null);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    candidateApi
      .apply(token)
      .then((found) => {
        if (stale) return;
        setIntro(found);
        // الصفحة تبدأ بلغة الدعوة — أو الافتراضية للشركة مع الرابط العام — ويغيرها المتقدم من المبدّل الظاهر
        switchTo(found.locale);
      })
      .catch((caught) => {
        if (!stale) setLoadError(caught);
      });
    return () => {
      stale = true;
    };
  }, [token, reload, switchTo]);

  const closed = closedDetails(loadError);
  const step = stepOf(intro, identity);
  // مع الرابط المغلق لا صفحة تعريف: نص الموافقة من الحزمة المشتركة نفسها التي يحفظها الخادم مع المحاولة
  const consentText = intro?.consent[lang] ?? CONSENT_TEXT[lang];
  const company = intro ? intro.company : closed ? { name: closed.company_name, logo_url: closed.logo_url } : null;
  const jobTitle = intro ? (lang === "ar" ? intro.job_title : intro.job_title_en ?? intro.job_title) : (closed?.job_title ?? "");
  const via = intro?.via ?? "public_link";

  const identityNotes = useMemo(() => fieldNotes(identityError, lang, t("common.invalidValue")), [identityError, lang, t]);
  const codeNotes = useMemo(() => fieldNotes(codeError, lang, t("common.invalidValue")), [codeError, lang, t]);
  const codeBanner = bannerFor(codeError, codeNotes, (field) => field === "code" || field === "candidate_email", t("common.fixFields"), (field) => field);
  const identityBanner = bannerFor(identityError, identityNotes, (field) => field === "candidate_name" || field === "candidate_email", t("common.fixFields"), (field) => field);
  const identityFieldError = (field: "candidate_name" | "candidate_email") => identityNotes.find((note) => note.field === field)?.text;

  /** خطوة التعرف: الاسم والبريد فقط — ولا يُحفظ شيء قبل الموافقة والبدء (US-R1). */
  async function identify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIdentityError(null);
    typedName.current = name.trim() || null;
    setBusy(true);
    try {
      const found = await candidateApi.identity(token, { candidate_name: typedName.current, candidate_email: email.trim() });
      setIdentity(found);
      setConsent(false);
      setStartError(null);
      // (المرحلة 7) كشف صفري قبل التأكيد: لا عدادات ولا اسم — شاشة كود التأكيد فقط
      setPhase(found.confirmation_required ? "code" : "form");
      if (found.confirmation_required) void sendCode(email.trim());
    } catch (caught) {
      setIdentityError(caught);
    } finally {
      setBusy(false);
    }
  }

  /** (المرحلة 7) طلب كود التأكيد: أول إرسال تلقائي بعد التعرف، و«إعادة الإرسال» بعده.
   * ضمن مهلة 30 ث يُعاد نفس الكود (resent_after_sec من الخادم) فلا تُستنزف حدود البريد. */
  async function sendCode(candidateEmail: string) {
    setCodeError(null);
    setCodeSent(true);
    try {
      await candidateApi.requestCode(token, { public_link_token: token, candidate_email: candidateEmail });
    } catch (caught) {
      setCodeError(caught);
    }
  }

  /** التحقق من الكود: عند القبول تُعاد هوية كاملة (بلا confirmation_required) فتُخزن وتُكمل الخطوات. */
  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidateEmail = (step?.candidate?.email ?? email).trim();
    setCodeError(null);
    setBusy(true);
    try {
      await candidateApi.verifyCode(token, { public_link_token: token, candidate_email: candidateEmail, code: codeValue.trim() });
      const found = await candidateApi.identity(token, { candidate_name: typedName.current, candidate_email: candidateEmail });
      setIdentity(found);
      setPhase("form");
    } catch (caught) {
      setCodeError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!step) return;
    setBusy(true);
    setStartError(null);
    try {
      // 201 لمحاولة جديدة، و200 لاستئناف جارة بنفس وقتها — والرمز الجديد هو ما يفتح صفحة المحاولة
      const started = await candidateApi.start(startBody(via, token, step, lang, typedName.current));
      navigate(`/attempt/${started.attempt_token}`);
    } catch (caught) {
      setStartError(caught);
      setPhase("form");
    } finally {
      setBusy(false);
    }
  }

  /** زر البدء لا يعمل إلا بعد الموافقة؛ وأول مرة يتقدم فيها للشركة يمر بسؤال تجريبي بلا درجة ولا تسجيل (US-R3 والقاعدة 7). */
  function begin() {
    setStartError(null);
    if (step?.trialNeeded && !step.inProgress) {
      setTrialChoice(null);
      setTrialTried(false);
      setPhase("trial");
      return;
    }
    void start();
  }

  /** «التالي» في السؤال التجريبي: بعد اختيار إجابة تبدأ الأسئلة الحقيقية والعد الفعلي. */
  function trialNext() {
    setTrialTried(true);
    if (trialChoice === null) return;
    setPhase("starting");
    void start();
  }

  // الباب المغلق: الرسالة المهذبة بلا أكواد تقنية (سببها من الخادم بلغة الصفحة، والرمز المجهول نص الواجهة) — قبل أي نموذج
  if (!step && !intro) {
    const code = errorCode(loadError);
    const polite = loadError instanceof ApiClientError && closed ? (lang === "ar" ? loadError.shape.message_ar : loadError.shape.message_en) : code === "NOT_FOUND" ? t("apply.invalidLink") : null;
    return (
      <div className="w-full max-w-3xl space-y-5">
        {closed ? <CompanyHeader name={closed.company_name} logoUrl={closed.logo_url} jobTitle={closed.job_title} /> : null}
        <section className={CARD}>
          <h2 className="text-xl font-bold">{t("apply.closedTitle")}</h2>
          {polite ? <p className="text-sm text-slate-700">{polite}</p> : null}
          {closed || code === "NOT_FOUND" ? <p className="text-sm text-slate-500">{t("apply.closedContact")}</p> : null}
          {polite === null ? <ErrorBanner error={loadError} fallbackAr={t("apply.loadFailed")} /> : null}
          <button type="button" onClick={() => setReload((count) => count + 1)} className={BUTTON}>
            {t("common.retry")}
          </button>
        </section>
        {/* صاحب محاولة جارة بدأها من رابط صار مغلقًا يستكملها ببريده (القاعدة 8: الإغلاق يمنع الجديد لا الجاري) */}
        {closed && closed.via === "public_link" && closed.reason !== "test_unavailable" ? (
          <section className={CARD}>
            <h3 className="font-bold">{t("apply.resumeTitle")}</h3>
            <p className="text-sm text-slate-600">{t("apply.resumeBody")}</p>
            <form onSubmit={identify} className="space-y-4">
              <Field label={t("apply.f_email")} type="email" value={email} maxLength={254} autoComplete="email" dir="ltr" onChange={(event) => setEmail(event.target.value)} error={identityFieldError("candidate_email")} />
              <ErrorBanner text={identityBanner?.text} />
              <button type="submit" disabled={busy} className={PRIMARY}>
                {t("apply.resumeSubmit")}
              </button>
            </form>
          </section>
        ) : null}
      </div>
    );
  }

  // الرابط العام لا يعرف الداخل: خطوة التعرف قبل الموافقة (لا تسجيل ولا كلمة مرور)
  if (!step && intro) {
    return (
      <div className="w-full max-w-3xl space-y-5">
        <CompanyHeader name={intro.company.name} logoUrl={intro.company.logo_url} jobTitle={jobTitle} />
        <IntroDetails intro={intro} t={t} lang={lang} />
        {(phase === "code" && identity?.confirmation_required) || phase === "code" ? (
          <section className={CARD}>
            <h3 className="font-bold">{t("apply.codeTitle")}</h3>
            <p className="text-sm text-slate-500">{t("apply.codeBody")}</p>
            {codeSent ? <p className="text-sm text-green-700">{t("apply.codeSent")}</p> : null}
            <form onSubmit={confirmCode} className="space-y-4">
              <Field label={t("apply.f_code")} value={codeValue} maxLength={6} inputMode="numeric" autoComplete="one-time-code" dir="ltr" onChange={(event) => setCodeValue(event.target.value)} />
              <ErrorBanner text={codeBanner?.text} />
              <button type="submit" disabled={busy} className={PRIMARY}>
                {t("apply.codeVerify")}
              </button>
              <button type="button" disabled={busy} onClick={() => void sendCode(email.trim())} className={SECONDARY}>
                {t("apply.codeResend")}
              </button>
            </form>
          </section>
        ) : null}
        <section className={CARD}>
          <h3 className="font-bold">{t("apply.identityTitle")}</h3>
          <p className="text-sm text-slate-500">{t("apply.identityBody")}</p>
          <form onSubmit={identify} className="space-y-4">
            <Field label={t("apply.f_name")} value={name} maxLength={120} autoComplete="name" dir="auto" onChange={(event) => setName(event.target.value)} error={identityFieldError("candidate_name")} />
            <Field label={t("apply.f_email")} type="email" value={email} maxLength={254} autoComplete="email" dir="ltr" onChange={(event) => setEmail(event.target.value)} error={identityFieldError("candidate_email")} />
            <ErrorBanner text={identityBanner?.text} />
            <button type="submit" disabled={busy} className={PRIMARY}>
              {t("apply.continue")}
            </button>
          </form>
        </section>
      </div>
    );
  }

  // بعادتي الإرجاع أعلاه لا يُبلغ التنفيذ هنا إلا بخطوة معروفة؛ الحارس لأن المترجم لا يستنتجها من شرطين مركبين
  if (!step) return null;

  const trialQuestion = intro?.trial_question;
  const correctOption = trialQuestion?.options.find((option) => option.id === trialQuestion.correct_option_id);
  const blocked = step.attempts.remaining === 0 && !step.inProgress;

  return (
    <div className="w-full max-w-3xl space-y-5">
      {company ? <CompanyHeader name={company.name} logoUrl={company.logo_url} jobTitle={jobTitle} /> : null}
      {intro ? <IntroDetails intro={intro} t={t} lang={lang} /> : null}

      {step.candidate ? (
        <section className={CARD}>
          <p className="font-medium text-slate-900">{t("apply.hello", { name: step.candidate.name })}</p>
          <p className="text-sm text-slate-600">{t("apply.attemptsUsed", { used: step.attempts.used, label: countLabel(t, lang, "attempt", step.attempts.allowed) })}</p>
          {step.inProgress ? <p className="text-sm text-slate-600">{t("apply.inProgress")}</p> : null}
        </section>
      ) : null}

      {blocked ? (
        <section className={CARD}>
          <p className="text-sm text-slate-700">{t("apply.noAttempts")}</p>
        </section>
      ) : phase === "trial" && trialQuestion ? (
        <section className={CARD}>
          <h3 className="font-bold">{t("apply.trialTitle")}</h3>
          <p className="text-sm text-slate-600">{t("apply.trialBody")}</p>
          <fieldset>
            <legend dir="auto" className="mb-3 font-medium text-slate-900">
              {lang === "ar" ? trialQuestion.title_ar : trialQuestion.title_en}
            </legend>
            <div className="space-y-2">
              {trialQuestion.options.map((option) => (
                <label key={option.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                  <input type="radio" name="trial" value={option.id} checked={trialChoice === option.id} onChange={() => setTrialChoice(option.id)} />
                  <span dir="auto">{optionText(option, lang)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {trialTried && trialChoice === null ? <FieldError message={t("apply.trialPickFirst")} /> : null}
          <div className="flex flex-wrap justify-between gap-2">
            {/* «السابق» معطّل في السؤال الأول كما في الأسئلة الحقيقية: يُرى ولا يعمل هنا */}
            <button type="button" disabled className={BUTTON}>
              {t("common.prev")}
            </button>
            <button type="button" onClick={trialNext} className={PRIMARY}>
              {t("common.next")}
            </button>
          </div>
        </section>
      ) : phase === "starting" && trialQuestion ? (
        <section className={CARD} role="status">
          {correctOption ? (
            <p className="font-medium text-slate-900">{t("apply.trialCorrect", { answer: optionText(correctOption, lang) })}</p>
          ) : null}
          <p className="text-sm text-slate-500">{t("apply.trialNoScore")}</p>
          <p className="font-medium text-slate-900">{t("apply.realNow")}</p>
          <p className="text-sm text-slate-500">{t("apply.starting")}</p>
        </section>
      ) : (
        <section className={CARD}>
          <h3 className="font-bold">{t("apply.consentTitle")}</h3>
          {/* نص الموافقة بلغة المتقدم، معروض كاملًا لقراءته قبل الموافقة */}
          <p dir="auto" className="whitespace-pre-wrap text-sm text-slate-700">
            {consentText}
          </p>
          <label className="flex items-start gap-2 text-sm text-slate-900">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>{t("apply.consentLabel")}</span>
          </label>
          {/* بلا موافقة يبقى الزر معطّلًا والسبب ظاهرًا (US-R2) */}
          {!consent ? <p role="status" className="text-sm text-slate-500">{t("apply.consentBlocked")}</p> : null}
          <ErrorBanner error={startError} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!consent || busy} onClick={begin} className={PRIMARY}>
              {t(step.inProgress ? "apply.resume" : "apply.start")}
            </button>
            {intro?.via === "public_link" && identity ? (
              <button
                type="button"
                onClick={() => {
                  setIdentity(null);
                  typedName.current = null;
                  setConsent(false);
                  setIdentityError(null);
                }}
                className={BUTTON}
              >
                {t("apply.changeIdentity")}
              </button>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
