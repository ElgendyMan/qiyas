/** قسم الدعوات البريدية (US-C9): دفعة بلصق أو ملف CSV مع معاينة الرسالة ولغتها، ونتيجة الإرسال، وقائمة الحالات الخمس وإعادة الإرسال الفردي. */
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  INVITATION_STATUSES,
  RESENDABLE_STATUSES,
  type InvitationListQuery,
  type InvitationListResponse,
  type InvitationPreview,
  type InvitationStatusName,
  type InvitationSummary,
} from "@qiyas/contracts";
import { useI18n } from "../../i18n/index.js";
import { sharingApi } from "../../shared/api.js";
import { bannerFor, fieldNotes } from "../../shared/errors.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { formatDateTime } from "../../shared/format.js";
import { countLabel } from "../../shared/plural.js";
import { Badge } from "../../shared/ui/Badge.js";
import { Field } from "../../shared/ui/Field.js";
import { FieldError } from "../../shared/ui/FieldError.js";
import { Pagination } from "../../shared/ui/Pagination.js";
import { Select } from "../../shared/ui/Select.js";
import { useDebouncedValue } from "../../shared/useDebouncedValue.js";
import { prepareInvitations } from "./sharing-logic.js";

const PAGE_SIZE = 20;
const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const NOTICE = "rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700";
const CARD = "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const TEXTAREA = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200";
const CHIP = "rounded-full border px-3 py-1 text-sm disabled:opacity-50";
const CHIP_ACTIVE = `${CHIP} border-sky-300 bg-sky-50 font-medium text-sky-700`;
const CHIP_IDLE = `${CHIP} border-slate-300 hover:bg-slate-50`;
const STATUS_TONE: Record<InvitationStatusName, "slate" | "sky" | "amber" | "green" | "red"> = { sent: "slate", opened: "sky", started: "amber", completed: "green", expired: "red" };
/** نص المشكلة المحلية عند حقلها: الفراغ (لا طلب يُرسل) وحجم الملف فوق سقف نص CSV. */
const LOCAL_ISSUES = {
  paste: { empty: "share.emptyInput", tooBig: "share.fileTooBig" },
  file: { empty: "share.fileEmpty", tooBig: "share.fileTooBig" },
} as const;

function StatusChip({ active, label, count, onClick }: { active: boolean; label: string; count: number | undefined; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={active ? CHIP_ACTIVE : CHIP_IDLE}>
      {label} ({count ?? "…"})
    </button>
  );
}

