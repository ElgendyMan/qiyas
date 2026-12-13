/** ملتقط أسئلة الباني (US-C6): بنك الأسئلة وأسئلة الشركة بالفلاتر والبحث نفسها، تحديد متعدد، وحد المتبقي حتى 100 سؤال. */

import type { QuestionListResponse, QuestionSnapshot, QuestionView } from "@qiyas/contracts";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { questionApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { Badge } from "../../shared/ui/Badge.js";
import { Modal } from "../../shared/ui/Modal.js";
import { Pagination } from "../../shared/ui/Pagination.js";
import { useDebouncedValue } from "../../shared/useDebouncedValue.js";
import { useQuestionLabels } from "../questions/labels.js";
import { QuestionFilterBar } from "../questions/QuestionFilterBar.js";
import { QuestionPreview } from "../questions/QuestionPreview.js";
import { EMPTY_FILTERS, type Filters, listQuery } from "../questions/questions-logic.js";
import { MAX_TEST_QUESTIONS, type QuestionPick, rowKey } from "./builder-logic.js";

const SOURCES = ["bank", "company"] as const;
type Source = (typeof SOURCES)[number];
const BUTTON = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";

/** لقطة السؤال كما ستُعرض في الباني (حقول اللقطة فقط). */
function snapshotOfView(view: QuestionView): QuestionSnapshot {
  return {
    type: view.type,
    speciality: view.speciality,
    section: view.section,
    title_ar: view.title_ar,
    title_en: view.title_en,
    options: view.options,
    correct_answer: view.correct_answer,
    difficulty: view.difficulty,
    max_answer_chars: view.max_answer_chars,
  };
}

interface Props {
  /** مفاتيح الأسئلة المضافة مسبقًا (source:id): تظهر معطلة بوسم «مضاف». */
  added: ReadonlySet<string>;
  /** عدد ما يمكن إضافته قبل بلوغ حد 100 سؤال. */
  remaining: number;
  onAdd: (picks: QuestionPick[]) => void;
  onClose: () => void;
}

export function QuestionPicker({ added, remaining, onAdd, onClose }: Props) {
  const { t } = useI18n();
  const labels = useQuestionLabels();
  const [source, setSource] = useState<Source>("bank");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<QuestionListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [selected, setSelected] = useState<ReadonlyMap<string, QuestionView>>(() => new Map());
  const [preview, setPreview] = useState<QuestionView | null>(null);

  const debouncedSearch = useDebouncedValue(searchText.trim());
  const params = useMemo(() => listQuery({ ...filters, q: debouncedSearch }, page), [filters, debouncedSearch, page]);

  // بحث حي: يصبح فلترًا بعد توقف الكتابة ويبدأ من الصفحة الأولى
  useEffect(() => {
    if (debouncedSearch !== filters.q) {
      setPage(1);
      setFilters((current) => ({ ...current, q: debouncedSearch }));
    }
  }, [debouncedSearch]);

  useEffect(() => {
    let stale = false;
    setError(null);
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
  }, [source, params]);

  function apply(next: Filters) {
    setPage(1);
    setFilters(next);
  }

  function toggle(view: QuestionView) {
    const key = rowKey(view.source, view.id);
    if (added.has(key)) return;
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(key)) next.delete(key);
      else {
        if (current.size >= remaining) return current;
        next.set(key, view);
      }
      return next;
    });
  }

  function add() {
    onAdd(
      [...selected.values()].map((view) => ({ source: view.source, question_id: view.id, snapshot: snapshotOfView(view) })),
    );
  }

  return (
    <Modal title={t("builder.pickerTitle")} onClose={onClose} wide>
      <div className="space-y-4">
        <div role="tablist" aria-label={t("nav.questions")} className="inline-flex rounded-xl border border-slate-200 p-1">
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

        {remaining === 0 ? <p className="text-sm text-amber-700">{t("builder.limit", { max: MAX_TEST_QUESTIONS })}</p> : null}
        <ErrorBanner error={error} />

        {data ? (
          data.items.length === 0 ? (
            <p className="text-sm text-slate-500">{t("common.empty")}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-2" aria-label={t("builder.add")} />
                    <th className="p-3 text-start font-medium">{t("browse.colQuestion")}</th>
                    <th className="p-3 text-start font-medium">{t("q.speciality")}</th>
                    <th className="p-3 text-start font-medium">{t("q.section")}</th>
                    <th className="p-3 text-start font-medium">{t("q.type")}</th>
                    <th className="p-3" />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((question) => {
                    const key = rowKey(question.source, question.id);
                    const isAdded = added.has(key);
                    const checked = selected.has(key);
                    // المضاف مسبقًا لا يُحدد، والتحديد الجديد لا يتجاوز المتبقي من الحد
                    const blocked = isAdded || (!checked && selected.size >= remaining);
                    return (
                      <tr key={key} className="border-t border-slate-100 align-top">
                        <td className="p-2">
                          <input
                            type="checkbox"
                            aria-label={labels.text(question)}
                            checked={checked}
                            disabled={blocked}
                            onChange={() => toggle(question)}
                          />
                        </td>
                        <td className="max-w-xs p-3">
                          <p dir="auto" className="whitespace-pre-wrap text-slate-900">
                            {labels.text(question)}
                          </p>
                          {question.missing_field ? (
                            <Badge tone="amber" title={t("q.missingHint")}>
                              {t("q.missing")}
                            </Badge>
                          ) : null}
                          {isAdded ? <Badge>{t("builder.alreadyAdded")}</Badge> : null}
                        </td>
                        <td className="p-3">{labels.speciality(question.speciality)}</td>
                        <td className="p-3">{labels.section(question.section)}</td>
                        <td className="p-3">{labels.type(question.type)}</td>
                        <td className="p-3">
                          <button type="button" onClick={() => setPreview(question)} className="rounded-lg border border-slate-300 px-2 py-1 text-sm hover:bg-slate-50">
                            {t("browse.preview")}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        )}

        {data ? <Pagination page={data.page} totalPages={data.total_pages} total={data.total} onPage={setPage} /> : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
            {t("common.cancel")}
          </button>
          <button type="button" disabled={selected.size === 0} onClick={add} className={BUTTON}>
            {t("builder.pickerAdd", { count: selected.size })}
          </button>
        </div>
      </div>

      {preview ? (
        <Modal title={t("q.previewTitle")} onClose={() => setPreview(null)}>
          <QuestionPreview question={preview} mode="both" />
        </Modal>
      ) : null}
    </Modal>
  );
}
