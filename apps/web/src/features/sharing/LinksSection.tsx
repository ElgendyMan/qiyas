/** قسم الرابط العام (US-C10): إنشاء بسقف وتاريخ انتهاء إلزامي، عرض الرابط مرة واحدة مع زر نسخ وعداد المتبقي، وإيقاف فوري واستئناف. */

import { type CreatedLink, type LinkStateName, type LinkSummary, MAX_LINK_USES, MIN_LINK_USES } from "@qiyas/contracts";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { sharingApi } from "../../shared/api.js";
import { copyText } from "../../shared/clipboard.js";
import { ErrorBanner } from "../../shared/ErrorBanner.js";
import { bannerFor, fieldNotes } from "../../shared/errors.js";
import { formatDateTime } from "../../shared/format.js";
import { countLabel } from "../../shared/plural.js";
import { Badge } from "../../shared/ui/Badge.js";
import { FieldError } from "../../shared/ui/FieldError.js";
import { Loading } from "../../shared/ui/Loading.js";
import { Modal } from "../../shared/ui/Modal.js";
import { NumberField } from "../../shared/ui/NumberField.js";
import { localInputOf, localInputToIso } from "./sharing-logic.js";

const BUTTON = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
const PRIMARY = "rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50";
const NOTICE = "rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700";
const CARD = "space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const INPUT = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200";
const TONE = { active: "green", paused: "amber", exhausted: "red", expired: "slate" } as const satisfies Record<LinkStateName, string>;
/** أدنى تاريخ يقبله الحقل: بعد خمس دقائق من اللحظة، حتى لا يقع التاريخ المختار في الماضي لحظة الضغط. */
const MIN_LEAD_MS = 5 * 60_000;

/** قيمة حقل التاريخ المحلي إن كانت لحظة صالحة في المستقبل (قاعدة الخادم نفسها: تاريخ الانتهاء إلزامي). */
const futureIso = (value: string): string | null => {
  const iso = localInputToIso(value);
  return iso !== null && Date.parse(iso) > Date.now() ? iso : null;
};

