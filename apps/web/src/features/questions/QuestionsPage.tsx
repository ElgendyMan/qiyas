/** تصفح بنك الأسئلة وأسئلة الشركة (US-C3): فلاتر وبحث نصي بالصياغتين وصفحات من 20، والفلاتر تثبت عند التنقل بين الصفحات. */

import type { QuestionListResponse, QuestionView } from "@qiyas/contracts";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { questionApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { detailsOf, errorCode } from "../../shared/errors.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Loading } from "../../shared/ui/Loading.js";
import { Modal } from "../../shared/ui/Modal.js";
import { Pagination } from "../../shared/ui/Pagination.js";
import { useDebouncedValue } from "../../shared/useDebouncedValue.js";
import { navigate, replaceHash, useHashRoute } from "../../shared/useHashRoute.js";
import { useQuestionLabels } from "./labels.js";
import { QuestionFilterBar } from "./QuestionFilterBar.js";
import { QuestionPreview } from "./QuestionPreview.js";
import { type Filters, filtersFromUrl, listQuery, listUrl, pageFromUrl } from "./questions-logic.js";

type Source = "bank" | "company";
const SOURCES: Source[] = ["bank", "company"];
const SECONDARY = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

export function QuestionsPage() {
  const { t } = useI18n();
  const labels = useQuestionLabels();
  const route = useHashRoute("/questions");
  // الفلاتر ورقم الصفحة تبقى في الرابط: العودة من التعديل أو الحذف تستعيدها
  const [initial] = useState(() => ({
    source: (route.query.get("source") === "company" ? "company" : "bank") as Source,
    filters: filtersFromUrl(route.query),
    page: pageFromUrl(route.query),
    deleted: route.query.get("deleted") === "1",
  }));
  const [source, setSource] = useState<Source>(initial.source);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [searchText, setSearchText] = useState(initial.filters.q);
  const [page, setPage] = useState(initial.page);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<QuestionListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState(initial.deleted ? t("browse.deleted") : "");
  const [rejectedTest, setRejectedTest] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** السؤال المنتظر تأكيد حذفه (US-UX): نافذة موحدة بدل window.confirm. */
  const [confirmRemove, setConfirmRemove] = useState<QuestionView | null>(null);
  const [preview, setPreview] = useState<QuestionView | null>(null);

  const params = useMemo(() => listQuery(filters, page), [filters, page]);

  // البحث الحي: نص البحث يصبح فلترًا بعد توقف الكتابة ويبدأ من الصفحة الأولى
  const debouncedSearch = useDebouncedValue(searchText.trim());
  useEffect(() => {
    if (debouncedSearch !== filters.q) {
      setPage(1);
      setFilters((current) => ({ ...current, q: debouncedSearch }));
    }
  }, [debouncedSearch]);

  useEffect(() => {
    let stale = false;
    setError(null);
    replaceHash(listUrl(source, params));
    questionApi
      .list(source, params)
      .then((result) => {
        if (!stale) setData(result);
      })
      .catch((caught) => {
        if (stale) return;
        setData(null);
        setError(caught);
      });
    return () => {
      stale = true;
    };
  }, [source, params, refresh]);

  function apply(next: Filters) {
    setNotice("");
    setRejectedTest(null);
    setFilters(next);
    setPage(1);
  }

  async function remove(question: QuestionView) {
    setNotice("");
    setError(null);
    setRejectedTest(null);
    setConfirmRemove(null);
    // وسم «مستخدم» (القاعدة 4): الخادم يرفض الحذف برسالته، فهو مصدر الرسالة الواحد
    setBusyId(question.id);
    try {
      await questionApi.remove(question.id);
      setNotice(t("browse.deleted"));
      // حذف آخر سؤال في صفحة غير الأولى يعيد إلى الصفحة السابقة
      if (data && data.items.length === 1 && page > 1) setPage(page - 1);
      else setRefresh((count) => count + 1);
    } catch (caught) {
      setError(caught);
      if (errorCode(caught) === "QUESTION_IN_USE") {
        const testId = detailsOf(caught).test_id;
        setRejectedTest(typeof testId === "string" ? testId : null);
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="w-full max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{source === "bank" ? t("browse.bankTitle") : t("browse.companyTitle")}</h2>
          <p className="mt-1 text-sm text-slate-500">{source === "bank" ? t("browse.subtitleBank") : t("browse.subtitleCompany")}</p>
        </div>
        {source === "company" ? (
          <button type="button" onClick={() => navigate(`/questions/new?from=${encodeURIComponent(listUrl(source, params))}`)} className={`${SECONDARY} bg-sky-700 text-white hover:bg-sky-800`}>
            {t("browse.new")}
          </button>
        ) : null}
      </div>

      <div role="tablist" aria-label={t("nav.questions")} className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {SOURCES.map((item) => (
          <button
            key={item}
            role="tab"
            type="button"
            aria-selected={source === item}
            onClick={() => {
              setPage(1);
              setSource(item);
            }}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium ${source === item ? "bg-sky-700 text-white" : "hover:bg-slate-100"}`}
          >
            {t(`browse.tab_${item}`)}
          </button>
        ))}
      </div>

      <QuestionFilterBar filters={filters} searchText={searchText} onSearchText={setSearchText} onChange={apply} />

      {notice ? <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p> : null}
      <ErrorBanner error={error} />
      {rejectedTest ? (
        <button type="button" onClick={() => navigate(`/tests/${rejectedTest}`)} className="text-sm text-sky-700 hover:underline">
          {t("browse.openTest")}
        </button>
      ) : null}

      {data ? (
        data.items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">{t("common.empty")}</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-3 text-start font-medium">{t("browse.colQuestion")}</th>
                  <th className="p-3 text-start font-medium">{t("q.speciality")}</th>
                  <th className="p-3 text-start font-medium">{t("q.section")}</th>
                  <th className="p-3 text-start font-medium">{t("q.type")}</th>
                  <th className="p-3 text-start font-medium">{t("q.difficulty")}</th>
                  <th className="p-3 text-start font-medium">{t("q.languages")}</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((question) => (
                  <tr key={question.id} className="border-t border-slate-100 align-top">
                    <td className="p-3">
                      <p className="max-w-md whitespace-pre-wrap text-slate-900" dir="auto">
                        {labels.text(question)}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {question.missing_field ? (
                          <Badge tone="amber" title={`${t(question.missing_field === "title_en" ? "q.missingEn" : "q.missingAr")} — ${t("q.missingHint")}`}>
                            {t("q.missing")}
                          </Badge>
                        ) : null}
                        {question.is_used_in_published ? (
                          <Badge tone="sky" title={t("q.usedHint")}>
                            {t("q.used")}
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="p-3">{labels.speciality(question.speciality)}</td>
                    <td className="p-3">{labels.section(question.section)}</td>
                    <td className="p-3">{labels.type(question.type)}</td>
                    <td className="p-3">{labels.difficulty(question.difficulty)}</td>
                    <td className="p-3 whitespace-nowrap">{labels.languages(question)}</td>
                    <td className="p-3">
                      <div className="flex flex-nowrap justify-end gap-2">
                        <button type="button" onClick={() => setPreview(question)} className={SECONDARY}>
                          {t("browse.preview")}
                        </button>
                        {source === "company" ? (
                          <>
                            <button type="button" onClick={() => navigate(`/questions/${question.id}/edit?from=${encodeURIComponent(listUrl(source, params))}`)} className={SECONDARY}>
                              {t("common.edit")}
                            </button>
                            <button type="button" disabled={busyId !== null} onClick={() => (question.is_used_in_published ? void remove(question) : setConfirmRemove(question))} className={SECONDARY}>
                              {t("common.delete")}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <Loading className="py-2" />
      )}

      {data ? <Pagination page={data.page} totalPages={data.total_pages} total={data.total} onPage={setPage} /> : null}

      {preview ? (
        <Modal title={t("q.previewTitle")} onClose={() => setPreview(null)}>
          <QuestionPreview question={preview} mode="both" />
        </Modal>
      ) : null}

      {confirmRemove ? (
        <ConfirmDialog
          body={t("form.deleteConfirm")}
          confirmLabel={t("common.delete")}
          busy={busyId !== null}
          onConfirm={() => void remove(confirmRemove)}
          onClose={() => setConfirmRemove(null)}
        />
      ) : null}
    </div>
  );
}
