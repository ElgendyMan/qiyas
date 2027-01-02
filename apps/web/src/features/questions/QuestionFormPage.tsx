/** نموذج السؤال الخاص (US-C4): الأنواع الأربعة، تحقق قبل الحفظ عند الحقول، وسم «ينقص حقل»/«مستخدم»، ومعاينة كما يراها المتقدم. */

import { CODE_LANGUAGES, QUESTION_SECTIONS, QUESTION_TYPES, type QuestionType, type QuestionView, SPECIALITIES, type SpecialityName } from "@qiyas/contracts";
import { CODE_MAX_ANSWER_CHARS } from "@qiyas/core/questions";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { questionApi } from "../../shared/api.js";
import { DirtyGuardDialog } from "../../shared/DirtyGuardDialog.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { bannerFor, detailsOf, errorCode, fieldNotes, issueText } from "../../shared/errors.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { FieldError } from "../../shared/ui/FieldError.js";
import { Loading } from "../../shared/ui/Loading.js";
import { Modal } from "../../shared/ui/Modal.js";
import { Select } from "../../shared/ui/Select.js";
import { useDirtyGuard } from "../../shared/useDirtyGuard.js";
import { navigate, useHashRoute } from "../../shared/useHashRoute.js";
import { useQuestionLabels } from "./labels.js";
import { QuestionPreview } from "./QuestionPreview.js";
import { draftIssues, emptyOption, fromQuestion, MAX_OPTIONS, MIN_OPTIONS, missingTitle, newDraft, previewSnapshot, type QuestionDraft, toPayload, withType } from "./question-form-logic.js";

/** جذور الحقول التي يعرض النموذج أخطاءها عندها (وما عداها يُشرَح في الشريط). */
const SHOWN = ["speciality", "section", "type", "difficulty", "title_ar", "title_en", "options", "correct_answer", "language", "model_answer"];
const TITLE_MAX = 2000;
const OPTION_MAX = 500;
const TEXTAREA = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200";
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

function Counter({ value, max }: { value: number; max: number }) {
  return (
    <span dir="ltr" className="mt-1 block text-end text-xs text-slate-400">
      {value}/{max}
    </span>
  );
}

