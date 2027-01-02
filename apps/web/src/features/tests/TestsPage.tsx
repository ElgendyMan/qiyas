/** قوالب الوظائف وقائمة الاختبارات (US-C5 وUS-C8): «استخدام القالب» ينشئ مسودة بنسخة مجمدة، والقائمة بالحالة والأرشفة والنسخ. */

import type { JobTemplateSummary, TestDetail, TestListQuery, TestListResponse, TestStatusName, TestSummary } from "@qiyas/contracts";
import { validateTestRules } from "@qiyas/core/tests";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { testApi } from "../../shared/api.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { fieldNotes, issueText } from "../../shared/errors.js";
import { formatDate } from "../../shared/format.js";
import { countLabel } from "../../shared/plural.js";
import { Badge } from "../../shared/ui/Badge.js";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog.js";
import { Field } from "../../shared/ui/Field.js";
import { Modal } from "../../shared/ui/Modal.js";
import { Pagination } from "../../shared/ui/Pagination.js";
import { Select } from "../../shared/ui/Select.js";
import { navigate, useHashRoute } from "../../shared/useHashRoute.js";
import { useQuestionLabels } from "../questions/labels.js";

const PAGE_SIZE = 20;
const STATUSES: readonly TestStatusName[] = ["draft", "published", "archived"];
const STATUS_TONE = { draft: "slate", published: "green", archived: "amber" } as const;
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const DANGER = "rounded-lg border border-red-600 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-50";
const COPY = "rounded-lg border border-indigo-600 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";

/** عنوان الاختبار بلغة الواجهة أو باللغة الأخرى إن لم يكتب بها. */
function testTitle(test: TestSummary, lang: "ar" | "en", untitled: string): string {
  const title = lang === "ar" ? test.title_ar ?? test.title_en : test.title_en ?? test.title_ar;
  return title ?? untitled;
}

function TemplateCard({ template, disabled, onUse }: { template: JobTemplateSummary; disabled: boolean; onUse: (template: JobTemplateSummary) => void }) {
  const { t, lang } = useI18n();
  const labels = useQuestionLabels();
  const text = (ar: string, en: string) => (lang === "ar" ? ar : en);
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div>
        <h3 className="font-bold">{text(template.title_ar, template.title_en)}</h3>
        <p className="text-sm text-slate-500">{text(template.job_role_ar, template.job_role_en)}</p>
      </div>
      <p className="text-sm text-slate-600">{text(template.description_ar, template.description_en)}</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <li>{countLabel(t, lang, "question", template.question_count)}</li>
        <li>{countLabel(t, lang, "minute", template.duration_min)}</li>
        <li>{countLabel(t, lang, "point", template.total_points)}</li>
        <li>
          {t("tests.pass")}: {template.pass_threshold_pct}%
        </li>
        <li>{countLabel(t, lang, "attempt", template.attempts_allowed)}</li>
        <li>
          {t("tests.shuffle")}: {t(template.shuffle ? "tests.on" : "tests.off")}
        </li>
      </ul>
      <p className="text-xs text-slate-500">
        {t("tests.sections")}: {template.sections.map((item) => `${labels.section(item.section)} (${item.count})`).join(lang === "ar" ? "، " : ", ")}
      </p>
      <div className="mt-auto">
        <button type="button" disabled={disabled} onClick={() => onUse(template)} className={PRIMARY}>
          {t("tests.useTemplate")}
        </button>
      </div>
    </article>
  );
}

