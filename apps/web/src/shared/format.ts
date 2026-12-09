import type { Lang } from "../i18n/index.js";

/** تاريخ مختصر بلغة الواجهة وبأرقام لاتينية (حتى في العربية) — مثل تاريخ آخر تحديث للاختبار. */
export function formatDate(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
}
