import type { I18nValue } from "../i18n/index.js";

/** المعدودات التي تُعرض مع العدد في الواجهة. */
export type CountKind = "question" | "minute" | "point" | "attempt" | "second" | "result" | "use" | "day";

/**
 * لفظ العدد مع معدوده بالعربية: واحد (معدود مفرد)، اثنان (مثنى مرفوع)، 3–10 (جمع)،
 * ثم 11 وأكثر (مفرد مفصول بالتنوين)؛ والصفر والكسور تأخذ صورة الجمع. أما الإنجليزية فمفرد/جمع.
 */
export function countLabel(t: I18nValue["t"], lang: I18nValue["lang"], kind: CountKind, count: number): string {
  if (lang !== "ar") return t(`count.${kind}.${count === 1 ? "one" : "many"}`, { count });
  if (count === 1) return t(`count.${kind}.one`, { count });
  if (count === 2) return t(`count.${kind}.two`, { count });
  return t(`count.${kind}.${count <= 10 ? "few" : "many"}`, { count });
}
