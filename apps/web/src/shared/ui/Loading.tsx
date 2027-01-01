import { useI18n } from "../../i18n/index.js";

/** مؤشر تحميل: نقطة دوّارة مع النص — أسرع إيحاءً بالحالة من نص ساكن. */
export function Loading({ className = "py-8 text-center" }: { className?: string }) {
  const { t } = useI18n();
  return (
    <p role="status" className={`${className} text-sm text-slate-500`}>
      <span
        aria-hidden="true"
        className="me-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-sky-700 align-[-2px]"
      />
      {t("common.loading")}
    </p>
  );
}