/** اختبار جديد بعنوان بلغة على الأقل (العنوان واجب عند الإنشاء) — القواعد والأسئلة تُحرَّر في الباني. */
function NewTestModal({ onClose, onCreated }: { onClose: () => void; onCreated: (test: TestDetail) => void }) {
  const { t, lang } = useI18n();
  const [title_ar, setTitleAr] = useState("");
  const [title_en, setTitleEn] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const serverNotes = useMemo(() => fieldNotes(error, lang, t("common.invalidValue")), [error, lang, t]);
  // نفس قاعدة الخادم: العنوان بلغة واحدة على الأقل (خطأها يقع على الحقلين)
  const issues = validateTestRules({ title_ar: title_ar.trim() || null, title_en: title_en.trim() || null }, ["title"]);

  const notes = (field: "title_ar" | "title_en"): string[] => {
    const texts = serverNotes.filter((note) => note.field === field).map((note) => note.text);
    if (submitted) {
      for (const issue of issues) if (issue.field === field && !texts.includes(issueText(issue, lang))) texts.push(issueText(issue, lang));
    }
    return texts;
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError(null);
    if (issues.length > 0) return;
    setBusy(true);
    try {
      onCreated(await testApi.create({ title_ar: title_ar.trim() || null, title_en: title_en.trim() || null }));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("tests.new")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">{t("tests.newBody")}</p>
        {notes("title_ar").length === 0 && notes("title_en").length === 0 ? <ErrorBanner error={error} /> : null}
        <Field label={t("builder.f_titleAr")} value={title_ar} maxLength={200} onChange={(event) => setTitleAr(event.target.value)} error={notes("title_ar")[0]} />
        <Field label={t("builder.f_titleEn")} value={title_en} maxLength={200} onChange={(event) => setTitleEn(event.target.value)} error={notes("title_en")[0]} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={BUTTON}>
            {t("common.cancel")}
          </button>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {t("tests.new")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TestsPage() {
  const { t, lang } = useI18n();
  const route = useHashRoute("/tests");
  const [status, setStatus] = useState<TestStatusName | "">(() => {
    const value = route.query.get("status") ?? "";
    return (STATUSES as readonly string[]).includes(value) ? (value as TestStatusName) : "";
  });
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [templates, setTemplates] = useState<JobTemplateSummary[] | null>(null);
  const [data, setData] = useState<TestListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  /** الاختبار المنتظر تأكيد الأرشفة (US-UX): نافذة موحدة بدل window.confirm. */
  const [confirmArchive, setConfirmArchive] = useState<TestSummary | null>(null);
  const [showNew, setShowNew] = useState(false);

  // القيمة الفارغة تعني «كل الحالات» ولا تُرسل
  const query = useMemo<TestListQuery>(() => ({ page, page_size: PAGE_SIZE, ...(status ? { status } : {}) }), [page, status]);

  useEffect(() => {
    let stale = false;
    testApi
      .templates()
      .then((found) => {
        if (!stale) setTemplates(found);
      })
      .catch(() => {
        if (!stale) setTemplates([]);
      });
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    let stale = false;
    setError(null);
    testApi
      .list(query)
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
  }, [query, refresh]);

  function applyStatus(next: TestStatusName | "") {
    setPage(1);
    setStatus(next);
  }

  async function applyTemplate(template: JobTemplateSummary) {
    setNotice("");
    setError(null);
    setBusy(template.id);
    try {
      // مسودة بقواعد القالب وأسئلته نسخًا مجمدة؛ القالب نفسه لا يتغير
      const created = await testApi.create({ template_id: template.id });
      navigate(`/tests/${created.id}`);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
    }
  }

  async function act(test: TestSummary, action: "archive" | "copy") {
    setNotice("");
    setError(null);
    setBusy(`${action}:${test.id}`);
    try {
      if (action === "archive") {
        await testApi.archive(test.id);
        setNotice(t("tests.archived"));
      } else {
        await testApi.copy(test.id);
        setNotice(t("tests.copied"));
      }
      setRefresh((count) => count + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
      setConfirmArchive(null);
    }
  }

  const templateList = templates ?? [];

  return (
    <div className="w-full max-w-6xl space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className="text-xl font-bold">{t("tests.templatesTitle")}</h2>
          <p className="text-sm text-slate-500">{t("tests.templatesSubtitle")}</p>
        </div>
        {templates === null ? (
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        ) : templateList.length === 0 ? (
          <p className="text-sm text-slate-500">{t("common.empty")}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {templateList.map((template) => (
              <TemplateCard key={template.id} template={template} disabled={busy !== null} onUse={(item) => void applyTemplate(item)} />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{t("tests.companyTitle")}</h2>
          </div>
          <button type="button" onClick={() => setShowNew(true)} className={PRIMARY}>
            {t("tests.new")}
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <Select
            label={t("tests.filterStatus")}
            value={status}
            onChange={(event) => applyStatus((event.target.value || "") as TestStatusName | "")}
            className="w-full sm:w-56"
          >
            <option value="">{t("common.all")}</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`tests.status_${value}`)}
              </option>
            ))}
          </Select>
        </div>

        {notice ? <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">{notice}</p> : null}
        <ErrorBanner error={error} />

        {data ? (
          data.items.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">{t("common.empty")}</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-3 text-start font-medium">{t("tests.colTitle")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.colRole")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.colQuestions")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.colPoints")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.colDuration")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.filterStatus")}</th>
                    <th className="p-3 text-start font-medium">{t("tests.colUpdated")}</th>
                    <th className="p-3" />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((test) => (
                    <tr key={test.id} className="border-t border-slate-100 align-top">
                      <td className="p-3 font-medium text-slate-900">{testTitle(test, lang, t("tests.untitled"))}</td>
                      <td className="p-3 text-slate-600">
                        {(lang === "ar" ? test.job_role ?? test.job_role_en : test.job_role_en ?? test.job_role) ?? (
                          <span className="text-slate-400">{t("tests.roleMissing")}</span>
                        )}
                      </td>
                      <td className="p-3">{countLabel(t, lang, "question", test.question_count)}</td>
                      <td className="p-3">{countLabel(t, lang, "point", test.total_points)}</td>
                      <td className="p-3">{countLabel(t, lang, "minute", test.duration_min)}</td>
                      <td className="p-3">
                        <Badge tone={STATUS_TONE[test.status]}>{t(`tests.status_${test.status}`)}</Badge>
                      </td>
                      <td className="p-3 whitespace-nowrap text-slate-500">{formatDate(test.updated_at, lang)}</td>
                      <td className="p-3">
                        <div className="flex flex-nowrap justify-end gap-2">
                          <button type="button" onClick={() => navigate(`/tests/${test.id}`)} className={BUTTON}>
                            {t("tests.open")}
                          </button>
                          {test.status !== "draft" ? (
                            <button type="button" onClick={() => navigate(`/tests/${test.id}/results`)} className={BUTTON}>
                              {t("tests.results")}
                            </button>
                          ) : null}
                          {test.status === "published" ? (
                            <button type="button" disabled={busy !== null} onClick={() => setConfirmArchive(test)} className={DANGER}>
                              {t("tests.archive")}
                            </button>
                          ) : null}
                          {test.status !== "draft" ? (
                            <button type="button" disabled={busy !== null} aria-busy={busy === `copy:${test.id}`} onClick={() => void act(test, "copy")} className={COPY}>
                              {t("tests.copy")}
                            </button>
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
          <p className="text-sm text-slate-500">{t("common.loading")}</p>
        )}

        {data ? <Pagination page={data.page} totalPages={data.total_pages} total={data.total} onPage={setPage} /> : null}
      </section>

      {showNew ? (
        <NewTestModal
          onClose={() => setShowNew(false)}
          onCreated={(test) => {
            setShowNew(false);
            navigate(`/tests/${test.id}`);
          }}
        />
      ) : null}

      {confirmArchive ? (
        <ConfirmDialog
          body={t("tests.confirmArchive", { title: testTitle(confirmArchive, lang, t("tests.untitled")) })}
          confirmLabel={t("tests.archive")}
          busy={busy !== null}
          onConfirm={() => void act(confirmArchive, "archive")}
          onClose={() => setConfirmArchive(null)}
        />
      ) : null}
    </div>
  );
}
