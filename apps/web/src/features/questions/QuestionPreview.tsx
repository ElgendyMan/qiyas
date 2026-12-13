/** معاينة السؤال (US-C3 وUS-C4): بالصياغتين مع الإجابة الصحيحة والصعوبة والقسم، أو كما يراها المتقدم بلغة واحدة بلا إجابة. */

import type { QuestionOption, QuestionSnapshot } from "@qiyas/contracts";
import { CHOICE_TYPES, missingField } from "@qiyas/core/questions";
import { Badge } from "../../shared/ui/Badge.js";
import { useQuestionLabels } from "./labels.js";

export interface PreviewProps {
  question: QuestionSnapshot;
  /** both: الصياغتان والإجابة لفريق الشركة؛ candidate: لغة واحدة بلا إجابة. */
  mode: "both" | "candidate";
  previewLang?: "ar" | "en";
  onPreviewLang?: (lang: "ar" | "en") => void;
}

export function QuestionPreview({ question, mode, previewLang = "ar", onPreviewLang }: PreviewProps) {
  const labels = useQuestionLabels();
  const { t } = labels;
  const choice = CHOICE_TYPES.includes(question.type);
  const missing = missingField(question);
  const isCorrect = (option: QuestionOption) => question.correct_answer === option.id;
  const text = (value: string | null) => value || "—";

  // نص بلغة المعاينة، أو باللغة الأخرى باهتًا إن لم يكتب بها (كما يقع للمتقدم)
  const candidate = (ar: string | null, en: string | null): { text: string; fallback: boolean } => {
    const primary = previewLang === "ar" ? ar : en;
    if (primary) return { text: primary, fallback: false };
    const other = previewLang === "ar" ? en : ar;
    return { text: other ?? t("common.notAvailable"), fallback: true };
  };
  const title = candidate(question.title_ar, question.title_en);
  const trueFalse = {
    true: candidate(t("q.true_ar"), t("q.true_en")),
    false: candidate(t("q.false_ar"), t("q.false_en")),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="sky">{labels.type(question.type)}</Badge>
        <Badge>{labels.section(question.section)}</Badge>
        <Badge>{labels.speciality(question.speciality)}</Badge>
        <Badge tone={question.difficulty >= 3 ? "amber" : "slate"}>{labels.difficulty(question.difficulty)}</Badge>
        {mode === "both" && missing ? (
          <Badge tone="amber" title={t("q.missingHint")}>
            {t("q.missing")}
          </Badge>
        ) : null}
      </div>

      {mode === "candidate" && onPreviewLang ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">{t("q.previewLang")}</span>
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5">
            {(["ar", "en"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => onPreviewLang(item)}
                className={`rounded-md px-3 py-1 ${previewLang === item ? "bg-sky-700 text-white" : "hover:bg-slate-100"}`}
              >
                {item === "ar" ? "العربية" : "English"}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {mode === "both" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50 p-3">
              <h4 className="mb-1 text-xs font-medium text-slate-500">{t("q.arabicVersion")}</h4>
              <p dir="rtl" className="whitespace-pre-wrap text-start text-slate-900">
                {question.title_ar ?? <span className="text-slate-400">{t("common.notAvailable")}</span>}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <h4 className="mb-1 text-xs font-medium text-slate-500">{t("q.englishVersion")}</h4>
              <p dir="ltr" className="whitespace-pre-wrap text-start text-slate-900">
                {question.title_en ?? <span className="text-slate-400">{t("common.notAvailable")}</span>}
              </p>
            </div>
          </div>

          {choice ? (
            <ol className="space-y-1">
              {question.options?.map((option) => (
                <li key={option.id} className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-1 text-sm">
                  <span className="font-mono text-slate-500">{option.id}.</span>
                  <span dir="rtl" className="text-start">
                    {text(option.text_ar)}
                  </span>
                  <span dir="ltr" className="text-start text-slate-600">
                    {text(option.text_en)}
                  </span>
                  {isCorrect(option) ? <Badge tone="green">{t("q.correctAnswer")}</Badge> : null}
                </li>
              ))}
            </ol>
          ) : null}
          {question.type === "true_false"
            ? (["true", "false"] as const).map((key) => (
                <p key={key} className="text-sm">
                  {previewLang === "ar" ? t(`q.${key}_ar`) : t(`q.${key}_en`)}
                  {question.correct_answer === (key === "true") ? (
                    <>
                      {" "}
                      <Badge tone="green">{t("q.correctAnswer")}</Badge>
                    </>
                  ) : null}
                </p>
              ))
            : null}
          {question.type === "short_essay" ? <p className="text-sm text-slate-600">{t("q.essayNote")}</p> : null}
          {missing ? (
            <p className="text-xs text-slate-500">
              {t("q.missing")}: {t(missing === "title_en" ? "q.missingEn" : "q.missingAr")} — {t("q.missingHint")}
            </p>
          ) : null}
        </>
      ) : (
        <div dir={previewLang === "ar" ? "rtl" : "ltr"} className="space-y-3 rounded-2xl border border-slate-200 p-4">
          <p className={`whitespace-pre-wrap text-start text-slate-900 ${title.fallback ? "text-slate-400" : ""}`}>{title.text}</p>
          {choice ? (
            <ol className="space-y-2">
              {question.options?.map((option) => {
                const shown = candidate(option.text_ar, option.text_en);
                return (
                  <li key={option.id} className="flex items-center gap-2 text-sm">
                    <span className="inline-block size-4 shrink-0 rounded-full border border-slate-400" aria-hidden="true" />
                    <span className={`whitespace-pre-wrap ${shown.fallback ? "text-slate-400" : ""}`}>{shown.text}</span>
                  </li>
                );
              })}
            </ol>
          ) : null}
          {question.type === "true_false" ? (
            <ol className="space-y-2 text-sm">
              {(["true", "false"] as const).map((key) => (
                <li key={key} className="flex items-center gap-2">
                  <span className="inline-block size-4 shrink-0 rounded-full border border-slate-400" aria-hidden="true" />
                  <span className={trueFalse[key].fallback ? "text-slate-400" : ""}>{trueFalse[key].text}</span>
                </li>
              ))}
            </ol>
          ) : null}
          {question.type === "short_essay" ? (
            <textarea rows={4} disabled placeholder={t("q.essayAnswerPlaceholder")} className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-start" />
          ) : null}
        </div>
      )}
    </div>
  );
}
