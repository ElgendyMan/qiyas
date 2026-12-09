import { useI18n } from "../../i18n/index.js";
import { countLabel } from "../plural.js";

/** ترقيم الصفحات: السابق/التالي مع رقم الصفحة وعدد النتائج؛ الفلاتر لا تتغير عند التنقل. */
export function Pagination({ page, totalPages, total, onPage }: { page: number; totalPages: number; total: number; onPage: (page: number) => void }) {
  const { t, lang } = useI18n();
  const button = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-40";
  return (
    <nav aria-label={t("common.pageOf", { page, total: totalPages })} className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-slate-500">{countLabel(t, lang, "result", total)}</span>
      <div className="flex items-center gap-3">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t("common.prev")}
        </button>
        <span className="text-slate-600">{t("common.pageOf", { page, total: Math.max(totalPages, 1) })}</span>
        <button type="button" className={button} disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          {t("common.next")}
        </button>
      </div>
    </nav>
  );
}
