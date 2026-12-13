/** تسميات تعدادات الأسئلة بلغة الواجهة — مشتركة بين التصفح والنموذج والباني. */

import type { QuestionSectionName, QuestionSnapshot, QuestionType, SpecialityName } from "@qiyas/contracts";
import { useI18n } from "../../i18n/index.js";

export function useQuestionLabels() {
  const { t, lang } = useI18n();
  return {
    t,
    lang,
    speciality: (value: SpecialityName) => t(`q.speciality_${value}`),
    section: (value: QuestionSectionName) => t(`q.section_${value}`),
    type: (value: QuestionType) => t(`q.type_${value}`),
    difficulty: (value: number) => t(`q.difficulty_${value}`),
    /** نص السؤال بلغة الواجهة، وباللغة الأخرى إن لم يكتب بها. */
    text: (question: Pick<QuestionSnapshot, "title_ar" | "title_en">): string =>
      ((lang === "ar" ? question.title_ar ?? question.title_en : question.title_en ?? question.title_ar) ?? ""),
    /** وسم اللغات المكتوبة: الصياغتان، أو واحدة منهما. */
    languages: (question: Pick<QuestionSnapshot, "title_ar" | "title_en">): string =>
      question.title_ar && question.title_en ? t("q.lang_both") : question.title_ar ? t("q.lang_ar") : t("q.lang_en"),
  };
}