/** رابط جديد: السقف من 1 إلى 500 وتاريخ انتهاء إلزامي في المستقبل (US-C10). */
function NewLinkModal({ testId, onClose, onCreated }: { testId: string; onClose: () => void; onCreated: (link: CreatedLink) => void }) {
  const { t, lang } = useI18n();
  const [maxUses, setMaxUses] = useState("50");
  const [expiresAt, setExpiresAt] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const serverNotes = useMemo(() => fieldNotes(error, lang, t("common.invalidValue")), [error, lang, t]);
  // كل ملاحظات الحقول تظهر عند حقولها، فملخص الشريط جملة التصحيح
  const banner = useMemo(() => bannerFor(error, serverNotes, () => true, t("common.fixFields"), (field) => field), [error, serverNotes, t]);

  // فحص محلي بقواعد الخادم نفسها: عدد صحيح في المدى، ولحظة في المستقبل
  const localIssue = (field: "max_uses" | "expires_at"): string | undefined =>
    field === "max_uses"
      ? Number.isInteger(Number(maxUses)) && Number(maxUses) >= MIN_LINK_USES && Number(maxUses) <= MAX_LINK_USES
        ? undefined
        : t("share.maxUsesInvalid")
      : futureIso(expiresAt) === null
        ? t("share.expiresInvalid")
        : undefined;
  // عند الحقل: رسالة الخادم أولًا (تُمحى مع الإرسال التالي ليحكم من جديد)، وإلا فحص محلي بعد أول إرسال
  const note = (field: "max_uses" | "expires_at") => serverNotes.find((item) => item.field === field)?.text ?? (submitted ? localIssue(field) : undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setError(null);
    const iso = futureIso(expiresAt);
    // يحكم الإرسال على القيم الحالية لا على ملاحظات الجولة السابقة
    if (localIssue("max_uses") || iso === null) return;
    setBusy(true);
    try {
      onCreated(await sharingApi.createLink(testId, { max_uses: Number(maxUses), expires_at: iso }));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("share.newLink")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">{t("share.linksBody")}</p>
        <NumberField label={t("share.f_maxUses")} value={maxUses} min={MIN_LINK_USES} max={MAX_LINK_USES} step={1} error={note("max_uses")} onChange={(event) => setMaxUses(event.target.value)} />
        <label className="block">
          <span className="mb-1 block text-sm font-medium text-slate-700">{t("share.f_expiresAt")}</span>
          <input type="datetime-local" value={expiresAt} min={localInputOf(new Date(Date.now() + MIN_LEAD_MS))} onChange={(event) => setExpiresAt(event.target.value)} className={INPUT} />
          <FieldError message={note("expires_at")} />
        </label>
        <ErrorBanner text={banner?.text} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={BUTTON}>
            {t("common.cancel")}
          </button>
          <button type="submit" disabled={busy} className={PRIMARY}>
            {t("share.create")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function LinksSection({ testId, open }: { testId: string; open: boolean }) {
  const { t, lang } = useI18n();
  const [links, setLinks] = useState<LinkSummary[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [showNew, setShowNew] = useState(false);
  // الرابط الكامل يعوده الخادم عند الإنشاء فقط (لا يُحفظ بعدها إلا تجزئته): تظهر بطاقته مرة واحدة، ويحل كل جديد محل القديم
  const [fresh, setFresh] = useState<CreatedLink | null>(null);
  const [copyNote, setCopyNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    sharingApi
      .links(testId)
      .then((found) => {
        if (!stale) setLinks(found);
      })
      .catch((caught) => {
        if (stale) return;
        setLinks(null);
        setError(caught);
      });
    return () => {
      stale = true;
    };
  }, [testId, refresh]);

  async function copy() {
    if (!fresh) return;
    const copied = await copyText(fresh.url);
    setCopyNote(t(copied ? "share.copied" : "share.copyFailed"));
  }

  async function toggle(link: LinkSummary) {
    setBusy(link.id);
    setError(null);
    setNotice("");
    try {
      // الإيقاف فوري: بمجرد قبول هذا الطلب يمنع الخادم بدء محاولات جديدة من الرابط
      const updated = await sharingApi.updateLink(link.id, { is_paused: !link.is_paused });
      setLinks((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? null);
      setNotice(t(updated.is_paused ? "share.paused" : "share.resumed"));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold">{t("share.linksTitle")}</h3>
          <p className="text-sm text-slate-500">{t("share.linksBody")}</p>
        </div>
        {open ? (
          <button type="button" onClick={() => setShowNew(true)} className={PRIMARY}>
            {t("share.newLink")}
          </button>
        ) : null}
      </div>

      {notice ? (
        <p role="status" className={NOTICE}>
          {notice}
        </p>
      ) : null}
      <ErrorBanner error={error} />

      {fresh ? (
        <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50 p-4">
          <div>
            <h4 className="font-bold">{t("share.freshTitle")}</h4>
            <p className="text-sm text-slate-600">{t("share.freshBody")}</p>
          </div>
          <p dir="ltr" className="break-all rounded-lg border border-slate-200 bg-white px-3 py-2 text-start text-sm text-slate-900">
            {fresh.url}
          </p>
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <button type="button" onClick={() => void copy()} className={PRIMARY}>
              {t("share.copy")}
            </button>
            <span>{t("share.freshRemaining", { label: countLabel(t, lang, "use", fresh.remaining_uses) })}</span>
            <span>{t("share.expiresAt", { date: formatDateTime(fresh.expires_at, lang) })}</span>
          </div>
          {copyNote ? (
            <p role="status" className="text-sm text-slate-600">
              {copyNote}
            </p>
          ) : null}
        </div>
      ) : null}

      {links === null ? (
        <Loading className="py-2" />
      ) : links.length === 0 ? (
        <p className="text-sm text-slate-500">{t("share.linksEmpty")}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-3 text-start font-medium">{t("share.colRemaining")}</th>
                  <th className="p-3 text-start font-medium">{t("share.colUsed")}</th>
                  <th className="p-3 text-start font-medium">{t("share.colExpires")}</th>
                  <th className="p-3 text-start font-medium">{t("tests.filterStatus")}</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {links.map((link) => (
                  <tr key={link.id} className="border-t border-slate-100 align-top">
                    <td className="p-3 font-medium text-slate-900">{countLabel(t, lang, "use", link.remaining_uses)}</td>
                    <td dir="ltr" className="p-3 whitespace-nowrap text-slate-600 tabular-nums">
                      {link.uses_count} / {link.max_uses}
                    </td>
                    <td className="p-3 whitespace-nowrap text-slate-500">{formatDateTime(link.expires_at, lang)}</td>
                    <td className="p-3">
                      <Badge tone={TONE[link.state]}>{t(`share.state_${link.state}`)}</Badge>
                    </td>
                    <td className="p-3">
                      {link.state === "active" || link.state === "paused" ? (
                        <button type="button" disabled={busy !== null} onClick={() => void toggle(link)} className={BUTTON}>
                          {t(link.is_paused ? "share.resumeLink" : "share.pause")}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">{t("share.pauseHint")}</p>
        </>
      )}

      {showNew ? (
        <NewLinkModal
          testId={testId}
          onClose={() => setShowNew(false)}
          onCreated={(created) => {
            setShowNew(false);
            setFresh(created);
            setCopyNote("");
            setNotice("");
            setRefresh((count) => count + 1);
          }}
        />
      ) : null}
    </section>
  );
}