export function QuestionFormPage({ id }: { id: string | null }) {
  const isNew = id === null;
  const { t, lang } = useI18n();
  const labels = useQuestionLabels();
  const route = useHashRoute("/questions");
  // رجوع إلى القائمة كما تركها المستخدم (المصدر والفلاتر والصفحة) — يُمرَّر من صفحة التصفح
  const [backUrl] = useState(() => {
    const from = route.query.get("from");
    return from?.startsWith("/questions") ? from : "/questions?source=company";
  });
  const [draft, setDraft] = useState<QuestionDraft>(newDraft);
  const [view, setView] = useState<QuestionView | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState(() => (route.query.get("saved") === "1" ? t("form.saved") : ""));
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  /** آخر نسخة محفوظة كسلسلة: مسودتها نفسها تعني لا تعديلات غير محفوظة (US-UX). */
  const savedJsonRef = useRef<string>(JSON.stringify(newDraft()));
  const [showPreview, setShowPreview] = useState(false);
  const [previewLang, setPreviewLang] = useState<"ar" | "en">("ar");
  const [rejectedTest, setRejectedTest] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (id === null) return;
    setLoadError(null);
    questionApi
      .get(id)
      .then((found) => {
        setView(found);
        const loaded = fromQuestion(found);
        setDraft(loaded);
        savedJsonRef.current = JSON.stringify(loaded);
      })
      .catch(setLoadError);
  }, [id]);

  // حارس التعديلات غير المحفوظة (US-UX): الفرق بين المسودة وآخر نسخة محفوظة
  const guard = useDirtyGuard(JSON.stringify(draft) !== savedJsonRef.current);

  const issues = useMemo(() => draftIssues(draft), [draft]);
  const serverNotes = useMemo(() => fieldNotes(error, lang, t("common.invalidValue")), [error, lang, t]);

  /** رسائل الحقل: ما أعاده الخادم دائمًا، وأخطاء التحقق المحلي بعد محاولة الحفظ أو بعد لمس الحقل. */
  const notes = (field: string, deep = true): string[] => {
    const mine = (item: { field: string }) => item.field === field || (deep && item.field.startsWith(`${field}.`));
    const texts = serverNotes.filter(mine).map((note) => note.text);
    const interacted = submitted || [...touched].some((key) => key === field || (deep && key.startsWith(`${field}.`)));
    if (interacted) {
      for (const issue of issues) if (mine(issue) && !texts.includes(issueText(issue, lang))) texts.push(issueText(issue, lang));
    }
    return texts;
  };
  const first = (field: string, deep?: boolean): string | undefined => notes(field, deep)[0];

  const set = <K extends keyof QuestionDraft>(key: K, value: QuestionDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const touch = (field: string) => setTouched((current) => new Set(current).add(field));
  const scenario = draft.type === "work_scenario";
  const choice = draft.type === "multiple_choice" || scenario;
  const missing = missingTitle(draft);

  const isShown = (field: string) => SHOWN.some((root) => field === root || field.startsWith(`${root}.`));
  const banner = bannerFor(error, serverNotes, isShown, t("common.fixFields"), (field) => field);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setRejectedTest(null);
    setNotice("");
    setSubmitted(true);
    // الإجابة الصحيحة شرط قبل الحفظ: أخطاء التحقق ظاهرة عند حقولها ولا يُرسل الطلب
    if (issues.length > 0) return;
    setBusy("save");
    try {
      const saved = isNew ? await questionApi.create(toPayload(draft)) : await questionApi.update(id, toPayload(draft));
      if (isNew) {
        guard.markClean();
        navigate(`/questions/${saved.id}/edit?saved=1&from=${encodeURIComponent(backUrl)}`);
        return;
      }
      setView(saved);
      const loaded = fromQuestion(saved);
      setDraft(loaded);
      savedJsonRef.current = JSON.stringify(loaded);
      setTouched(new Set());
      setSubmitted(false);
      setNotice(t("form.saved"));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (id === null) return;
    setError(null);
    setRejectedTest(null);
    setNotice("");
    setBusy("delete");
    try {
      await questionApi.remove(id);
      guard.markClean();
      navigate("/questions?source=company&deleted=1");
    } catch (caught) {
      setError(caught);
      if (errorCode(caught) === "QUESTION_IN_USE") {
        const testId = detailsOf(caught).test_id;
        if (typeof testId === "string") setRejectedTest(testId);
      }
    } finally {
      setBusy(null);
    }
  }

  /** «مستخدم» (القاعدة 4): الحذف يرفضه الخادم برسالته؛ فتأكيد للغير مستخدم فقط (US-UX: نافذة موحدة). */
  function requestRemove() {
    if (view?.is_used_in_published) void remove();
    else setConfirmRemove(true);
  }

  if (!isNew && !view && !loadError) return <Loading className="py-2" />;
  if (loadError) {
    return (
      <div className="w-full max-w-3xl space-y-3">
        <ErrorBanner error={loadError} fallback={t("form.loadError")} />
        <button type="button" onClick={() => navigate(backUrl)} className={`${BUTTON} text-sky-700`}>
          {t("browse.back")}
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{isNew ? t("form.createTitle") : t("form.editTitle")}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {missing ? (
              <Badge tone="amber" title={t("q.missingHint")}>
                {t("q.missing")}
              </Badge>
            ) : null}
            {view?.is_used_in_published ? (
              <Badge tone="sky" title={t("q.usedHint")}>
                {t("q.used")}
              </Badge>
            ) : null}
            {missing ? <span className="text-xs text-slate-500">{t(missing === "title_en" ? "q.missingEn" : "q.missingAr")}</span> : null}
            {view?.is_used_in_published ? <span className="text-xs text-slate-500">{t("q.usedHint")}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => navigate(backUrl)} className={BUTTON}>
            {t("browse.back")}
          </button>
          <button type="button" onClick={() => setShowPreview(true)} className={`${BUTTON} bg-sky-700 text-white hover:bg-sky-800`}>
            {t("q.previewCandidate")}
          </button>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        {notice ? <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p> : null}
        <ErrorBanner text={banner?.text} />
        {rejectedTest ? (
          <button type="button" onClick={() => navigate(`/tests/${rejectedTest}`)} className="text-sm text-sky-700 hover:underline">
            {t("browse.openTest")}
          </button>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label={t("q.speciality")} value={draft.speciality} onChange={(event) => set("speciality", event.target.value as SpecialityName)} onBlur={() => touch("speciality")} error={first("speciality")}>
            {SPECIALITIES.map((value) => (
              <option key={value} value={value}>
                {labels.speciality(value)}
              </option>
            ))}
          </Select>
          <Select label={t("q.section")} value={draft.section} onChange={(event) => set("section", event.target.value as QuestionDraft["section"])} onBlur={() => touch("section")} error={first("section")}>
            {QUESTION_SECTIONS.map((value) => (
              <option key={value} value={value}>
                {labels.section(value)}
              </option>
            ))}
          </Select>
          <Select
            label={t("q.type")}
            value={draft.type}
            onChange={(event) => setDraft((current) => withType(current, event.target.value as QuestionType))}
            onBlur={() => touch("type")}
            error={first("type")}
          >
            {QUESTION_TYPES.map((value) => (
              <option key={value} value={value}>
                {labels.type(value)}
              </option>
            ))}
          </Select>
          <Select
            label={t("q.difficulty")}
            value={draft.difficulty === "" ? "" : String(draft.difficulty)}
            onChange={(event) => set("difficulty", event.target.value === "" ? "" : Number(event.target.value))}
            onBlur={() => touch("difficulty")}
            error={first("difficulty")}
          >
            <option value="">{t("common.pick")}</option>
            {[1, 2, 3].map((value) => (
              <option key={value} value={String(value)}>
                {labels.difficulty(value)}
              </option>
            ))}
          </Select>
        </div>

        <p className="text-xs text-slate-500">{t("form.oneLanguage")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">{scenario ? t("form.situationAr") : t("form.textAr")}</span>
            <textarea dir="auto" rows={5} maxLength={TITLE_MAX} value={draft.title_ar} onChange={(event) => set("title_ar", event.target.value)} onBlur={() => touch("title_ar")} aria-invalid={Boolean(first("title_ar"))} className={TEXTAREA} />
            <Counter value={draft.title_ar.length} max={TITLE_MAX} />
            <FieldError message={first("title_ar")} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">{scenario ? t("form.situationEn") : t("form.textEn")}</span>
            <textarea dir="auto" rows={5} maxLength={TITLE_MAX} value={draft.title_en} onChange={(event) => set("title_en", event.target.value)} onBlur={() => touch("title_en")} aria-invalid={Boolean(first("title_en"))} className={TEXTAREA} />
            <Counter value={draft.title_en.length} max={TITLE_MAX} />
            <FieldError message={first("title_en")} />
          </label>
        </div>

        {choice ? (
          <fieldset className="space-y-3">
            <legend className="mb-2 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700">
              {t("q.options")}
              <span className="text-xs font-normal text-slate-500">{t("q.correctAnswer")}</span>
            </legend>
            {draft.options.map((option, index) => (
              <div key={option.id} className="rounded-xl border border-slate-200 p-3">
                <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                  <label className="flex items-center gap-2 text-sm" title={t("q.correctAnswer")}>
                    <input type="radio" name="correct" value={option.id} checked={draft.correct === option.id} onChange={() => set("correct", option.id)} onBlur={() => touch("correct_answer")} />
                    <span dir="ltr" className="font-mono text-slate-500">
                      {option.id}
                    </span>
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    maxLength={OPTION_MAX}
                    aria-label={t("form.optionAr")}
                    placeholder={t("form.optionAr")}
                    value={option.text_ar}
                    onChange={(event) => setDraft((current) => ({ ...current, options: current.options.map((item, at) => (at === index ? { ...item, text_ar: event.target.value } : item)) }))}
                    onBlur={() => touch(`options.${index}.text_ar`)}
                    className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200"
                  />
                  <input
                    type="text"
                    dir="auto"
                    maxLength={OPTION_MAX}
                    aria-label={t("form.optionEn")}
                    placeholder={t("form.optionEn")}
                    value={option.text_en}
                    onChange={(event) => setDraft((current) => ({ ...current, options: current.options.map((item, at) => (at === index ? { ...item, text_en: event.target.value } : item)) }))}
                    onBlur={() => touch(`options.${index}.text_en`)}
                    className="w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200"
                  />
                  <button
                    type="button"
                    aria-label={t("form.removeOption")}
                    disabled={draft.options.length <= MIN_OPTIONS}
                    onClick={() => setDraft((current) => ({ ...current, options: current.options.filter((_, at) => at !== index), correct: current.correct === option.id ? null : current.correct }))}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-500 hover:bg-slate-50 disabled:opacity-40"
                  >
                    ✕
                  </button>
                </div>
                <FieldError message={first(`options.${index}`)} />
              </div>
            ))}
            <FieldError message={first("options", false)} />
            <button type="button" disabled={draft.options.length >= MAX_OPTIONS} onClick={() => setDraft((current) => ({ ...current, options: [...current.options, emptyOption(current.options)] }))} className={BUTTON}>
              {t("form.addOption")}
            </button>
            <FieldError message={first("correct_answer")} />
          </fieldset>
        ) : null}

        {draft.type === "true_false" ? (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium text-slate-700">{t("q.correctAnswer")}</legend>
            {(
              [
                [true, "q.true"],
                [false, "q.false"],
              ] as const
            ).map(([value, key]) => (
              <label key={String(value)} className="flex w-fit items-center gap-2 text-sm">
                <input type="radio" name="correct" checked={draft.correct === value} onChange={() => set("correct", value)} onBlur={() => touch("correct_answer")} />
                {t(key)}
              </label>
            ))}
            <FieldError message={first("correct_answer")} />
          </fieldset>
        ) : null}

        {draft.type === "short_essay" ? <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{t("q.essayNote")}</p> : null}
        {draft.type === "code" ? (
          <div className="space-y-3 rounded-lg bg-sky-50 p-3 text-sm text-sky-800">
            <p>{t("q.codeNote")}</p>
            <Select label={t("q.codeLanguage")} error={first("language")} value={draft.language ?? ""} onChange={(event) => set("language", (event.target.value || null) as QuestionDraft["language"])} onBlur={() => touch("language")}>
              <option value="">{t("common.select")}</option>
              {CODE_LANGUAGES.map((value) => (
                <option key={value} value={value}>
                  {t(`q.codeLang_${value}`)}
                </option>
              ))}
            </Select>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-700">{t("q.modelAnswer")}</span>
              <textarea dir="auto" rows={6} maxLength={CODE_MAX_ANSWER_CHARS} value={draft.model_answer ?? ""} onChange={(event) => set("model_answer", event.target.value)} onBlur={() => touch("model_answer")} className={`${TEXTAREA} font-mono`} />
              <FieldError message={first("model_answer")} />
            </label>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <button type="submit" disabled={busy !== null} className="rounded-lg bg-sky-700 px-6 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50">
            {t("common.save")}
          </button>
          {!isNew ? (
            <button type="button" disabled={busy !== null} onClick={requestRemove} className={`${BUTTON} text-red-700`}>
              {t("common.delete")}
            </button>
          ) : null}
        </div>
      </form>

      {showPreview ? (
        <Modal title={t("q.previewCandidate")} onClose={() => setShowPreview(false)}>
          <QuestionPreview question={previewSnapshot(draft)} mode="candidate" previewLang={previewLang} onPreviewLang={setPreviewLang} />
        </Modal>
      ) : null}

      {confirmRemove ? (
        <ConfirmDialog body={t("form.deleteConfirm")} confirmLabel={t("common.delete")} busy={busy === "delete"} onConfirm={() => void remove()} onClose={() => setConfirmRemove(false)} />
      ) : null}
      <DirtyGuardDialog guard={guard} />
    </div>
  );
}