export function InvitationsSection({ testId, open }: { testId: string; open: boolean }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<"paste" | "file">("paste");
  const [paste, setPaste] = useState("");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [locale, setLocale] = useState<"ar" | "en" | "">("");
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [localIssue, setLocalIssue] = useState<{ field: "paste" | "file"; problem: "empty" | "tooBig" } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [resent, setResent] = useState("");
  const [refresh, setRefresh] = useState(0);

  const [status, setStatus] = useState<InvitationStatusName | "">("");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 400);
  const [list, setList] = useState<InvitationListResponse | null>(null);
  const [listError, setListError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // المعاينة بلغة الاختيار؛ وبلا لغة مختارة تعيدها الخادم باللغة الافتراضية للشركة فتُثبت القائمة عليها
  useEffect(() => {
    if (!open) return;
    let stale = false;
    sharingApi
      .invitationPreview(testId, locale || undefined)
      .then((found) => {
        if (stale) return;
        setPreview(found);
        setPreviewError(null);
        if (!locale) setLocale(found.locale);
      })
      .catch((caught) => {
        if (stale) return;
        setPreview(null);
        setPreviewError(caught);
      });
    return () => {
      stale = true;
    };
  }, [testId, open, locale]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // القيمة الفارغة تعني «كل الحالات» ولا تُرسل
  const query = useMemo<InvitationListQuery>(
    () => ({ page, page_size: PAGE_SIZE, ...(status ? { status } : {}), ...(debouncedSearch ? { q: debouncedSearch } : {}) }),
    [page, status, debouncedSearch],
  );

  useEffect(() => {
    let stale = false;
    setListError(null);
    sharingApi
      .invitations(testId, query)
      .then((found) => {
        if (!stale) setList(found);
      })
      .catch((caught) => {
        if (stale) return;
        setList(null);
        setListError(caught);
      });
    return () => {
      stale = true;
    };
  }, [testId, query, refresh]);

  function applyStatus(next: InvitationStatusName | "") {
    setPage(1);
    setStatus(next);
  }

  async function readFile(picked: File | undefined) {
    setLocalIssue(null);
    setSendError(null);
    if (!picked) {
      setFile(null);
      return;
    }
    // تعذّرت قراءته: يُعامل فارغًا فتظهر رسالة الملف الفارغ بدل تعليق النموذج
    try {
      setFile({ name: picked.name, text: await picked.text() });
    } catch {
      setFile({ name: picked.name, text: "" });
    }
  }

  const serverNotes = useMemo(() => fieldNotes(sendError, lang, t("common.invalidValue")), [sendError, lang, t]);
  // أخطاء الحقول تظهر عند حقلها: البريدات الملصوقة اسمها في الخادم emails، والملف csv_text
  const shown = (field: string) => field === "emails" || field === "csv_text";
  const banner = bannerFor(sendError, serverNotes, shown, t("common.fixFields"), (field) => field);
  const localText = (field: "paste" | "file") => (mode === field && localIssue?.field === field ? t(LOCAL_ISSUES[field][localIssue.problem]) : undefined);
  const pasteError = serverNotes.find((note) => note.field === "emails")?.text ?? localText("paste");
  const fileError = serverNotes.find((note) => note.field === "csv_text")?.text ?? localText("file");

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prepared = prepareInvitations({ mode, paste, fileText: file?.text ?? null }, locale);
    if (prepared.problem) {
      // مشكلة محلية فقط (فراغ أو حجم): الصياغة والتكرار وسقف الدفعة يحكمها الخادم
      setLocalIssue({ field: prepared.field, problem: prepared.problem });
      return;
    }
    setLocalIssue(null);
    setSendError(null);
    setNotice("");
    setSending(true);
    try {
      const result = await sharingApi.sendInvitations(testId, prepared.request);
      setNotice(t("share.sent", { sent: result.sent, created: result.created, resent: result.resent, skipped: result.skipped, date: formatDateTime(result.expires_at, lang) }));
      setPaste("");
      setFile(null);
      setPage(1);
      setRefresh((count) => count + 1);
    } catch (caught) {
      setSendError(caught);
    } finally {
      setSending(false);
    }
  }

  async function resend(item: InvitationSummary) {
    setBusy(item.id);
    setListError(null);
    setResent("");
    try {
      // بلغة الدعوة نفسها: طلب بلا لغة
      const result = await sharingApi.resendInvitation(item.id);
      setResent(t("share.resent", { email: item.candidate_email, date: formatDateTime(result.expires_at, lang) }));
      setRefresh((count) => count + 1);
    } catch (caught) {
      setListError(caught);
    } finally {
      setBusy(null);
    }
  }

  const counts = list?.counts;

  return (
    <section className={CARD}>
      <div>
        <h3 className="font-bold">{t("share.invTitle")}</h3>
        <p className="text-sm text-slate-500">{t("share.invBody")}</p>
      </div>

      {open ? (
        <form onSubmit={send} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={mode === "paste"} onClick={() => setMode("paste")} className={mode === "paste" ? CHIP_ACTIVE : CHIP_IDLE}>
              {t("share.mode_paste")}
            </button>
            <button type="button" aria-pressed={mode === "file"} onClick={() => setMode("file")} className={mode === "file" ? CHIP_ACTIVE : CHIP_IDLE}>
              {t("share.mode_file")}
            </button>
          </div>

          {mode === "paste" ? (
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">{t("share.pasteLabel")}</span>
              <textarea value={paste} onChange={(event) => setPaste(event.target.value)} rows={5} dir="ltr" placeholder={t("share.pastePlaceholder")} className={TEXTAREA} />
              <FieldError message={pasteError} />
            </label>
          ) : (
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-slate-700">{t("share.fileLabel")}</span>
              <input type="file" accept=".csv,text/csv,text/plain" onChange={(event) => void readFile(event.target.files?.[0])} className="block w-full text-sm text-slate-600" />
              <span className="mt-1 block text-xs text-slate-500">{t("share.fileHint")}</span>
              <FieldError message={fileError} />
            </label>
          )}

          <Select label={t("share.f_lang")} value={locale} onChange={(event) => setLocale(event.target.value as "ar" | "en")} className="w-full sm:w-56">
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </Select>

          {preview ? (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <p className="font-medium">{t("share.previewTitle")}</p>
              <p>
                <span className="text-slate-500">{t("share.previewSubject")}: </span>
                {preview.subject}
              </p>
              <p dir="auto" className="whitespace-pre-wrap text-slate-700">
                {preview.body}
              </p>
            </div>
          ) : previewError ? (
            <ErrorBanner error={previewError} fallbackAr={t("share.previewLoadError")} />
          ) : (
            <p className="text-sm text-slate-500">{t("common.loading")}</p>
          )}

          <ErrorBanner text={banner?.text} />
          <button type="submit" disabled={sending} className={PRIMARY}>
            {t(sending ? "share.sending" : "share.send")}
          </button>
        </form>
      ) : null}

      {notice ? (
        <p role="status" className={NOTICE}>
          {notice}
        </p>
      ) : null}
      {resent ? (
        <p role="status" className={NOTICE}>
          {resent}
        </p>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2">
          <StatusChip active={status === ""} label={t("common.all")} count={counts?.total} onClick={() => applyStatus("")} />
          {INVITATION_STATUSES.map((value) => (
            <StatusChip key={value} active={status === value} label={t(`share.status_${value}`)} count={counts ? counts[value] : undefined} onClick={() => applyStatus(value)} />
          ))}
        </div>
        <Field label={t("common.search")} type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 sm:w-64" />
      </div>

      <ErrorBanner error={listError} />

      {list ? (
        list.items.length === 0 ? (
          <p className="text-sm text-slate-500">{t("share.invEmpty")}</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-3 text-start font-medium">{t("share.colEmail")}</th>
                    <th className="p-3 text-start font-medium">{t("share.colName")}</th>
                    <th className="p-3 text-start font-medium">{t("share.colStatus")}</th>
                    <th className="p-3 text-start font-medium">{t("share.colLocale")}</th>
                    <th className="p-3 text-start font-medium">{t("share.colSent")}</th>
                    <th className="p-3 text-start font-medium">{t("share.colExpiresInv")}</th>
                    <th className="p-3" />
                  </tr>
                </thead>
                <tbody>
                  {list.items.map((item) => (
                    <tr key={item.id} className="border-t border-slate-100 align-top">
                      <td dir="ltr" className="p-3 text-start text-slate-900">
                        {item.candidate_email}
                      </td>
                      <td className="p-3 text-slate-600">{item.candidate_name}</td>
                      <td className="p-3">
                        <Badge tone={STATUS_TONE[item.status]}>{t(`share.status_${item.status}`)}</Badge>
                      </td>
                      <td className="p-3 text-slate-600">{item.locale === "ar" ? "العربية" : "English"}</td>
                      <td className="p-3 whitespace-nowrap text-slate-500">{formatDateTime(item.sent_at, lang)}</td>
                      <td className="p-3 whitespace-nowrap text-slate-500">{formatDateTime(item.expires_at, lang)}</td>
                      <td className="p-3">
                        {RESENDABLE_STATUSES.includes(item.status) ? (
                          <button type="button" disabled={busy !== null} onClick={() => void resend(item)} className={BUTTON}>
                            {t("share.resend")}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={list.page} totalPages={list.total_pages} total={list.total} onPage={setPage} />
          </>
        )
      ) : (
        <p className="text-sm text-slate-500">{t("common.loading")}</p>
      )}
    </section>
  );
}
